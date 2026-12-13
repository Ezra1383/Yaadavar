const express = require('express');
const { Client, Policy, FollowUp, Call, User } = require('../models');
const {
  asyncRoute, HttpError, escapeRegex, clean, today, COLLATION,
} = require('../util');
const { validateClient, validatePolicy } = require('../validate');
const { isManager, can, canEditClient, canEditPolicy } = require('../permissions');
const { clientFilter, loadClientFor, isId } = require('../access');
const { audit } = require('../services/audit');
const reminders = require('../services/reminders');
const policies = require('../services/policies');
const calls = require('../services/calls');

const router = express.Router();
const PAGE_SIZE = 50;

/** Search clients by name, mobile, national ID or policy number. */
async function searchFilter(q) {
  const s = clean(q || '');
  if (!s) return {};
  const tokens = s.split(/\s+/).filter(Boolean).slice(0, 4);
  const nameMatch = tokens.map((t) => {
    const re = new RegExp(escapeRegex(t), 'i');
    return { $or: [{ firstName: re }, { lastName: re }] };
  });
  const re = new RegExp(escapeRegex(s), 'i');
  const digits = s.replace(/\D/g, '');
  const or = [{ $and: nameMatch }, { city: re }];
  if (digits.length >= 3) {
    or.push({ mobile: new RegExp(escapeRegex(digits)) }, { nationalId: new RegExp(escapeRegex(digits)) });
  }
  const viaPolicy = await Policy.distinct('client', { policyNumber: re });
  if (viaPolicy.length) or.push({ _id: { $in: viaPolicy } });
  return { $or: or };
}

async function assertNoDuplicate({ mobile, nationalId }, exceptId) {
  const or = [];
  if (mobile) or.push({ mobile });
  if (nationalId) or.push({ nationalId });
  if (!or.length) return;
  const dup = await Client.findOne({ $or: or, ...(exceptId ? { _id: { $ne: exceptId } } : {}) }).select('_id mobile nationalId');
  if (dup) {
    const field = dup.mobile === mobile ? 'mobile' : 'nationalId';
    throw new HttpError(409, 'A client with this mobile or national ID already exists', { [field]: 'duplicate', clientId: dup._id });
  }
}

async function resolveAssignee(req, requested) {
  if (!requested || !can(req.user, 'clients.reassign')) return req.user._id;
  if (!isId(requested)) throw new HttpError(422, 'Choose a staff member', { assignedTo: 'required' });
  const staff = await User.findOne({ _id: requested, active: true });
  if (!staff) throw new HttpError(422, 'Choose a staff member', { assignedTo: 'required' });
  return staff._id;
}

/* GET /api/clients?q=&type=life_ati|yearly&staff=&page= */
router.get('/', asyncRoute(async (req, res) => {
  const scope = await clientFilter(req);
  const search = await searchFilter(req.query.q);
  const base = { $and: [scope, search] };

  const [lifeIds, yearlyIds] = await Promise.all([
    Policy.distinct('client', { policyType: 'life_ati' }),
    Policy.distinct('client', { policyType: 'yearly' }),
  ]);
  const typeIds = { life_ati: lifeIds, yearly: yearlyIds };
  const filter = typeIds[req.query.type] ? { $and: [scope, search, { _id: { $in: typeIds[req.query.type] } }] } : base;

  const page = Math.max(1, Number(req.query.page) || 1);
  const [total, counts, clients] = await Promise.all([
    Client.countDocuments(filter),
    Promise.all([
      Client.countDocuments(base),
      Client.countDocuments({ $and: [scope, search, { _id: { $in: lifeIds } }] }),
      Client.countDocuments({ $and: [scope, search, { _id: { $in: yearlyIds } }] }),
    ]),
    Client.find(filter).sort({ lastName: 1, firstName: 1 }).collation(COLLATION).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE)
      .populate('assignedTo', 'name').lean(),
  ]);

  const ids = clients.map((c) => c._id);
  const [pols, nextEvents, lastCalls, policyTotal] = await Promise.all([
    Policy.find({ client: { $in: ids } }).select('client product policyType status').lean(),
    FollowUp.aggregate([
      { $match: { client: { $in: ids }, status: 'open' } },
      { $sort: { dueDate: 1 } },
      { $group: { _id: '$client', f: { $first: '$$ROOT' } } },
    ]),
    Call.aggregate([
      { $match: { client: { $in: ids } } },
      { $sort: { createdAt: -1 } },
      { $group: { _id: '$client', callDate: { $first: '$callDate' } } },
    ]),
    Policy.countDocuments({ client: { $in: await Client.distinct('_id', filter) } }),
  ]);
  const byClient = (arr, key = 'client') => arr.reduce((m, x) => {
    const k = String(x[key]);
    (m[k] = m[k] || []).push(x);
    return m;
  }, {});
  const polMap = byClient(pols);
  const nextMap = Object.fromEntries(nextEvents.map((n) => [String(n._id), n.f]));
  const callMap = Object.fromEntries(lastCalls.map((c) => [String(c._id), c.callDate]));

  res.json({
    total,
    page,
    pageSize: PAGE_SIZE,
    policyTotal,
    counts: { all: counts[0], life_ati: counts[1], yearly: counts[2] },
    clients: clients.map((c) => ({
      id: c._id,
      firstName: c.firstName,
      lastName: c.lastName,
      mobile: c.mobile,
      doNotCall: c.doNotCall,
      wrongNumber: c.wrongNumber,
      assignedTo: c.assignedTo && { id: c.assignedTo._id, name: c.assignedTo.name },
      policies: (polMap[String(c._id)] || []).map((p) => ({ id: p._id, product: p.product, policyType: p.policyType, status: p.status })),
      nextEvent: nextMap[String(c._id)] ? pickFollowUp(nextMap[String(c._id)]) : null,
      lastCall: callMap[String(c._id)] || null,
    })),
  });
}));

