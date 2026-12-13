const express = require('express');
const { Policy, FollowUp, User, Client } = require('../models');
const { asyncRoute, HttpError, escapeRegex, clean } = require('../util');
const { can } = require('../permissions');
const { loadPolicyFor, staffScope, isId } = require('../access');
const policies = require('../services/policies');
const { audit } = require('../services/audit');
const { pickFollowUp } = require('./clients');

const router = express.Router();

/* GET /api/policies?q=&type= – search policies by number, product, vehicle/description. */
router.get('/', asyncRoute(async (req, res) => {
  const filter = {};
  const staff = staffScope(req);
  if (staff) filter.assignedTo = staff;
  if (['life_ati', 'yearly'].includes(req.query.type)) filter.policyType = req.query.type;
  const q = clean(req.query.q || '');
  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ policyNumber: re }, { description: re }, { product: re }];
  }
  const list = await Policy.find(filter).select('-installments -terms').sort({ updatedAt: -1 }).limit(100)
    .populate('client', 'firstName lastName mobile').lean();
  res.json({ policies: list.map((p) => ({ ...p, id: p._id })) });
}));

router.get('/:id', asyncRoute(async (req, res) => {
  const policy = await loadPolicyFor(req, req.params.id);
  const open = await FollowUp.find({ policy: policy._id, status: 'open' }).sort({ dueDate: 1 }).lean();
  res.json({ policy: { ...policy.toObject(), id: policy._id }, followUps: open.map(pickFollowUp) });
}));

/* PUT /api/policies/:id – edit; reminders are regenerated. */
router.put('/:id', asyncRoute(async (req, res) => {
  const policy = await loadPolicyFor(req, req.params.id, { edit: true });
  const client = await Client.findById(policy.client);
  const currentAssignee = (client && client.assignedTo) || policy.assignedTo;
  const reassigning = req.body.assignedTo && (
    String(req.body.assignedTo) !== String(policy.assignedTo)
    || (client && String(req.body.assignedTo) !== String(client.assignedTo))
  );
  if (reassigning && !can(req.user, 'policies.reassign')) throw new HttpError(403, 'Only a manager can reassign policies');
  const statusChange = req.body.status && req.body.status !== policy.status;
  if (statusChange && !can(req.user, 'policies.cancel')) throw new HttpError(403, 'Only a manager can cancel a policy');
  let to = null;
  if (reassigning) {
    to = isId(req.body.assignedTo) && await User.findOne({ _id: req.body.assignedTo, active: true }).select('name');
    if (!to) throw new HttpError(422, 'Choose a staff member', { assignedTo: 'required' });
  }
  const oldStatus = policy.status;
  const { assignedTo, ...rest } = req.body;
  await policies.updatePolicy(policy, rest);
  if (reassigning) {
    const from = await User.findById(currentAssignee).select('name');
    await policies.reassignPolicy(policy, to._id);
    await audit(req, 'policy.reassign', { type: 'policy', id: policy._id, summary: `${policy.policyNumber}: ${from ? from.name : '?'} → ${to.name}`,
      details: { name: policy.policyNumber, from: from ? from.name : '', to: to.name },
    });
  }
  if (policy.status !== oldStatus) {
    await audit(req, 'policy.status', { type: 'policy', id: policy._id, summary: `${policy.policyNumber}: ${oldStatus} → ${policy.status}`,
      details: { name: policy.policyNumber, from: oldStatus, to: policy.status, kind: 'policyStatus' },
    });
  }
  res.json({ policy: { id: policy._id } });
}));

/* POST /api/policies/:id/installments/:no  { paid } – mark an installment paid / unpaid. */
router.post('/:id/installments/:no', asyncRoute(async (req, res) => {
  const policy = await loadPolicyFor(req, req.params.id, { edit: true });
  await policies.setInstallmentPaid(policy, req.params.no, req.body.paid);
  res.json({ ok: true });
}));

/* POST /api/policies/:id/renew  { premium?, policyNumber? } – one-year policy renewed for another year. */
router.post('/:id/renew', asyncRoute(async (req, res) => {
  const policy = await loadPolicyFor(req, req.params.id, { edit: true });
  await policies.renewPolicy(policy, req.body || {});
  res.json({ policy: { id: policy._id, startDate: policy.startDate, endDate: policy.endDate } });
}));

module.exports = router;
