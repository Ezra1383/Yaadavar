/*
 * Manager overview (Week 9): team totals, each staff member's workload and status, the overdue
 * follow-ups (due on an earlier day and still not called), recent call outcomes and the audit log.
 */
const express = require('express');
const {
  FollowUp, Call, Client, Policy, User, OUTCOMES,
} = require('../models');
const { asyncRoute, today, nowTime, Jalali } = require('../util');
const { requirePermission } = require('../auth');
const { isId, oid } = require('../access');
const { can } = require('../permissions');
const { toItem, POLICY_FIELDS } = require('./followups');
const audit = require('../services/audit');

const router = express.Router();

// When a staff member is shown as "behind" or "not started".
const THRESHOLDS = { behindOverdue: 5, behindOldestDays: 7, notStartedAfter: '11:00' };

const byId = (rows, pick = (r) => r) => Object.fromEntries(rows.map((r) => [String(r._id), pick(r)]));

router.get('/overview', requirePermission('overview.view'), asyncRoute(async (req, res) => {
  const t = today();
  const now = nowTime();
  const weekAgo = Jalali.addDays(t, -6);
  const in7 = Jalali.addDays(t, 7);
  const in30 = Jalali.addDays(t, 30);
  const staffFilter = isId(req.query.staff) ? oid(req.query.staff) : null;

  const [users, openAgg, doneAgg, callAgg, clientAgg, policyAgg, nextAgg, instAgg, renewals30, expired, outcomeAgg, overdueRows] = await Promise.all([
    User.find({ active: true }).select('name title role').sort({ name: 1 }).collation({ locale: 'fa', strength: 1 }).lean(),
    FollowUp.aggregate([
      { $match: { status: 'open', dueDate: { $lte: t } } },
      {
        $group: {
          _id: '$assignedTo',
          dueToday: { $sum: { $cond: [{ $eq: ['$dueDate', t] }, 1, 0] } },
          overdue: { $sum: { $cond: [{ $lt: ['$dueDate', t] }, 1, 0] } },
          oldest: { $min: '$dueDate' },
        },
      },
    ]),
    FollowUp.aggregate([
      { $match: { status: 'done', completedOn: t } },
      { $group: { _id: '$assignedTo', n: { $sum: 1 } } },
    ]),
    Call.aggregate([
      { $match: { callDate: { $gte: weekAgo, $lte: t } } },
      {
        $group: {
          _id: '$staff',
          today: { $sum: { $cond: [{ $eq: ['$callDate', t] }, 1, 0] } },
          week: { $sum: 1 },
          last: { $max: '$createdAt' },
        },
      },
    ]),
    Client.aggregate([{ $group: { _id: '$assignedTo', n: { $sum: 1 } } }]),
    Policy.aggregate([{ $match: { status: 'active' } }, { $group: { _id: '$assignedTo', n: { $sum: 1 } } }]),
    // the coming week's planned calls (contingent missed-installment reminders are left out)
    FollowUp.aggregate([
      { $match: { status: 'open', dueDate: { $gt: t, $lte: in7 }, category: { $ne: 'overdue' } } },
      { $group: { _id: '$assignedTo', n: { $sum: 1 } } },
    ]),
    Policy.aggregate([
      { $match: { status: 'active', policyType: 'life_ati' } },
      { $unwind: '$installments' },
      { $match: { 'installments.paid': false, 'installments.dueDate': { $lt: t } } },
      { $group: { _id: '$assignedTo', n: { $sum: 1 } } },
    ]),
    Policy.countDocuments({ status: 'active', policyType: 'yearly', endDate: { $gte: t, $lte: in30 } }),
    Policy.countDocuments({ policyType: 'yearly', status: { $in: ['active', 'expired'] }, endDate: { $lt: t, $gte: Jalali.addDays(t, -30) } }),
    Call.aggregate([
      { $match: { callDate: { $gte: weekAgo, $lte: t } } },
      { $group: { _id: '$outcome', n: { $sum: 1 } } },
    ]),
    FollowUp.find({ status: 'open', dueDate: { $lt: t }, ...(staffFilter ? { assignedTo: staffFilter } : {}) })
      .sort({ dueDate: 1 })
      .limit(200)
      .populate('client', 'firstName lastName mobile wrongNumber')
      .populate('policy', POLICY_FIELDS)
      .populate('assignedTo', 'name')
      .lean(),
  ]);

  const open = byId(openAgg);
  const done = byId(doneAgg, (r) => r.n);
  const callsBy = byId(callAgg);
  const clients = byId(clientAgg, (r) => r.n);
  const pols = byId(policyAgg, (r) => r.n);
  const next7 = byId(nextAgg, (r) => r.n);
  const inst = byId(instAgg, (r) => r.n);

  const staff = users
    .map((u) => {
      const k = String(u._id);
      const o = open[k] || { dueToday: 0, overdue: 0 };
      const c = callsBy[k] || { today: 0, week: 0 };
      const row = {
        id: u._id,
        name: u.name,
        title: u.title,
        role: u.role,
        clients: clients[k] || 0,
        activePolicies: pols[k] || 0,
        dueToday: o.dueToday,
        overdue: o.overdue,
        oldestOverdueDays: o.overdue ? Jalali.diffDays(t, o.oldest) : 0,
        doneToday: done[k] || 0,
        callsToday: c.today,
        callsWeek: c.week,
        lastCallAt: c.last || null,
        next7Days: next7[k] || 0,
        overdueInstallments: inst[k] || 0,
      };
      const remaining = row.dueToday + row.overdue;
      if (row.overdue >= THRESHOLDS.behindOverdue || row.oldestOverdueDays >= THRESHOLDS.behindOldestDays) row.status = 'behind';
      else if (remaining > 0 && row.callsToday === 0 && now >= THRESHOLDS.notStartedAfter) row.status = 'notStarted';
      else if (remaining === 0) row.status = 'clear';
      else row.status = 'onTrack';
      return row;
    })
    // staff always; managers and admins only when they carry work themselves
    .filter((r) => r.role === 'staff' || r.clients || r.dueToday || r.overdue || r.callsWeek);

  const sum = (key) => staff.reduce((a, r) => a + r[key], 0);
  const outcomes = byId(outcomeAgg, (r) => r.n);

  res.json({
    today: t,
    now,
    thresholds: THRESHOLDS,
    totals: {
      dueToday: sum('dueToday'),
      overdue: sum('overdue'),
      doneToday: sum('doneToday'),
      callsToday: sum('callsToday'),
      callsWeek: sum('callsWeek'),
      overdueInstallments: sum('overdueInstallments'),
      renewals30,
      expiredNotRenewed: expired,
      behind: staff.filter((r) => r.status === 'behind').length,
    },
    staff,
    overdue: overdueRows.filter((f) => f.client).map((f) => toItem(f, t)),
    outcomesWeek: OUTCOMES.map((o) => ({ outcome: o, n: outcomes[o] || 0 })),
    audit: can(req.user, 'audit.view') ? await audit.recent(15) : [],
  });
}));

module.exports = router;