function pickFollowUp(f) {
  return {
    id: f._id,
    dueDate: f.dueDate,
    eventDate: f.eventDate,
    category: f.category,
    ruleKey: f.ruleKey,
    installmentNo: f.installmentNo,
    source: f.source,
    seq: f.seq,
    note: f.note,
    policy: f.policy,
  };
}

/* POST /api/clients  { ...client, assignedTo?, policy? } – New client, optionally with its first policy. */
router.post('/', asyncRoute(async (req, res) => {
  const { value, errors } = validateClient(req.body);
  let policyCheck = { errors: {} };
  if (req.body.policy) policyCheck = validatePolicy(req.body.policy);
  const allErrors = { ...errors, ...Object.fromEntries(Object.entries(policyCheck.errors).map(([k, v]) => [`policy.${k}`, v])) };
  if (Object.keys(allErrors).length) throw new HttpError(422, 'Please check the highlighted fields', allErrors);
  await assertNoDuplicate(value);
  if (req.body.policy && await Policy.exists({ policyNumber: policyCheck.value.policyNumber })) {
    throw new HttpError(409, 'A policy with this number already exists', { 'policy.policyNumber': 'duplicate' });
  }

  const client = await Client.create({
    ...value,
    assignedTo: await resolveAssignee(req, req.body.assignedTo),
    createdBy: req.user._id,
  });
  let policy = null;
  try {
    if (req.body.policy) {
      const { assignedTo, ...policyBody } = req.body.policy; // a new client's first policy follows the client's assignee
      policy = await policies.createPolicy(client, policyBody, req.user);
    }
  } catch (e) {
    await Client.deleteOne({ _id: client._id }); // keep "client + first policy" all-or-nothing
    throw e;
  }
  await reminders.syncClient(client);
  const followUps = await FollowUp.countDocuments({ client: client._id, status: 'open' });
  res.status(201).json({ client: { id: client._id }, policy: policy && { id: policy._id }, followUpsCreated: followUps });
}));

/* GET /api/clients/:id – Client profile: details, policies, follow-ups and call history. */
router.get('/:id', asyncRoute(async (req, res) => {
  const client = await loadClientFor(req, req.params.id);
  await client.populate('assignedTo', 'name title');
  const [pols, open, history] = await Promise.all([
    Policy.find({ client: client._id }).populate('assignedTo', 'name').sort({ createdAt: 1 }).lean(),
    FollowUp.find({ client: client._id, status: 'open' }).sort({ dueDate: 1 }).limit(30).lean(),
    Call.find({ client: client._id }).sort({ callDate: -1, createdAt: -1 }).limit(100)
      .populate('staff', 'name').populate('policy', 'product policyNumber').lean(),
  ]);
  const t = today();
  res.json({
    today: t,
    client: {
      id: client._id,
      firstName: client.firstName,
      lastName: client.lastName,
      mobile: client.mobile,
      nationalId: client.nationalId,
      birthDate: client.birthDate,
      city: client.city,
      notes: client.notes,
      doNotCall: client.doNotCall,
      wrongNumber: client.wrongNumber,
      createdAt: client.createdAt,
      assignedTo: client.assignedTo && { id: client.assignedTo._id, name: client.assignedTo.name, title: client.assignedTo.title },
      canEdit: canEditClient(req.user, { assignedTo: client.assignedTo && client.assignedTo._id }),
    },
    policies: pols.map((p) => ({
      ...p,
      id: p._id,
      assignedTo: p.assignedTo && { id: p.assignedTo._id, name: p.assignedTo.name },
      canEdit: canEditPolicy(req.user, { assignedTo: p.assignedTo && p.assignedTo._id }, { assignedTo: client.assignedTo && client.assignedTo._id }),
      openFollowUps: open.filter((f) => String(f.policy) === String(p._id)).length,
    })),
    followUps: open.map((f) => ({ ...pickFollowUp(f), mine: isManager(req.user) || String(f.assignedTo) === String(req.user._id) })),
    calls: history.map((c) => ({
      id: c._id,
      outcome: c.outcome,
      context: c.context,
      note: c.note,
      callDate: c.callDate,
      createdAt: c.createdAt,
      nextDate: c.nextDate,
      staff: c.staff && { id: c.staff._id, name: c.staff.name },
      policy: c.policy && { id: c.policy._id, product: c.policy.product, policyNumber: c.policy.policyNumber },
    })),
  });
}));

