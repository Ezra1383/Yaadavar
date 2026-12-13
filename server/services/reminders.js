/*
 * Reminder engine.
 *
 * Reminder rules (stored in MongoDB, editable by managers) say *when* to call relative to an event:
 *   installment_due     – each Life & Ati installment (e.g. 7 days before; 3 days after a miss, then weekly)
 *   expiry              – a one-year policy's expiry (30 days before, 7 before, on the day, 7 after if not renewed)
 *   policy_anniversary  – each yearly anniversary of a Life & Ati policy (yearly review)
 *   savings_end         – end of the Life & Ati savings period (retirement / annuity paperwork)
 *   birthday            – the client's birthday, on the Jalali calendar
 *
 * computeEvents() turns a policy (or client) plus the rules into dated follow-ups. It is a pure function,
 * used both to preview reminders on the New client form and to generate them. syncPolicy()/syncClient()
 * write them idempotently: each rule-based follow-up has a dedupeKey, so re-running never duplicates,
 * and follow-ups whose event changed (policy edited, installment paid, policy renewed) are cancelled.
 */
const config = require('../config');
const { today: todayIso, Jalali } = require('../util');
const { Policy, Client, FollowUp, ReminderRule, FREQUENCIES } = require('../models');

const DEFAULT_RULES = [
  { key: 'birthday', appliesTo: 'client', anchor: 'birthday', offsetDays: 0, category: 'milestone', order: 1,
    label: { en: 'Birthday greeting call', fa: 'تماس تبریک تولد' } },
  { key: 'installment_before', appliesTo: 'life_ati', anchor: 'installment_due', offsetDays: -7, category: 'due', order: 10,
    label: { en: 'Installment reminder', fa: 'یادآوری قسط' } },
  { key: 'installment_missed', appliesTo: 'life_ati', anchor: 'installment_due', offsetDays: 3, repeatEveryDays: 7, category: 'overdue', order: 11,
    label: { en: 'Missed installment', fa: 'قسط عقب‌افتاده' } },
  { key: 'yearly_review', appliesTo: 'life_ati', anchor: 'policy_anniversary', offsetDays: -7, category: 'milestone', order: 12,
    label: { en: 'Yearly review and increase', fa: 'بررسی سالانه و افزایش' } },
  { key: 'savings_end', appliesTo: 'life_ati', anchor: 'savings_end', offsetDays: -180, category: 'milestone', order: 13,
    label: { en: 'Retirement: start annuity paperwork', fa: 'بازنشستگی: شروع مدارک مستمری' } },
  { key: 'renewal_30', appliesTo: 'yearly', anchor: 'expiry', offsetDays: -30, category: 'renewal', order: 20,
    label: { en: 'Renewal call', fa: 'تماس تمدید' } },
  { key: 'renewal_7', appliesTo: 'yearly', anchor: 'expiry', offsetDays: -7, category: 'renewal', order: 21,
    label: { en: 'Second renewal call', fa: 'تماس دوم تمدید' } },
  { key: 'renewal_0', appliesTo: 'yearly', anchor: 'expiry', offsetDays: 0, category: 'renewal', order: 22,
    label: { en: 'Last call, expiry day', fa: 'تماس آخر، روز سررسید' } },
  { key: 'renewal_after', appliesTo: 'yearly', anchor: 'expiry', offsetDays: 7, category: 'renewal', order: 23,
    label: { en: 'Follow-up if not renewed', fa: 'پیگیری در صورت عدم تمدید' } },
];

async function ensureDefaultRules() {
  for (const rule of DEFAULT_RULES) {
    await ReminderRule.updateOne({ key: rule.key }, { $setOnInsert: rule }, { upsert: true });
  }
}

async function activeRules() {
  return ReminderRule.find({ active: true }).sort({ order: 1 }).lean();
}

/* ---------- Installment schedule ---------- */

const MAX_INSTALLMENTS = 600;

/**
 * Build the installment schedule of a Life & Ati policy: from startDate, every N Jalali months, until the
 * savings period ends. The amount grows by yearlyIncrease % each policy year. Paid flags of an existing
 * schedule are kept by installment number, so editing a policy does not lose payment history.
 */
