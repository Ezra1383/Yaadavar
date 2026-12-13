/*
 * API tests for weeks 9–10: permissions between staff and manager, validation and error codes,
 * timed call-backs and alerts, the manager overview and reassigning, the audit log, feedback,
 * usability sessions with the SUS score, the test-data reset, health/config, and Jalali vs. ICU.
 * Runs against a throwaway in-memory MongoDB. `npm test`
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const db = require('../server/db');
const config = require('../server/config');
const { createApp } = require('../server/app');
const reminders = require('../server/services/reminders');
const { User, Client, Feedback, FollowUp } = require('../server/models');
const Jalali = require('../shared/jalali');
const Usability = require('../shared/usability');

const T = '2026-11-21'; // Saturday 30 Aban 1405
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
    const type = res.headers.get('content-type') || '';
    // CSV is decoded by hand so the byte-order mark Excel needs stays visible to the test
    const data = type.includes('json') ? await res.json() : new TextDecoder('utf-8', { ignoreBOM: true }).decode(await res.arrayBuffer());
    return { status: res.status, data, headers: res.headers };
  };
  return {
    get: (p) => call('GET', p),
    post: (p, b = {}) => call('POST', p, b),
    put: (p, b = {}) => call('PUT', p, b),
    patch: (p, b = {}) => call('PATCH', p, b),
    login: (username, password = 'secret123') => call('POST', '/api/auth/login', { username, password }),
  };
}

const onDay = (iso) => { process.env.TODAY_OVERRIDE = iso; };
const atTime = (hhmm) => { process.env.TIME_OVERRIDE = hhmm; };

const sara = agent();
const ali = agent();
const boss = agent();
const root = agent();
const ids = {};

test.before(async () => {
  onDay(T);
  atTime('09:00');
  await db.connect({ ephemeral: true });
  await reminders.ensureDefaultRules();
  const hash = await bcrypt.hash('secret123', 4);
  const [s, a, b] = await User.create([
    { username: 'sara', name: 'Sara Mousavi', role: 'staff', passwordHash: hash },
    { username: 'ali', name: 'Ali Tehrani', role: 'staff', passwordHash: hash },
    { username: 'boss', name: 'Neda Rahimi', role: 'manager', passwordHash: hash },
    { username: 'root', name: 'Admin', role: 'admin', passwordHash: hash },
  ]);
  ids.sara = String(s._id);
  ids.ali = String(a._id);
  ids.boss = String(b._id);
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  delete process.env.TODAY_OVERRIDE;
  delete process.env.TIME_OVERRIDE;
  server.close();
  await db.disconnect();
});

test('health and config are public; errors carry a code and a request id', async () => {
  const anon = agent();
  const health = await anon.get('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.ok, true);
  assert.equal(health.data.db, 'up');

  const cfg = await anon.get('/api/config');
  assert.equal(cfg.status, 200);
  assert.equal(cfg.data.env, 'development');
  assert.equal(cfg.data.testData, true);
  assert.equal(cfg.data.tz, 'Asia/Tehran');

  const denied = await anon.get('/api/today');
  assert.equal(denied.status, 401);
  assert.equal(typeof denied.data.code, 'string', 'error code for the translated message');
  assert.ok(denied.headers.get('x-request-id'), 'request id header');
  assert.equal(denied.headers.get('cache-control'), 'no-store');

  const missing = await anon.get('/api/nothing-here');
  assert.equal(missing.status, 401, 'unknown API paths still need a sign-in');
});

test('sign-in returns the permission list the menu is built from', async () => {
  const s = await sara.login('sara');
  const b = await boss.login('boss');
  const r = await root.login('root');
  await ali.login('ali');
  assert.deepEqual(s.data.user.permissions, [], 'staff have no extra permissions');
  assert.ok(b.data.user.permissions.includes('overview.view'));
  assert.ok(b.data.user.permissions.includes('followups.reassign'));
  assert.ok(!b.data.user.permissions.includes('testdata.reset'), 'only admins reset test data');
  assert.ok(r.data.user.permissions.includes('testdata.reset'));
  assert.deepEqual(s.data.user.alertPrefs, { sound: true, desktop: true });

  const prefs = await sara.patch('/api/auth/me', { alertPrefs: { sound: false } });
  assert.equal(prefs.status, 200);
  assert.deepEqual(prefs.data.user.alertPrefs, { sound: false, desktop: true });
  await sara.patch('/api/auth/me', { alertPrefs: { sound: true } });
});

test('validation: the shared rules are enforced on the server with field codes', async () => {
  const bad = await sara.post('/api/clients', {
    firstName: 'Amir2', lastName: 'x'.repeat(61), mobile: '09121234567', birthDate: day(10),
    policy: { policyType: 'yearly', product: 'fire', policyNumber: '#1', startDate: T, endDate: Jalali.addYears(T, 3), premium: 1e14 },
  });
  assert.equal(bad.status, 422);
  assert.equal(bad.data.code, 'checkFields');
  const f = bad.data.fields;
  assert.equal(f.firstName, 'invalidName');
  assert.equal(f.lastName, 'tooLong');
  assert.equal(f.birthDate, 'invalidDate', 'birth date in the future');
  assert.equal(f['policy.policyNumber'] || f.policyNumber, 'invalidPolicyNumber');
  assert.equal(f['policy.premium'] || f.premium, 'amountTooLarge');
  assert.equal(f['policy.endDate'] || f.endDate, 'termTooLong', 'a one-year policy cannot run 3 years');

  const shortLife = await sara.post('/api/clients', {
    firstName: 'Leila', lastName: 'Sharifi', mobile: '09121234567',
    policy: { policyType: 'life_ati', policyNumber: '1405/100001', startDate: T, endDate: day(100), installmentAmount: 1000000, installmentFrequency: 'monthly' },
  });
  assert.equal(shortLife.status, 422);
  const sf = shortLife.data.fields;
  assert.equal(sf['policy.endDate'] || sf.endDate, 'termTooShort');

  const ok = await sara.post('/api/clients', {
    firstName: 'ليلا', lastName: 'شريفي', mobile: '۰۹۱۲۱۲۳۴۵۶۷', // Arabic-keyboard ي is stored as Persian ی
    policy: { policyType: 'life_ati', policyNumber: '۱۴۰۵/۱۰۰۰۰۱', startDate: T, endDate: Jalali.addYears(T, 20), installmentAmount: '۲٬۰۰۰٬۰۰۰', installmentFrequency: 'monthly' },
  });
  assert.equal(ok.status, 201, JSON.stringify(ok.data));
  assert.equal(ok.data.client.lastName ?? (await Client.findById(ok.data.client.id)).lastName, 'شریفی');
  ids.leila = ok.data.client.id;
  ids.leilaPolicy = ok.data.policy.id;
  const search = await sara.get(`/api/clients?q=${encodeURIComponent('شريفي')}`);
  assert.equal(search.data.total, 1, 'search ignores Arabic vs Persian letters');
});

test('permissions: staff change only their own records; managers can do more', async () => {
  // A client of Ali's with a one-year policy; reassigning the policy also reassigns the client and sibling policies.
  const made = await boss.post('/api/clients', {
    firstName: 'Parisa', lastName: 'Ebrahimi', mobile: '09121230987', assignedTo: ids.ali, birthDate: Jalali.toISO(1370, 10, 5),
    policy: { policyType: 'yearly', product: 'fire', policyNumber: '1405/200002', startDate: T, endDate: Jalali.addYears(T, 1), premium: 9000000 },
  });
  assert.equal(made.status, 201, JSON.stringify(made.data));
  ids.parisa = made.data.client.id;
  ids.parisaPolicy = made.data.policy.id;

  // Before handover, Sara cannot view or change Ali's client or policy.
  assert.equal((await sara.get(`/api/clients/${ids.parisa}`)).status, 403, 'not Sara\'s client yet');
  const editDenied = await sara.put(`/api/clients/${ids.parisa}`, { city: 'Karaj' });
  assert.equal(editDenied.status, 403);
  assert.equal(editDenied.data.code, 'clientNotYours');
  assert.equal((await sara.post(`/api/clients/${ids.parisa}/policies`, {
    policyType: 'yearly', product: 'car_body', policyNumber: '1405/200003', startDate: T, endDate: Jalali.addYears(T, 1), premium: 1000,
  })).status, 403, 'cannot add policies to a colleague\'s client');
  assert.equal((await sara.put(`/api/policies/${ids.parisaPolicy}`, { premium: 9500000 })).status, 403, 'cannot edit a colleague\'s policy');

  // Reassigning the policy as a manager moves the client, policy, and all open follow-ups to Sara.
  const handOver = await boss.put(`/api/policies/${ids.parisaPolicy}`, { assignedTo: ids.sara });
  assert.equal(handOver.status, 200, JSON.stringify(handOver.data));

  const view = await sara.get(`/api/clients/${ids.parisa}`);
  assert.equal(view.status, 200, 'new assignee can open the client');
  assert.equal(view.data.client.assignedTo.id, ids.sara, 'client moved with the policy');
  assert.equal(view.data.client.canEdit, true);
  assert.equal(view.data.policies[0].assignedTo.id, ids.sara);
  assert.equal(view.data.policies[0].canEdit, true);
  assert.equal((await ali.get(`/api/clients/${ids.parisa}`)).status, 403, 'previous assignee can no longer open the client');

  const openAfterHandover = await FollowUp.find({ client: ids.parisa, status: 'open' });
  assert.ok(openAfterHandover.length >= 2, 'client and policy follow-ups exist');
  assert.ok(openAfterHandover.every((f) => String(f.assignedTo) === ids.sara), 'all open follow-ups moved to Sara');

  assert.equal((await sara.put(`/api/policies/${ids.parisaPolicy}`, { premium: 9500000 })).status, 200, 'assignee edits the policy');
  const cancel = await sara.put(`/api/policies/${ids.parisaPolicy}`, { status: 'cancelled' });
  assert.equal(cancel.status, 403, 'staff cannot cancel policies');
  assert.equal((await sara.put(`/api/policies/${ids.parisaPolicy}`, { assignedTo: ids.ali })).status, 403, 'staff cannot reassign');

  // Adding a second policy as a manager with a different assignee moves the client and existing policy together.
  const second = await boss.post(`/api/clients/${ids.parisa}/policies`, {
    policyType: 'yearly', product: 'car_body', policyNumber: '1405/200004', startDate: T, endDate: Jalali.addYears(T, 1), premium: 2000000, assignedTo: ids.ali,
  });
  assert.equal(second.status, 201, JSON.stringify(second.data));
  const afterAdd = await boss.get(`/api/clients/${ids.parisa}`);
  assert.equal(afterAdd.data.client.assignedTo.id, ids.ali);
  assert.ok(afterAdd.data.policies.every((p) => p.assignedTo.id === ids.ali), 'all policies match the client assignee');

  // Reassigning back via either policy updates the client and sibling policies too.
  assert.equal((await boss.put(`/api/policies/${ids.parisaPolicy}`, { assignedTo: ids.sara })).status, 200);
  const afterPolicyEdit = await boss.get(`/api/clients/${ids.parisa}`);
  assert.equal(afterPolicyEdit.data.client.assignedTo.id, ids.sara);
  assert.ok(afterPolicyEdit.data.policies.every((p) => p.assignedTo.id === ids.sara), 'sibling policy also moved to Sara');

  // A follow-up explicitly reassigned to another staff member cannot be closed by Sara.
  const policyCall = await FollowUp.findOne({ policy: ids.parisaPolicy, status: 'open' });
  assert.equal(String(policyCall.assignedTo), ids.sara);
  assert.equal((await boss.post(`/api/followups/${policyCall._id}/reassign`, { assignedTo: ids.ali })).status, 200);
  const r = await sara.post(`/api/clients/${ids.parisa}/calls`, { followUpId: String(policyCall._id), outcome: 'answered_will_pay' });
  assert.equal(r.status, 403);
  assert.equal(r.data.code, 'followUpNotYours');

  for (const path of ['/api/overview', '/api/usability/sessions', '/api/feedback/export.csv', '/api/users']) {
    assert.equal((await sara.get(path)).status, 403, path);
  }
  assert.equal((await sara.post('/api/admin/reset-test-data', { locale: 'fa' })).status, 403);
  assert.equal((await ali.get(`/api/clients/${ids.leila}`)).status, 403, 'other staff cannot open Sara\'s client');

  const status = await boss.put(`/api/policies/${ids.parisaPolicy}`, { status: 'active' });
  assert.equal(status.status, 200);
});

test('timed call-back: validated, announced by /alerts, and sorted first once due', async () => {
  const today = await sara.get('/api/today');
  const item = today.data.items.find((i) => i.client.id === ids.leila) || today.data.items[0];
  assert.ok(item, JSON.stringify(today.data.items.map((i) => i.client.lastName)));
  ids.leilaClientForCall = item.client.id;

  const badTime = await sara.post(`/api/clients/${item.client.id}/calls`, { followUpId: item.id, outcome: 'call_back_later', nextDate: T, nextTime: '25:00' });
  assert.equal(badTime.status, 422);
  const farAhead = await sara.post(`/api/clients/${item.client.id}/calls`, { followUpId: item.id, outcome: 'call_back_later', nextDate: day(400) });
  assert.equal(farAhead.status, 422);
  assert.equal(farAhead.data.code, 'nextTooFar');

  const logged = await sara.post(`/api/clients/${item.client.id}/calls`, { followUpId: item.id, outcome: 'call_back_later', nextDate: T, nextTime: '10:30' });
  assert.equal(logged.status, 201, JSON.stringify(logged.data));
  ids.timed = logged.data.nextFollowUp.id;

  let alerts = await sara.get('/api/alerts');
  assert.equal(alerts.status, 200);
  assert.equal(alerts.data.now, '09:00');
  assert.equal(alerts.data.counts.timedLater, 1);
  const timed = alerts.data.items.find((i) => i.id === ids.timed);
  assert.equal(timed.dueTime, '10:30');
  assert.equal(alerts.data.team, undefined, 'staff do not get the team backlog');

  atTime('10:31');
  alerts = await sara.get('/api/alerts');
  assert.equal(alerts.data.counts.timedLater, 0, 'the call-back is due now');
  const list = await sara.get('/api/today');
  assert.equal(list.data.items[0].id, ids.timed, 'a call-back whose time has come sorts to the top');
  atTime('09:00');

  const team = await boss.get('/api/alerts');
  assert.ok(team.data.team, 'managers get the team backlog');
});

test('manager overview: overdue work and staff status; reassigning is audited', async () => {
  onDay(day(3));
  atTime('12:00');
  const ov = await boss.get('/api/overview');
  assert.equal(ov.status, 200, JSON.stringify(ov.data));
  const saraRow = ov.data.staff.find((r) => r.id === ids.sara || r.name === 'Sara Mousavi');
  assert.ok(saraRow, 'Sara is in the workload table');
  assert.ok(saraRow.overdue >= 1, 'the call-back from 3 days ago is overdue');
  assert.ok(saraRow.oldestOverdueDays >= 3);
  assert.ok(['behind', 'notStarted', 'onTrack', 'clear'].includes(saraRow.status));
  assert.equal(saraRow.status, 'notStarted', 'no calls logged by 11:00');
  assert.ok(ov.data.totals.overdue >= 1);
  const overdue = ov.data.overdue.find((o) => o.id === ids.timed);
  assert.ok(overdue, 'the overdue follow-up is listed');

  const filtered = await boss.get(`/api/overview?staff=${ids.ali}`);
  assert.ok(filtered.data.overdue.every((o) => o.assignedTo && (o.assignedTo.id === ids.ali || o.assignedTo === ids.ali)));

  assert.equal((await sara.post(`/api/followups/${ids.timed}/reassign`, { assignedTo: ids.ali })).status, 403);
  const moved = await boss.post(`/api/followups/${ids.timed}/reassign`, { assignedTo: ids.ali });
  assert.equal(moved.status, 200, JSON.stringify(moved.data));
  assert.equal(moved.data.followUp.assignedTo.name, 'Ali Tehrani');

  const stale = await sara.post(`/api/clients/${ids.leilaClientForCall}/calls`, { followUpId: ids.timed, outcome: 'no_answer' });
  assert.equal(stale.status, 403, 'Sara can no longer close it');
  assert.equal(stale.data.code, 'followUpNotYours');

  const after = await boss.get('/api/overview');
  const log = after.data.audit.find((a) => a.action === 'followup.reassign');
  assert.ok(log, 'reassignment is in the change log');
  assert.equal(log.userName, 'Neda Rahimi');
  assert.equal(log.details.from, 'Sara Mousavi');
  assert.equal(log.details.to, 'Ali Tehrani');
  assert.ok(after.data.audit.some((a) => a.action === 'policy.status' || a.action === 'client.reassign' || a.action === 'followup.reassign'));
  onDay(T);
  atTime('09:00');
});

test('feedback: everyone can report, staff see their own, managers triage and export', async () => {
  const bad = await sara.post('/api/feedback', { type: 'nope', description: 'x' });
  assert.equal(bad.status, 422);
  assert.equal(bad.data.fields.type, 'required');
  assert.equal(bad.data.fields.description, 'describeProblem');

  const r = await sara.post('/api/feedback', {
    type: 'persian', severity: 'high', description: 'Esfand shows 31 days in the date picker', page: '/today', context: { lang: 'fa', screen: '1000x700' },
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const formula = await sara.post('/api/feedback', { type: 'bug', description: '=HYPERLINK("http://example.com","x")' });
  assert.equal(formula.status, 201);

  assert.equal((await ali.get('/api/feedback')).data.feedback.length, 0, 'Ali does not see Sara\'s reports');
  const mine = await sara.get('/api/feedback');
  assert.equal(mine.data.feedback.length, 2);
  const report = mine.data.feedback.find((f) => f.type === 'persian');
  assert.equal(report.context.lang, 'fa');
  assert.equal(report.context.appVersion, config.version);

  assert.equal((await sara.put(`/api/feedback/${report.id}`, { status: 'fixed' })).status, 403);
  const triage = await boss.put(`/api/feedback/${report.id}`, { status: 'fixed', response: 'Fixed in 0.10.1, thank you.' });
  assert.equal(triage.status, 200);
  const seen = (await sara.get('/api/feedback')).data.feedback.find((f) => f.id === report.id);
  assert.equal(seen.status, 'fixed');
  assert.equal(seen.response, 'Fixed in 0.10.1, thank you.');
  const open = await boss.get('/api/feedback?status=open');
  assert.ok(open.data.feedback.every((f) => !['fixed', 'wont_fix'].includes(f.status)));

  const csv = await boss.get('/api/feedback/export.csv');
  assert.equal(csv.status, 200);
  assert.ok(csv.headers.get('content-type').startsWith('text/csv'));
  assert.equal(csv.data.charCodeAt(0), 0xfeff, 'BOM so Excel reads Persian text');
  assert.ok(csv.data.includes('Esfand shows 31 days'));
  assert.ok(!/(^|,)"?=HYPERLINK/m.test(csv.data), 'formulas are neutralised in the export');
});

test('usability session: tasks, SUS score, linked problems and summary', async () => {
  const created = await boss.post('/api/usability/sessions', { participant: 'P1', participantRole: 'staff', lang: 'fa', experienceYears: '۴', device: 'Branch PC' });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const s = created.data.session;
  assert.equal(s.experienceYears, 4);
  assert.equal(s.tasks.length, Usability.tasksFor('staff').length);

  const t1 = await boss.put(`/api/usability/sessions/${s.id}/tasks/find_first_call`, { result: 'success', seconds: '۴۲', errorCount: 1, notes: 'Found it at once' });
  assert.equal(t1.status, 200, JSON.stringify(t1.data));
  const t2 = await boss.put(`/api/usability/sessions/${s.id}/tasks/no_answer`, { result: 'with_help', seconds: 95 });
  assert.equal(t2.status, 200);
  const unknown = await boss.put(`/api/usability/sessions/${s.id}/tasks/fly_to_moon`, { result: 'success' });
  assert.equal(unknown.status, 404);
  assert.equal(unknown.data.code, 'unknownTask');

  const linked = await boss.post('/api/feedback', { type: 'workflow', description: 'Looked for the call button on the right', sessionId: s.id, taskKey: 'find_first_call' });
  assert.equal(linked.status, 201);

  const partial = await boss.post(`/api/usability/sessions/${s.id}/sus`, { answers: [4, 2, 4] });
  assert.equal(partial.status, 422);
  assert.equal(partial.data.code, 'susIncomplete');
  const sus = await boss.post(`/api/usability/sessions/${s.id}/sus`, { answers: [4, 2, 4, 1, 5, 2, 4, 2, 4, 1] });
  assert.equal(sus.status, 200, JSON.stringify(sus.data));
  assert.equal(sus.data.sus.score, 82.5);
  assert.equal(sus.data.sus.grade, 'A');

  const full = await boss.get(`/api/usability/sessions/${s.id}`);
  assert.equal(full.data.feedback.length, 1);
  assert.equal(full.data.feedback[0].taskKey, 'find_first_call');
  assert.equal(full.data.session.tasks.find((x) => x.key === 'find_first_call').seconds, 42);

  const sum = await boss.get('/api/usability/summary');
  assert.equal(sum.data.sessions, 1);
  assert.equal(sum.data.sus.average, 82.5);
  assert.equal(sum.data.sus.band, 'excellent');
  const first = sum.data.tasks.find((x) => x.key === 'find_first_call');
  assert.deepEqual([first.attempts, first.success, first.avgSeconds], [1, 1, 42]);
  assert.equal(sum.data.tasks.find((x) => x.key === 'no_answer').withHelp, 1);

  const csv = await boss.get('/api/usability/export.csv');
  assert.equal(csv.status, 200);
  assert.ok(csv.data.includes('P1'));

  const asManager = await boss.put(`/api/usability/sessions/${s.id}`, { participantRole: 'manager', status: 'completed' });
  assert.equal(asManager.status, 200);
  assert.deepEqual(asManager.data.session.tasks.map((x) => x.key), Usability.tasksFor('manager').map((x) => x.key));
  assert.equal(asManager.data.session.status, 'completed');
});

test('SUS scoring follows the standard formula', () => {
  assert.equal(Usability.susScore([5, 1, 5, 1, 5, 1, 5, 1, 5, 1]), 100);
  assert.equal(Usability.susScore([1, 5, 1, 5, 1, 5, 1, 5, 1, 5]), 0);
  assert.equal(Usability.susScore([3, 3, 3, 3, 3, 3, 3, 3, 3, 3]), 50);
  assert.equal(Usability.susGrade(68), 'C');
  assert.equal(Usability.susGrade(85), 'A+');
  assert.equal(Usability.susGrade(40), 'F');
  assert.equal(Usability.susBand(68), 'good');
  for (const t of Usability.TASKS) {
    for (const part of ['title', 'scenario', 'success']) {
      assert.ok(t[part].en && t[part].fa, `${t.key}.${part} in both languages`);
    }
  }
});

test('password change signs out other sessions but keeps this one', async () => {
  const otherDevice = agent();
  await otherDevice.login('ali');
  assert.equal((await otherDevice.get('/api/today')).status, 200);
  const wrong = await ali.patch('/api/auth/me', { currentPassword: 'nope', newPassword: 'another-pass-1' });
  assert.equal(wrong.status, 400);
  assert.equal(wrong.data.code, 'wrongCurrentPassword');
  const changed = await ali.patch('/api/auth/me', { currentPassword: 'secret123', newPassword: 'another-pass-1' });
  assert.equal(changed.status, 200);
  // tokens carry whole seconds; wait so the old token is clearly older than the change
  await new Promise((r) => { setTimeout(r, 2100); });
  await ali.patch('/api/auth/me', { currentPassword: 'another-pass-1', newPassword: 'another-pass-2' });
  assert.equal((await ali.get('/api/today')).status, 200, 'this device stays signed in');
  const kicked = await otherDevice.get('/api/today');
  assert.equal(kicked.status, 401, 'the other device must sign in again');
});

test('test-data reset: admins only, keeps feedback and sessions, refused in production', async () => {
  assert.equal((await boss.post('/api/admin/reset-test-data', { locale: 'fa' })).status, 403);
  const feedbackBefore = await Feedback.countDocuments();

  config.appEnv = 'production';
  try {
    const refused = await root.post('/api/admin/reset-test-data', { locale: 'fa' });
    assert.equal(refused.status, 403);
    assert.equal(refused.data.code, 'resetNotAllowed');
  } finally {
    config.appEnv = 'development';
  }

  const ok = await root.post('/api/admin/reset-test-data', { locale: 'fa' });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal(ok.data.locale, 'fa');
  assert.equal(await Client.countDocuments({ lastName: 'شریفی', mobile: '09121234567' }), 0, 'clients from the tests were replaced');
  assert.ok(await Client.countDocuments({ lastName: 'احمدی' }) >= 1, 'Persian mock clients loaded');
  assert.equal(await Feedback.countDocuments(), feedbackBefore, 'feedback kept');
  assert.equal((await boss.get('/api/usability/sessions')).data.sessions.length, 1, 'usability sessions kept');
  assert.equal((await sara.login('sara')).status, 200, 'existing accounts kept');
  const log = (await boss.get('/api/overview')).data.audit.find((a) => a.action === 'testdata.reset');
  assert.equal(log.details.locale, 'fa');
});

test('Jalali conversion matches ICU\'s Persian calendar for every day 1950–2080', () => {
  const fmt = new Intl.DateTimeFormat('en-u-ca-persian-nu-latn', { timeZone: 'UTC', year: 'numeric', month: 'numeric', day: 'numeric' });
  const end = Date.UTC(2080, 11, 31);
  let n = 0;
  for (let t = Date.UTC(1950, 0, 1); t <= end; t += 86400000) {
    const iso = new Date(t).toISOString().slice(0, 10);
    const p = Object.fromEntries(fmt.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    const j = Jalali.fromISO(iso);
    assert.deepEqual([j.jy, j.jm, j.jd], [Number(p.year), Number(p.month), Number(p.day)], iso);
    assert.equal(Jalali.toISO(j.jy, j.jm, j.jd), iso);
    n += 1;
  }
  assert.ok(n > 47000);
});
