const express = require('express');
const { FollowUp, Policy, Call, User } = require('../models');
const {
  asyncRoute, HttpError, today, nowTime, isIsoDate, clean, Jalali,
} = require('../util');
const { staffScope, isId, loadClientFor } = require('../access');
const { can, isManager } = require('../permissions');
const { requirePermission } = require('../auth');
const { audit } = require('../services/audit');
const Rules = require('../../shared/rules');

const router = express.Router();

// Today list order: overdue first, then due and call-backs, renewals, milestones.
const PRIORITY = { overdue: 0, due: 1, callback: 1, renewal: 2, milestone: 3 };

function toItem(f, t) {
  const p = f.policy;
  return {
    id: f._id,
    dueDate: f.dueDate,
    dueTime: f.dueTime,
    eventDate: f.eventDate,
    category: f.category,
    ruleKey: f.ruleKey,
    installmentNo: f.installmentNo,
    seq: f.seq,
    source: f.source,
    note: f.note,
    late: Jalali.diffDays(t, f.dueDate), // days since it was due on the Today list
    assignedTo: f.assignedTo && f.assignedTo.name ? { id: f.assignedTo._id, name: f.assignedTo.name } : undefined,
    client: f.client && {
      id: f.client._id, firstName: f.client.firstName, lastName: f.client.lastName,
      mobile: f.client.mobile, wrongNumber: f.client.wrongNumber,
    },
    policy: p && {
      id: p._id, product: p.product, policyType: p.policyType, policyNumber: p.policyNumber,
      endDate: p.endDate, installmentsTotal: p.installments ? p.installments.length : undefined,
      installmentsPerYear: p.installmentFrequency ? 12 / ({ monthly: 1, quarterly: 3, semiannual: 6, annual: 12 }[p.installmentFrequency]) : undefined,
    },
  };
}

const POLICY_FIELDS = 'product policyType policyNumber endDate installmentFrequency installments.no';

/* GET /api/today?staff= – the Today screen: due, overdue and milestone follow-ups, plus the summary cards. */
router.get('/today', asyncRoute(async (req, res) => {
  const t = today();
  const staff = staffScope(req);
  const scope = staff ? { assignedTo: staff } : {};
  const in30 = Jalali.addDays(t, 30);

  const [items, overdueAgg, renewals, milestones, callsLogged] = await Promise.all([
    FollowUp.find({ ...scope, status: 'open', dueDate: { $lte: t } })
      .populate('client', 'firstName lastName mobile wrongNumber')
      .populate('policy', POLICY_FIELDS)
      .populate('assignedTo', 'name')
      .lean(),
    Policy.aggregate([
      { $match: { ...scope, status: 'active', policyType: 'life_ati' } },
      { $unwind: '$installments' },
      { $match: { 'installments.paid': false, 'installments.dueDate': { $lt: t } } },
      { $count: 'n' },
    ]),
    Policy.countDocuments({ ...scope, status: 'active', policyType: 'yearly', endDate: { $gte: t, $lte: in30 } }),
    FollowUp.countDocuments({ ...scope, status: 'open', category: 'milestone', dueDate: { $lte: in30 } }),
    Call.countDocuments({ ...(staff ? { staff } : {}), callDate: t }),
  ]);

  const list = items.filter((f) => f.client).map((f) => toItem(f, t));
  // Timed call-backs whose time has come go first; the rest by priority and date.
  const now = nowTime();
  const timedNow = (i) => i.dueTime && i.dueDate === t && i.dueTime <= now;
  list.sort((a, b) => (timedNow(b) - timedNow(a))
    || (PRIORITY[a.category] - PRIORITY[b.category])
    || (a.eventDate || a.dueDate).localeCompare(b.eventDate || b.dueDate));
  const isOverdue = (i) => i.category === 'overdue' || (i.installmentNo && i.eventDate && i.eventDate < t);

  res.json({
    today: t,
    now,
    stats: {
      todaysCalls: list.length,
      overdueInList: list.filter(isOverdue).length,
      callsLogged,
      overdueInstallments: overdueAgg[0] ? overdueAgg[0].n : 0,
      renewals30: renewals,
      milestones30: milestones,
    },
    items: list,
  });
}));

/* GET /api/followups?from=&to=&staff= – open follow-ups in a date range (Calendar screen). */
router.get('/followups', asyncRoute(async (req, res) => {
  const t = today();
  const from = isIsoDate(req.query.from) ? req.query.from : t;
  const to = isIsoDate(req.query.to) ? req.query.to : Jalali.addDays(from, 30);
  if (Jalali.diffDays(to, from) > 120) throw new HttpError(400, 'Choose a range of up to 120 days');
  const staff = staffScope(req);
  const items = await FollowUp.find({ ...(staff ? { assignedTo: staff } : {}), status: 'open', dueDate: { $gte: from, $lte: to } })
    .sort({ dueDate: 1 })
    .populate('client', 'firstName lastName mobile wrongNumber')
    .populate('policy', POLICY_FIELDS)
    .populate('assignedTo', 'name')
    .limit(1000)
    .lean();
  res.json({ today: t, from, to, items: items.filter((f) => f.client).map((f) => toItem(f, t)) });
}));