function buildInstallments({ startDate, endDate, installmentFrequency = 'monthly', installmentAmount = 0, yearlyIncrease = 0 }, previous = [], today = todayIso()) {
  const step = FREQUENCIES[installmentFrequency] || 1;
  const paidByNo = new Map(previous.map((i) => [i.no, i]));
  const list = [];
  for (let i = 0; i < MAX_INSTALLMENTS; i += 1) {
    const dueDate = Jalali.addMonths(startDate, i * step);
    if (dueDate >= endDate) break;
    const policyYear = Math.floor((i * step) / 12);
    const amount = Math.round((installmentAmount * (1 + yearlyIncrease / 100) ** policyYear) / 1000) * 1000;
    const prev = paidByNo.get(i + 1);
    // New schedules: installments already due before today are assumed paid; staff can untick them.
    const paid = prev ? prev.paid : dueDate < today;
    list.push({ no: i + 1, dueDate, amount, paid, paidAt: prev ? prev.paidAt : (paid ? dueDate : undefined) });
  }
  return list;
}

/* ---------- Pure event computation ---------- */

function nextBirthdays(birthDate, from, to) {
  if (!birthDate) return [];
  const b = Jalali.fromISO(birthDate);
  const fy = Jalali.fromISO(from).jy;
  const out = [];
  for (let jy = fy - 1; jy <= fy + 2; jy += 1) {
    const iso = Jalali.toISO(jy, b.jm, Math.min(b.jd, Jalali.monthLength(jy, b.jm)));
    if (iso > birthDate && iso <= to) out.push(iso);
  }
  return out;
}

function anniversaries(startDate, endDate, to) {
  const out = [];
  for (let n = 1; n < 100; n += 1) {
    const iso = Jalali.addYears(startDate, n);
    if (iso >= endDate || iso > to) break;
    out.push(iso);
  }
  return out;
}

/**
 * Compute rule-based follow-ups for one policy or one client.
 * subject: { kind: 'policy', policy, client } | { kind: 'client', client }
 * Returns [{ ruleKey, dueDate, eventDate, category, installmentNo, seq, dedupeKey }]
 *
 * Window: events whose reminder date falls between today and today + horizon. If a reminder date has
 * already passed but the event itself has not (a policy entered 20 days before expiry), the latest
 * missed reminder for that event is created for today ("catch-up"), so nothing slips through.
 * Missed-installment rules are created even when their date is in the past: the installment is overdue.
 */
