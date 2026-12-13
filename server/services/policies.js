const { Policy, FollowUp, Client } = require('../models');
const { HttpError, today, Jalali } = require('../util');
const { validatePolicy } = require('../validate');
const reminders = require('./reminders');

const SCHEDULE_FIELDS = ['startDate', 'endDate', 'installmentFrequency', 'installmentAmount', 'yearlyIncrease'];

function validationError(errors) {
  return new HttpError(422, 'Please check the highlighted fields', errors);
}

async function assertUniqueNumber(policyNumber, exceptId) {
  const dup = await Policy.findOne({ policyNumber, ...(exceptId ? { _id: { $ne: exceptId } } : {}) }).select('_id client');
  if (dup) throw new HttpError(409, 'A policy with this number already exists', { policyNumber: 'duplicate', clientId: dup.client });
}

async function createPolicy(client, body, user) {
  const { value, errors } = validatePolicy(body);
  if (Object.keys(errors).length) throw validationError(errors);
  await assertUniqueNumber(value.policyNumber);
  const policy = new Policy({
    ...value,
    client: client._id,
    assignedTo: body.assignedTo || client.assignedTo,
    createdBy: user._id,
  });
  if (value.policyType === 'life_ati') policy.installments = reminders.buildInstallments(value);
  await policy.save();
  await reminders.syncPolicy(policy);
  return policy;
}

async function updatePolicy(policy, body) {
  const { value, errors } = validatePolicy(body, { existing: policy });
  if (Object.keys(errors).length) throw validationError(errors);
  if (value.policyType !== policy.policyType) throw validationError({ policyType: 'cannotChange' });
  await assertUniqueNumber(value.policyNumber, policy._id);
  const scheduleChanged = SCHEDULE_FIELDS.some((f) => value[f] !== undefined && value[f] !== policy[f]);
  Object.assign(policy, value);
  if (policy.policyType === 'life_ati' && scheduleChanged) {
    policy.installments = reminders.buildInstallments(policy, policy.installments.map((i) => i.toObject()));
  }
  if (body.status && ['active', 'cancelled'].includes(body.status)) policy.status = body.status;
  await policy.save();
  await reminders.syncPolicy(policy);
  return policy;
}

async function setInstallmentPaid(policy, no, paid) {
  const inst = policy.installments.find((i) => i.no === Number(no));
  if (!inst) throw new HttpError(404, 'Installment not found');
  inst.paid = Boolean(paid);
  inst.paidAt = paid ? today() : undefined;
  await policy.save();
  await reminders.syncPolicy(policy);
  return policy;
}

/** Roll a one-year policy over to its next term. */
async function renewPolicy(policy, { premium, policyNumber } = {}) {
  if (policy.policyType !== 'yearly') throw new HttpError(400, 'Only one-year policies are renewed');
  policy.terms.push({ startDate: policy.startDate, endDate: policy.endDate, premium: policy.premium, renewedAt: today() });
  policy.startDate = policy.endDate;
  policy.endDate = Jalali.addYears(policy.endDate, 1);
  if (premium !== undefined && premium !== null && premium !== '') policy.premium = Number(premium);
  if (policyNumber) {
    await assertUniqueNumber(policyNumber, policy._id);
    policy.policyNumber = policyNumber;
  }
  policy.status = 'active';
  await policy.save();
  // close the remaining renewal calls of the old term
  await FollowUp.updateMany(
    { policy: policy._id, status: 'open', category: 'renewal' },
    { $set: { status: 'cancelled', cancelReason: 'renewed' } },
  );
  await reminders.syncPolicy(policy);
  return policy;
}

/** Reassign a client together with all of their policies and open follow-ups. */
async function reassignClient(client, newStaffId) {
  client.assignedTo = newStaffId;
  await client.save();
  await Policy.updateMany({ client: client._id }, { $set: { assignedTo: newStaffId } });
  await FollowUp.updateMany({ client: client._id, status: 'open' }, { $set: { assignedTo: newStaffId } });
}

/** Reassign a policy together with its client, sibling policies, and open follow-ups. */
async function reassignPolicy(policy, newStaffId) {
  const client = await Client.findById(policy.client);
  if (client) await reassignClient(client, newStaffId);
  policy.assignedTo = newStaffId;
  await policy.save();
  await FollowUp.updateMany({ policy: policy._id, status: 'open' }, { $set: { assignedTo: newStaffId } });
}

/** Short summary used in lists: product, type, status and the current-year installment picture. */
function summarize(policy) {
  return {
    id: policy._id,
    product: policy.product,
    policyType: policy.policyType,
    policyNumber: policy.policyNumber,
    status: policy.status,
    endDate: policy.endDate,
  };
}

module.exports = {
  createPolicy, updatePolicy, setInstallmentPaid, renewPolicy, reassignClient, reassignPolicy, summarize, Client,
};