/* POST /api/followups – manual follow-up for a client. */
router.post('/followups', asyncRoute(async (req, res) => {
  const client = await loadClientFor(req, req.body.clientId);
  if (!isIsoDate(req.body.dueDate) || Rules.checks.nextDate(req.body.dueDate, today())) {
    throw new HttpError(422, 'Choose a date from today on', { dueDate: Rules.checks.nextDate(req.body.dueDate, today()) || 'invalidDate' });
  }
  const dueTime = req.body.dueTime ? clean(req.body.dueTime) : undefined;
  if (dueTime && Rules.checks.time(dueTime)) throw new HttpError(422, 'Enter the time as HH:MM', { dueTime: 'invalidTime' });
  let policy = null;
  if (req.body.policyId) {
    if (!isId(req.body.policyId)) throw new HttpError(404, 'Policy not found');
    policy = await Policy.findOne({ _id: req.body.policyId, client: client._id });
    if (!policy) throw new HttpError(404, 'Policy not found');
  }
  const f = await FollowUp.create({
    client: client._id,
    policy: policy && policy._id,
    assignedTo: isManager(req.user) ? (policy && policy.assignedTo) || client.assignedTo : req.user._id,
    dueDate: req.body.dueDate,
    dueTime,
    category: 'callback',
    ruleKey: 'manual',
    source: 'manual',
    note: String(req.body.note || '').slice(0, 2000),
  });
  res.status(201).json({ followUp: { id: f._id, dueDate: f.dueDate } });
}));

/*
 * GET /api/alerts – what the alert bell and the desktop/sound alerts need for the signed-in user:
 * their open follow-ups that are due (including timed call-backs) and, for managers, the team's backlog.
 * The browser polls this every minute and decides which items are new since the last alert.
 */
router.get('/alerts', asyncRoute(async (req, res) => {
  const t = today();
  const now = nowTime();
  const items = await FollowUp.find({ assignedTo: req.user._id, status: 'open', dueDate: { $lte: t } })
    .sort({ dueDate: 1, dueTime: 1 })
    .limit(200)
    .populate('client', 'firstName lastName mobile wrongNumber doNotCall')
    .populate('policy', POLICY_FIELDS)
    .lean();
  const list = items.filter((f) => f.client).map((f) => toItem(f, t));
  const out = {
    today: t,
    now,
    counts: {
      due: list.filter((i) => !(i.dueTime && i.dueDate === t && i.dueTime > now)).length,
      overdue: list.filter((i) => i.dueDate < t).length,
      timedLater: list.filter((i) => i.dueTime && i.dueDate === t && i.dueTime > now).length,
    },
    items: list,
  };
  if (can(req.user, 'overview.view')) {
    const backlog = await FollowUp.aggregate([
      { $match: { status: 'open', dueDate: { $lt: t } } },
      { $group: { _id: '$assignedTo', n: { $sum: 1 }, oldest: { $min: '$dueDate' } } },
      { $sort: { n: -1 } },
    ]);
    const users = await User.find({ _id: { $in: backlog.map((b) => b._id) } }).select('name').lean();
    const name = Object.fromEntries(users.map((u) => [String(u._id), u.name]));
    out.team = {
      overdue: backlog.reduce((a, b) => a + b.n, 0),
      staff: backlog.slice(0, 5).map((b) => ({ id: b._id, name: name[String(b._id)] || '?', overdue: b.n, oldestDays: Jalali.diffDays(t, b.oldest) })),
    };
  }
  res.json(out);
}));

/* POST /api/followups/:id/reassign { assignedTo } – a manager moves one follow-up to another staff member. */
router.post('/followups/:id/reassign', requirePermission('followups.reassign'), asyncRoute(async (req, res) => {
  if (!isId(req.params.id)) throw new HttpError(404, 'Follow-up not found');
  const f = await FollowUp.findById(req.params.id).populate('client', 'firstName lastName');
  if (!f) throw new HttpError(404, 'Follow-up not found');
  if (f.status !== 'open') throw new HttpError(409, 'This follow-up was already handled');
  const to = isId(req.body.assignedTo) && await User.findOne({ _id: req.body.assignedTo, active: true }).select('name');
  if (!to) throw new HttpError(422, 'Choose a staff member', { assignedTo: 'required' });
  const from = await User.findById(f.assignedTo).select('name');
  f.assignedTo = to._id;
  await f.save();
  await audit(req, 'followup.reassign', {
    type: 'followup', id: f._id,
    summary: `${f.client ? `${f.client.firstName} ${f.client.lastName}` : ''} (${f.dueDate}): ${from ? from.name : '?'} → ${to.name}`,
    details: {
      name: f.client ? `${f.client.firstName} ${f.client.lastName}` : '', date: f.dueDate, from: from ? from.name : '', to: to.name,
    },
  });
  res.json({ followUp: { id: f._id, assignedTo: { id: to._id, name: to.name } } });
}));

module.exports = router;
module.exports.toItem = toItem;
module.exports.POLICY_FIELDS = POLICY_FIELDS;