function computeEvents(subject, rules, today = todayIso(), horizon = config.horizonDays) {
  const to = Jalali.addDays(today, horizon);
  const events = [];
  const idPart = subject.kind === 'policy' ? String(subject.policy._id || 'new') : `client:${subject.client._id || 'new'}`;

  // Group of (rule, eventDate, extra) for each anchor occurrence.
  const occurrences = [];
  if (subject.kind === 'client') {
    if (!subject.client.doNotCall) {
      for (const rule of rules.filter((r) => r.appliesTo === 'client' && r.anchor === 'birthday')) {
        for (const ev of nextBirthdays(subject.client.birthDate, Jalali.addDays(today, -400), to)) {
          occurrences.push({ rule, eventDate: ev });
        }
      }
    }
  } else {
    const p = subject.policy;
    if (p.status && p.status !== 'active') return { events: [], validKeys: new Set() };
    if (subject.client && subject.client.doNotCall) return { events: [], validKeys: new Set() };
    const policyRules = rules.filter((r) => r.appliesTo === p.policyType);
    for (const rule of policyRules) {
      if (rule.anchor === 'installment_due') {
        for (const inst of p.installments || []) {
          if (!inst.paid) occurrences.push({ rule, eventDate: inst.dueDate, installmentNo: inst.no });
        }
      } else if (rule.anchor === 'expiry') {
        occurrences.push({ rule, eventDate: p.endDate });
      } else if (rule.anchor === 'savings_end') {
        occurrences.push({ rule, eventDate: p.endDate });
      } else if (rule.anchor === 'policy_anniversary') {
        for (const ev of anniversaries(p.startDate, p.endDate, Jalali.addDays(to, 365))) occurrences.push({ rule, eventDate: ev });
      }
    }
  }

  // Catch-up candidates per event: the latest passed reminder whose event is still ahead.
  const catchUp = new Map();
  for (const occ of occurrences) {
    const { rule, eventDate } = occ;
    const dueDate = Jalali.addDays(eventDate, rule.offsetDays);
    const base = {
      ruleKey: rule.key, eventDate, category: rule.category, installmentNo: occ.installmentNo,
    };
    if (rule.category === 'overdue') {
      // Missed installment: due once the grace period has passed, however long ago.
      if (dueDate <= to) events.push({ ...base, dueDate, seq: 0 });
    } else if (dueDate >= today && dueDate <= to) {
      events.push({ ...base, dueDate, seq: 0 });
    } else if (dueDate < today && eventDate >= today) {
      const k = `${eventDate}|${occ.installmentNo || ''}`;
      const cur = catchUp.get(k);
      if (!cur || rule.offsetDays > cur.rule.offsetDays) catchUp.set(k, { rule, base });
    }
  }
  for (const { rule, base } of catchUp.values()) {
    // Only if no reminder for this event is scheduled from today on (that one will do).
    const scheduled = events.some((e) => e.eventDate === base.eventDate && e.installmentNo === base.installmentNo && e.category !== 'overdue');
    if (!scheduled) events.push({ ...base, offsetDays: rule.offsetDays, dueDate: today, seq: -1 });
  }

  // The key names the rule, its timing and the event, so a changed rule timing or a moved event gives a
  // new key; open follow-ups whose key is no longer valid are cancelled by cancelStale().
  const keyOf = (ruleKey, offset, eventDate, inst) => `${idPart}|${ruleKey}|${offset}|${eventDate}|${inst || 0}`;
  const offsets = new Map(rules.map((r) => [r.key, r.offsetDays]));
  for (const e of events) e.dedupeKey = keyOf(e.ruleKey, offsets.get(e.ruleKey), e.eventDate, e.installmentNo);
  const validKeys = new Set(occurrences.map((o) => keyOf(o.rule.key, o.rule.offsetDays, o.eventDate, o.installmentNo)));
  events.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  return { events, validKeys };
}

/* ---------- Writing follow-ups ---------- */

async function upsertEvents(events, common) {
  if (!events.length) return;
  const existing = new Set((await FollowUp.find({ dedupeKey: { $in: events.map((e) => e.dedupeKey) } })
    .select('dedupeKey').lean()).map((f) => f.dedupeKey));
  const ops = events.filter((e) => !existing.has(e.dedupeKey)).map((e) => ({
    updateOne: {
      filter: { dedupeKey: e.dedupeKey },
      update: {
        $setOnInsert: {
          ...common,
          dueDate: e.dueDate, eventDate: e.eventDate, category: e.category, ruleKey: e.ruleKey,
          installmentNo: e.installmentNo, seq: e.seq, source: 'rule', status: 'open', dedupeKey: e.dedupeKey,
        },
      },
      upsert: true,
    },
  }));
  if (ops.length) await FollowUp.bulkWrite(ops, { ordered: false });
}

/**
 * Keep the Today list to one call per event: when a later reminder for the same event is due
 * (second renewal call, or the missed-installment call after the reminder), older unanswered ones are
 * superseded. Greeting-type milestones that were not made in time expire.
 */
