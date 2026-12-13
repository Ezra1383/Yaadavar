/*
 * End-to-end API test of the core follow-up workflow (weeks 5–8 milestones):
 *   policy entered → reminder generated → Today list → staff calls client → outcome recorded → next follow-up created
 * Runs against a throwaway in-memory MongoDB. `npm test`
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const db = require('../server/db');
const { createApp } = require('../server/app');
const reminders = require('../server/services/reminders');
const { nationalId } = require('../server/seed');
const { User, FollowUp, Policy } = require('../server/models');
const Jalali = require('../shared/jalali');

const T = '2026-11-21'; // Saturday 30 Aban 1405, the date used in the Figma prototype
const day = (n) => Jalali.addDays(T, n);
let server;
let base;

function agent() {
  let cookie = '';
  const call = async (method, path, body) => {
    const res = await fetch(base + path, {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
    return { status: res.status, data };
  };
  return {
    get: (p) => call('GET', p),
    post: (p, b = {}) => call('POST', p, b),
    put: (p, b = {}) => call('PUT', p, b),
    login: (username, password = 'secret123') => call('POST', '/api/auth/login', { username, password }),
  };
}

const onDay = (iso) => { process.env.TODAY_OVERRIDE = iso; };

const sara = agent();
const ali = agent();
const boss = agent();

test.before(async () => {
  onDay(T);
  await db.connect({ ephemeral: true });
  await reminders.ensureDefaultRules();
  const hash = await bcrypt.hash('secret123', 4);
  await User.create([
    { username: 'sara', name: 'Sara Mousavi', role: 'staff', passwordHash: hash },
    { username: 'ali', name: 'Ali Tehrani', role: 'staff', passwordHash: hash },
    { username: 'boss', name: 'Neda Rahimi', role: 'manager', passwordHash: hash },
  ]);
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  delete process.env.TODAY_OVERRIDE;
  server.close();
  await db.disconnect();
});

test('login and role control', async () => {
  assert.equal((await sara.login('sara', 'wrong-password')).status, 401);
  assert.equal((await sara.get('/api/today')).status, 401);
  const ok = await sara.login('sara');
  assert.equal(ok.status, 200);
  assert.equal(ok.data.user.role, 'staff');
  await ali.login('ali');
  await boss.login('boss');
  assert.equal((await sara.get('/api/users')).status, 403, 'staff cannot list users');
  assert.equal((await boss.get('/api/users')).status, 200);
  assert.equal((await sara.put('/api/rules/renewal_30', { offsetDays: -45 })).status, 403, 'staff cannot change rules');
});

let yearlyClientId;
let yearlyPolicyId;

test('add client with a one-year policy: validation, then reminders generated from the policy', async () => {
  const bad = await sara.post('/api/clients', { firstName: 'Amir', lastName: 'Sadeghi', mobile: '12345', nationalId: '1234567890' });
  assert.equal(bad.status, 422);
  assert.equal(bad.data.fields.mobile, 'invalidMobile');
  assert.equal(bad.data.fields.nationalId, 'invalidNationalId');

  const start = Jalali.toISO(1405, 8, 20); // 20 Aban 1405
  const expiry = Jalali.addYears(start, 1); // 20 Aban 1406
  const res = await sara.post('/api/clients', {
    firstName: 'Amir', lastName: 'Sadeghi', mobile: '۰۹۱۲۶۶۶۴۴۲۲', nationalId: nationalId('007891234'),
    birthDate: Jalali.toISO(1372, 7, 14), city: 'Tehran',
    policy: { policyType: 'yearly', product: 'car_third_party', policyNumber: '1405/447210', startDate: start, endDate: expiry, premium: '48,000,000', paymentMethod: 'cash' },
  });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  yearlyClientId = res.data.client.id;
  yearlyPolicyId = res.data.policy.id;

  const profile = await sara.get(`/api/clients/${yearlyClientId}`);
  assert.equal(profile.data.client.mobile, '09126664422', 'Persian digits normalised');
  const dates = profile.data.followUps.map((f) => `${f.ruleKey}:${Jalali.format(f.dueDate)}`);
  // Same reminders as the Figma "New client" panel
  assert.ok(dates.includes('birthday:14 Mehr 1406'), dates.join(', '));
  assert.ok(dates.includes('renewal_30:20 Mehr 1406'));
  assert.ok(dates.includes('renewal_7:13 Aban 1406'));
  assert.ok(dates.includes('renewal_0:20 Aban 1406'));
  assert.ok(dates.includes('renewal_after:27 Aban 1406'));

  const dup = await sara.post('/api/clients', { firstName: 'X', lastName: 'Y', mobile: '09126664422' });
  assert.equal(dup.status, 409, 'duplicate mobile rejected');
});

test('search by name, phone and policy number', async () => {
  for (const q of ['amir sad', '6664422', '447210']) {
    const r = await sara.get(`/api/clients?q=${encodeURIComponent(q)}`);
    assert.equal(r.data.total, 1, q);
  }
  const typed = await sara.get('/api/clients?type=life_ati');
  assert.equal(typed.data.total, 0);
});

let lifeClientId;
let lifePolicyId;

test('Life & Ati: installments, missed installment appears as overdue on Today', async () => {
  const res = await sara.post('/api/clients', {
    firstName: 'Maryam', lastName: 'Ahmadi', mobile: '09123456789', birthDate: Jalali.toISO(1368, 5, 12),
    policy: {
      policyType: 'life_ati', policyNumber: '1403/278541', startDate: Jalali.toISO(1403, 4, 25), endDate: Jalali.toISO(1423, 4, 25),
      installmentAmount: 3500000, installmentFrequency: 'monthly', yearlyIncrease: 15,
    },
  });
  assert.equal(res.status, 201);
  lifeClientId = res.data.client.id;
  lifePolicyId = res.data.policy.id;
  const policy = await Policy.findById(lifePolicyId);
  assert.equal(policy.installments[0].amount, 3500000);
  assert.equal(policy.installments[12].amount, 4025000, '15% yearly increase in the second policy year');

  // 25 Aban 1405 (5 days ago) was not paid: untick it.
  const aban = policy.installments.find((i) => i.dueDate === Jalali.toISO(1405, 8, 25));
  assert.ok(aban && aban.paid, 'past installments default to paid');
  assert.equal((await sara.post(`/api/policies/${lifePolicyId}/installments/${aban.no}`, { paid: false })).status, 200);

  const today = await sara.get('/api/today');
  const item = today.data.items.find((i) => i.client.id === lifeClientId);
  assert.ok(item, 'missed installment is on the Today list');
  assert.equal(item.category, 'overdue');
  assert.equal(item.ruleKey, 'installment_missed');
  assert.equal(item.dueDate, Jalali.addDays(aban.dueDate, 3), '3 days after the miss');
  assert.equal(today.data.stats.overdueInstallments, 1);
});

test('Log call → outcome recorded → next follow-up created; Today list updated', async () => {
  const today = await sara.get('/api/today');
  const item = today.data.items.find((i) => i.client.id === lifeClientId);
  const res = await sara.post(`/api/clients/${lifeClientId}/calls`, {
    followUpId: item.id, outcome: 'answered_will_pay', note: 'Will pay through the app on Thursday.', nextDate: day(3),
  });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  assert.equal(res.data.nextFollowUp.dueDate, day(3));

  const after = await sara.get('/api/today');
  assert.ok(!after.data.items.some((i) => i.id === item.id), 'handled follow-up left the list');
  assert.equal(after.data.stats.callsLogged, 1);

  const again = await sara.post(`/api/clients/${lifeClientId}/calls`, { followUpId: item.id, outcome: 'no_answer' });
  assert.equal(again.status, 409, 'cannot log the same follow-up twice');

  const profile = await sara.get(`/api/clients/${lifeClientId}`);
  assert.equal(profile.data.calls.length, 1);
  assert.equal(profile.data.calls[0].note, 'Will pay through the app on Thursday.');
  assert.equal(profile.data.followUps[0].dueDate, day(3));
  assert.equal(profile.data.followUps[0].source, 'call');
});

test('no answer → weekly repeat until paid; "already paid" closes the installment', async () => {
  onDay(day(3));
  let today = await sara.get('/api/today');
  let item = today.data.items.find((i) => i.client.id === lifeClientId);
  assert.ok(item && item.source === 'call', 'the follow-up from the call is due on its day');
  await sara.post(`/api/clients/${lifeClientId}/calls`, { followUpId: item.id, outcome: 'no_answer', nextDate: null });

  // still unpaid → next weekly reminder (due+3, +7, +14 ...) after the last call
  const policy = await Policy.findById(lifePolicyId);
  const aban = policy.installments.find((i) => !i.paid && i.dueDate < T);
  const repeat = await FollowUp.findOne({ policy: lifePolicyId, installmentNo: aban.no, status: 'open' });
  assert.ok(repeat, 'weekly repeat scheduled');
  assert.equal(repeat.seq > 0, true);
  assert.equal(Jalali.diffDays(repeat.dueDate, Jalali.addDays(aban.dueDate, 3)) % 7, 0);
  assert.ok(repeat.dueDate > day(3));

  onDay(repeat.dueDate);
  today = await sara.get('/api/today');
  item = today.data.items.find((i) => i.id === String(repeat._id));
  assert.ok(item);
  const paid = await sara.post(`/api/clients/${lifeClientId}/calls`, { followUpId: item.id, outcome: 'already_paid' });
  assert.equal(paid.status, 201);
  assert.equal(paid.data.nextFollowUp, null);
  const updated = await Policy.findById(lifePolicyId);
  assert.equal(updated.installments.find((i) => i.no === aban.no).paid, true);
  assert.equal(await FollowUp.countDocuments({ policy: lifePolicyId, installmentNo: aban.no, status: 'open' }), 0);
  onDay(T);
});

test('one-year policy: renewal calls on the Today list, "already renewed" rolls the policy over', async () => {
  const policy = await Policy.findById(yearlyPolicyId);
  onDay(Jalali.addDays(policy.endDate, -30));
  const today = await sara.get('/api/today');
  const item = today.data.items.find((i) => i.client.id === yearlyClientId && i.category === 'renewal');
  assert.ok(item, 'renewal call 30 days before expiry');
  const res = await sara.post(`/api/clients/${yearlyClientId}/calls`, { followUpId: item.id, outcome: 'already_paid', nextDate: null });
  assert.equal(res.status, 201);
  const renewed = await Policy.findById(yearlyPolicyId);
  assert.equal(renewed.startDate, policy.endDate);
  assert.equal(renewed.endDate, Jalali.addYears(policy.endDate, 1));
  assert.equal(renewed.terms.length, 1);
  const open = await FollowUp.find({ policy: yearlyPolicyId, status: 'open', category: 'renewal' });
  assert.ok(open.length >= 3);
  assert.ok(open.every((f) => f.eventDate === renewed.endDate), 'old-term renewal calls closed, new ones set');
  onDay(T);
});

test('staff see only their own clients; managers see and reassign', async () => {
  assert.equal((await ali.get(`/api/clients/${lifeClientId}`)).status, 403);
  assert.equal((await ali.get('/api/clients')).data.total, 0);
  assert.equal((await ali.get('/api/today')).data.items.length, 0);
  const all = await boss.get('/api/clients');
  assert.equal(all.data.total, 2);

  const aliUser = await User.findOne({ username: 'ali' });
  assert.equal((await sara.put(`/api/clients/${lifeClientId}`, { assignedTo: String(aliUser._id) })).status, 403);
  assert.equal((await boss.put(`/api/clients/${lifeClientId}`, { assignedTo: String(aliUser._id) })).status, 200);
  assert.equal((await ali.get(`/api/clients/${lifeClientId}`)).status, 200);
  const open = await FollowUp.find({ client: lifeClientId, status: 'open' });
  assert.ok(open.length > 0 && open.every((f) => String(f.assignedTo) === String(aliUser._id)), 'follow-ups moved with the client');
});

test('manager changes a rule timing: open reminders are regenerated', async () => {
  const added = await boss.post(`/api/clients/${lifeClientId}/policies`, {
    policyType: 'yearly', product: 'car_body', policyNumber: '1405/730055', startDate: T, endDate: Jalali.addYears(T, 1), premium: 120000000,
  });
  assert.equal(added.status, 201, JSON.stringify(added.data));
  const policy = await Policy.findById(added.data.policy.id);
  const before = await FollowUp.findOne({ policy: policy._id, ruleKey: 'renewal_30', status: 'open' });
  assert.equal(before.dueDate, Jalali.addDays(policy.endDate, -30));
  const r = await boss.put('/api/rules/renewal_30', { offsetDays: -45 });
  assert.equal(r.status, 200);
  const f = await FollowUp.findOne({ policy: policy._id, ruleKey: 'renewal_30', status: 'open' });
  assert.equal(f.dueDate, Jalali.addDays(policy.endDate, -45));
  assert.equal((await FollowUp.findById(before._id)).status, 'cancelled', 'old timing replaced');
  const preview = await sara.post('/api/reminders/preview', {
    policy: { policyType: 'yearly', startDate: T, endDate: Jalali.addYears(T, 1) },
  });
  const p30 = preview.data.items.find((i) => i.ruleKey === 'renewal_30');
  assert.equal(p30.dueDate, Jalali.addDays(Jalali.addYears(T, 1), -45));
  await boss.put('/api/rules/renewal_30', { offsetDays: -30 });
});

test('wants to stop: client marked do-not-call and reminders stopped', async () => {
  const res = await boss.post(`/api/clients/${yearlyClientId}/calls`, { outcome: 'wants_to_stop', note: 'Asked not to be called.' });
  assert.equal(res.status, 201);
  const profile = await boss.get(`/api/clients/${yearlyClientId}`);
  assert.equal(profile.data.client.doNotCall, true);
  assert.equal(profile.data.followUps.length, 0);
});
