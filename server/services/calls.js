/*
 * Log call: record the outcome and note, close the follow-up that prompted the call, apply the
 * outcome's effect, and create the next follow-up.
 */
const { Call, FollowUp, Policy, OUTCOMES } = require('../models');
const { HttpError, today, isIsoDate, clean, Jalali } = require('../util');
const { isId } = require('../access');
const { canHandleFollowUp, isManager } = require('../permissions');
const Rules = require('../../shared/rules');
const reminders = require('./reminders');
const policies = require('./policies');

/** Default next follow-up per outcome (days from today; null = none). The Log call dialog pre-selects these. */
const OUTCOME_DEFAULTS = {
  answered_will_pay: 3,
  already_paid: null,
  no_answer: 1,
  call_back_later: 1,
  wrong_number: null,
  wants_to_stop: null,
};

async function logCall({ user, client, body }) {
  const outcome = body.outcome;
  if (!OUTCOMES.includes(outcome)) throw new HttpError(422, 'Choose the call outcome', { outcome: 'required' });
  const note = clean(body.note || '').slice(0, 2000);
  const callDate = today();

  let nextDate = body.nextDate || null;
  if (body.nextDate === undefined) {
    const d = OUTCOME_DEFAULTS[outcome];
    nextDate = d === null ? null : Jalali.addDays(callDate, d);
  }
  if (outcome === 'wants_to_stop') nextDate = null;
  if (nextDate && (!isIsoDate(nextDate) || nextDate < callDate)) {
    throw new HttpError(422, 'The next follow-up must be today or later', { nextDate: 'notBeforeToday' });
  }
  if (nextDate && Rules.checks.nextDate(nextDate, callDate) === 'tooFarAhead') {
    throw new HttpError(422, 'The next follow-up can be at most a year ahead', { nextDate: 'tooFarAhead' });
  }
  const nextTime = nextDate && body.nextTime ? clean(body.nextTime) : undefined;
  if (nextTime && Rules.checks.time(nextTime)) throw new HttpError(422, 'Enter the time as HH:MM', { nextTime: 'invalidTime' });

  // The follow-up this call answers (from the Today list), or the client's earliest due one.
  let followUp = null;
  if (body.followUpId) {
    if (!isId(body.followUpId)) throw new HttpError(404, 'Follow-up not found');
    followUp = await FollowUp.findOne({ _id: body.followUpId, client: client._id });
    if (!followUp) throw new HttpError(404, 'Follow-up not found');
    if (followUp.status !== 'open') throw new HttpError(409, 'This follow-up was already handled');
    if (!canHandleFollowUp(user, followUp)) throw new HttpError(403, 'This follow-up is assigned to another staff member');
  } else {
    const q = { client: client._id, status: 'open', dueDate: { $lte: callDate } };
    if (!isManager(user)) q.assignedTo = user._id; // staff close only their own follow-ups
    if (body.policyId) q.policy = body.policyId;
    followUp = await FollowUp.findOne(q).sort({ dueDate: 1 });
  }

  let policy = null;
  const policyId = (followUp && followUp.policy) || body.policyId;
  if (policyId) {
    if (!isId(policyId)) throw new HttpError(404, 'Policy not found');
    policy = await Policy.findOne({ _id: policyId, client: client._id });
    if (!policy) throw new HttpError(404, 'Policy not found');
  }

  const call = new Call({
    client: client._id,
    policy: policy && policy._id,
    followUp: followUp && followUp._id,
    staff: user._id,
    outcome,
    context: followUp ? followUp.category : undefined,
    note,
    callDate,
    nextDate: nextDate || undefined,
  });

  // Close the follow-up this call answered.
  if (followUp) {
    followUp.status = 'done';
    followUp.completedAt = new Date();
    followUp.completedOn = callDate;
    followUp.completedBy = user._id;
    followUp.call = call._id;
    await followUp.save();
  }

  // Outcome effects.
  let resolved = false; // the underlying event is settled (installment paid / policy renewed)
  if (outcome === 'already_paid' && policy) {
    const renewalCall = followUp
      ? followUp.category === 'renewal'
      : Jalali.diffDays(policy.endDate, callDate) <= 45;
    if (policy.policyType === 'yearly' && renewalCall) {
      await policies.renewPolicy(policy);
      resolved = true;
    } else if (policy.policyType === 'life_ati') {
      const inst = followUp && followUp.installmentNo
        ? policy.installments.find((i) => i.no === followUp.installmentNo)
        : policy.installments.filter((i) => !i.paid && i.dueDate <= Jalali.addDays(callDate, 10))[0];
      if (inst && !inst.paid) {
        inst.paid = true;
        inst.paidAt = callDate;
        await policy.save();
      }
      resolved = true;
    }
  }
  if (outcome === 'wrong_number') client.wrongNumber = true;
  else if (['answered_will_pay', 'already_paid', 'call_back_later', 'wants_to_stop'].includes(outcome)) client.wrongNumber = false;
  if (outcome === 'wants_to_stop') client.doNotCall = true;
  await client.save();

  // Next follow-up.
  let next = null;
  if (nextDate) {
    const keepsEvent = followUp && !resolved && ['overdue', 'due', 'renewal'].includes(followUp.category);
    next = await FollowUp.create({
      client: client._id,
      policy: policy && policy._id,
      // the follow-up's owner; a staff member's own call-back stays with them; a manager's goes to the responsible staff
      assignedTo: (followUp && followUp.assignedTo) || (isManager(user) ? (policy && policy.assignedTo) || client.assignedTo : user._id),
      dueDate: nextDate,
      dueTime: nextTime,
      eventDate: keepsEvent ? followUp.eventDate : undefined,
      installmentNo: keepsEvent ? followUp.installmentNo : undefined,
      category: keepsEvent ? followUp.category : 'callback',
      ruleKey: 'call',
      source: 'call',
      note,
      status: 'open',
    });
    call.nextFollowUp = next._id;
  }
  await call.save();

  // Re-run generation: cancels reminders of a paid installment, schedules weekly repeats, applies do-not-call.
  if (policy) await reminders.syncPolicy(policy._id);
  if (outcome === 'wants_to_stop') {
    await reminders.syncClient(client);
    for (const p of await Policy.find({ client: client._id })) await reminders.syncPolicy(p);
  }

  return { call, nextFollowUp: next };
}

module.exports = { logCall, OUTCOME_DEFAULTS };