const MILESTONE_GRACE = { birthday: 7, yearly_review: 30 };
async function tidyDue(filter, today) {
  const due = await FollowUp.find({ ...filter, source: 'rule', status: 'open', dueDate: { $lte: today } })
    .select('eventDate installmentNo dueDate ruleKey category seq').sort({ dueDate: -1, seq: -1 }).lean();
  const seen = new Set();
  const superseded = [];
  const expired = [];
  for (const f of due) {
    const grace = MILESTONE_GRACE[f.ruleKey];
    if (grace !== undefined && f.eventDate && Jalali.diffDays(today, f.eventDate) > grace) { expired.push(f._id); continue; }
    const k = `${f.eventDate}|${f.installmentNo || 0}|${f.category === 'milestone' ? f.ruleKey : 'x'}`;
    if (seen.has(k)) superseded.push(f._id);
    else seen.add(k);
  }
  if (superseded.length) await FollowUp.updateMany({ _id: { $in: superseded } }, { $set: { status: 'cancelled', cancelReason: 'superseded' } });
  if (expired.length) await FollowUp.updateMany({ _id: { $in: expired } }, { $set: { status: 'cancelled', cancelReason: 'expired' } });
}

/** Cancel open rule-based follow-ups whose event no longer exists (event moved, paid, renewed, rule timing changed). */
async function cancelStale(filter, validKeys, reason) {
  const open = await FollowUp.find({ ...filter, source: 'rule', status: 'open' }).select('dedupeKey seq').lean();
  const stale = open.filter((f) => {
    if (f.seq > 0) return false; // weekly repeats of a missed installment are validated in scheduleRepeats
    return !validKeys.has(f.dedupeKey);
  });
  if (stale.length) {
    await FollowUp.updateMany({ _id: { $in: stale.map((f) => f._id) } }, { $set: { status: 'cancelled', cancelReason: reason } });
  }
}

/** Weekly repeats for missed installments that have no open follow-up left ("then weekly until paid"). */
async function scheduleRepeats(policy, rules, today) {
  const repeatRules = rules.filter((r) => r.appliesTo === policy.policyType && r.anchor === 'installment_due' && r.repeatEveryDays > 0);
  if (!repeatRules.length || policy.status !== 'active') return;
  const unpaid = (policy.installments || []).filter((i) => !i.paid);
  const unpaidNos = new Set(unpaid.map((i) => i.no));

  // cancel repeats/callbacks of installments that are now paid
  await FollowUp.updateMany(
    { policy: policy._id, status: 'open', installmentNo: { $exists: true, $nin: [...unpaidNos] }, category: { $in: ['overdue', 'due'] } },
    { $set: { status: 'cancelled', cancelReason: 'paid' } },
  );

  for (const rule of repeatRules) {
    for (const inst of unpaid) {
      const first = Jalali.addDays(inst.dueDate, rule.offsetDays);
      if (first > today) continue;
      const hasOpen = await FollowUp.exists({ policy: policy._id, installmentNo: inst.no, status: 'open' });
      if (hasOpen) continue;
      const last = await FollowUp.findOne({ policy: policy._id, installmentNo: inst.no, status: 'done' })
        .sort({ completedOn: -1, completedAt: -1 }).select('completedOn completedAt dueDate').lean();
      if (!last) continue; // the first missed-installment reminder is still to be created by computeEvents
      const lastDay = last.completedOn || (last.completedAt ? todayFromDate(last.completedAt) : last.dueDate);
      let k = Math.max(1, Math.floor(Jalali.diffDays(lastDay, first) / rule.repeatEveryDays) + 1);
      let dueDate = Jalali.addDays(first, k * rule.repeatEveryDays);
      while (dueDate <= lastDay) { k += 1; dueDate = Jalali.addDays(first, k * rule.repeatEveryDays); }
      await FollowUp.updateOne(
        { dedupeKey: `${policy._id}|${rule.key}|${inst.dueDate}|${inst.no}|r${k}` },
        {
          $setOnInsert: {
            client: policy.client._id || policy.client, policy: policy._id, assignedTo: policy.assignedTo,
            dueDate, eventDate: inst.dueDate, category: rule.category, ruleKey: rule.key, installmentNo: inst.no,
            seq: k, source: 'rule', status: 'open',
          },
        },
        { upsert: true },
      );
    }
  }
}

function todayFromDate(d) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: config.tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