/* PUT /api/clients/:id – edit details; managers can also reassign. */
router.put('/:id', asyncRoute(async (req, res) => {
  const client = await loadClientFor(req, req.params.id, { edit: true });
  const { value, errors } = validateClient(req.body, { partial: true });
  if (Object.keys(errors).length) throw new HttpError(422, 'Please check the highlighted fields', errors);
  const reassigning = req.body.assignedTo && String(req.body.assignedTo) !== String(client.assignedTo);
  if (reassigning && !can(req.user, 'clients.reassign')) throw new HttpError(403, 'Only a manager can reassign clients');
  await assertNoDuplicate(value, client._id);
  Object.assign(client, value);
  if (req.body.doNotCall !== undefined) client.doNotCall = Boolean(req.body.doNotCall);
  if (req.body.wrongNumber !== undefined) client.wrongNumber = Boolean(req.body.wrongNumber);
  if (value.mobile) client.wrongNumber = req.body.wrongNumber !== undefined ? Boolean(req.body.wrongNumber) : false;
  await client.save();
  if (reassigning) {
    const from = await User.findById(client.assignedTo).select('name');
    const to = await User.findById(await resolveAssignee(req, req.body.assignedTo)).select('name');
    await policies.reassignClient(client, to._id);
    await audit(req, 'client.reassign', {
      type: 'client', id: client._id, summary: `${client.firstName} ${client.lastName}: ${from ? from.name : '?'} → ${to.name}`,
      details: { name: `${client.firstName} ${client.lastName}`, from: from ? from.name : '', to: to.name },
    });
  }
  await reminders.syncClient(client);
  for (const p of await Policy.find({ client: client._id })) await reminders.syncPolicy(p);
  res.json({ client: { id: client._id } });
}));

/* POST /api/clients/:id/policies – Add policy. */
router.post('/:id/policies', asyncRoute(async (req, res) => {
  const client = await loadClientFor(req, req.params.id, { edit: true });
  const body = { ...req.body };
  let reassignTo = null;
  if (body.assignedTo) {
    if (can(req.user, 'policies.reassign')) {
      reassignTo = await resolveAssignee(req, body.assignedTo);
      body.assignedTo = reassignTo;
    } else {
      delete body.assignedTo;
    }
  }
  const policy = await policies.createPolicy(client, body, req.user);
  if (reassignTo && String(reassignTo) !== String(client.assignedTo)) {
    const from = await User.findById(client.assignedTo).select('name');
    const to = await User.findById(reassignTo).select('name');
    await policies.reassignClient(client, reassignTo);
    await audit(req, 'client.reassign', {
      type: 'client', id: client._id, summary: `${client.firstName} ${client.lastName}: ${from ? from.name : '?'} → ${to.name}`,
      details: { name: `${client.firstName} ${client.lastName}`, from: from ? from.name : '', to: to.name },
    });
  }
  res.status(201).json({ policy: { id: policy._id } });
}));

/* POST /api/clients/:id/calls – Log call. */
router.post('/:id/calls', asyncRoute(async (req, res) => {
  const client = await loadClientFor(req, req.params.id);
  const { call, nextFollowUp } = await calls.logCall({ user: req.user, client, body: req.body });
  res.status(201).json({
    call: { id: call._id, outcome: call.outcome, callDate: call.callDate },
    nextFollowUp: nextFollowUp && { id: nextFollowUp._id, dueDate: nextFollowUp.dueDate },
  });
}));

module.exports = router;
module.exports.pickFollowUp = pickFollowUp;