async function syncPolicy(policyOrId, rules) {
  const policy = typeof policyOrId === 'object' && policyOrId.installments !== undefined
    ? policyOrId : await Policy.findById(policyOrId);
  if (!policy) return;
  rules = rules || await activeRules();
  const client = await Client.findById(policy.client).lean();
  const today = todayIso();
  const { events, validKeys } = computeEvents({ kind: 'policy', policy, client }, rules, today);
  await cancelStale({ policy: policy._id }, validKeys, 'policy changed');
  await upsertEvents(events, { client: policy.client, policy: policy._id, assignedTo: policy.assignedTo });
  await tidyDue({ policy: policy._id }, today);
  await scheduleRepeats(policy, rules, today);
  if (policy.status !== 'active' || (client && client.doNotCall)) {
    await FollowUp.updateMany({ policy: policy._id, status: 'open' }, { $set: { status: 'cancelled', cancelReason: 'policy inactive' } });
  }
}

async function syncClient(clientOrId, rules) {
  const client = typeof clientOrId === 'object' && clientOrId.firstName ? clientOrId : await Client.findById(clientOrId);
  if (!client) return;
  rules = rules || await activeRules();
  const { events, validKeys } = computeEvents({ kind: 'client', client }, rules);
  await cancelStale({ client: client._id, policy: null }, validKeys, 'client changed');
  await upsertEvents(events, { client: client._id, policy: null, assignedTo: client.assignedTo });
  await tidyDue({ client: client._id, policy: null }, todayIso());
  if (client.doNotCall) {
    await FollowUp.updateMany({ client: client._id, status: 'open' }, { $set: { status: 'cancelled', cancelReason: 'do not call' } });
  }
}

/** Re-run generation for everything: on start-up, hourly, and after rules change. */
async function syncAll() {
  const rules = await activeRules();
  // follow-ups of rules that were switched off
  const activeKeys = rules.map((r) => r.key);
  await FollowUp.updateMany(
    { source: 'rule', status: 'open', ruleKey: { $nin: activeKeys } },
    { $set: { status: 'cancelled', cancelReason: 'rule disabled' } },
  );
  for await (const client of Client.find()) await syncClient(client, rules);
  for await (const policy of Policy.find({ status: 'active' })) {
    // a one-year policy past its expiry (and its after-expiry follow-up) becomes expired
    const today = todayIso();
    if (policy.policyType === 'yearly' && Jalali.addDays(policy.endDate, 30) < today) {
      policy.status = 'expired';
      await policy.save();
    }
    await syncPolicy(policy, rules);
  }
}

/** Preview for the New client form: what reminders will be created, without saving anything. */
function preview({ client = {}, policy = null }, rules, limit = 8) {
  const today = todayIso();
  const items = [];
  items.push(...computeEvents({ kind: 'client', client: { ...client, _id: 'new' } }, rules, today).events);
  if (policy && policy.startDate && policy.endDate) {
    const p = { ...policy, _id: 'new', status: 'active' };
    if (p.policyType === 'life_ati') p.installments = buildInstallments(p, [], today);
    items.push(...computeEvents({ kind: 'policy', policy: p, client }, rules, today).events);
  }
  // For a preview, the first occurrence of each rule is what helps; then the rest by date.
  items.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const firstOfRule = [];
  const seen = new Set();
  for (const it of items) {
    if (!seen.has(it.ruleKey)) { seen.add(it.ruleKey); firstOfRule.push(it); }
  }
  const order = new Map(rules.map((r) => [r.key, r.order]));
  firstOfRule.sort((a, b) => (order.get(a.ruleKey) - order.get(b.ruleKey)) || a.dueDate.localeCompare(b.dueDate));
  return {
    items: firstOfRule.slice(0, limit).map(({ ruleKey, dueDate, eventDate, category }) => ({ ruleKey, dueDate, eventDate, category })),
    total: items.length,
  };
}

let timer = null;
function startScheduler() {
  const run = () => syncAll().catch((e) => console.error('Reminder sync failed:', e));
  timer = setInterval(run, 60 * 60 * 1000);
  timer.unref();
  return run();
}

module.exports = {
  DEFAULT_RULES, ensureDefaultRules, activeRules, buildInstallments, computeEvents,
  syncPolicy, syncClient, syncAll, preview, startScheduler,
};
