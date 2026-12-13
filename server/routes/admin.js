const express = require('express');
const bcrypt = require('bcryptjs');
const { User, ReminderRule, PRODUCTS, OUTCOMES, ROLES, FREQUENCIES } = require('../models');
const { asyncRoute, HttpError, clean, today } = require('../util');
const { requirePermission } = require('../auth');
const { isId } = require('../access');
const { audit } = require('../services/audit');
const reminders = require('../services/reminders');
const { OUTCOME_DEFAULTS } = require('../services/calls');

const router = express.Router();

/* GET /api/meta – lookups the screens need: products, outcomes, rules, staff list, today. */
router.get('/meta', asyncRoute(async (req, res) => {
  const [rules, staff] = await Promise.all([
    ReminderRule.find().sort({ order: 1 }).lean(),
    User.find({ active: true }).select('name title role').sort({ name: 1 }).collation({ locale: 'fa', strength: 1 }).lean(),
  ]);
  res.json({
    today: today(),
    products: PRODUCTS,
    frequencies: Object.keys(FREQUENCIES),
    outcomes: OUTCOMES.map((o) => ({ key: o, defaultNextDays: OUTCOME_DEFAULTS[o] })),
    rules: rules.map((r) => ({ ...r, id: r._id })),
    staff: staff.map((u) => ({ id: u._id, name: u.name, title: u.title, role: u.role })),
  });
}));

/* POST /api/reminders/preview – reminders a new client/policy would get (New client side panel). */
router.post('/reminders/preview', asyncRoute(async (req, res) => {
  const rules = await reminders.activeRules();
  const { client = {}, policy = null } = req.body || {};
  const safePolicy = policy && {
    policyType: policy.policyType,
    startDate: policy.startDate,
    endDate: policy.endDate,
    installmentFrequency: policy.installmentFrequency,
    installmentAmount: Number(policy.installmentAmount) || 0,
    yearlyIncrease: Number(policy.yearlyIncrease) || 0,
  };
  const valid = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
  if (safePolicy && (!valid(safePolicy.startDate) || !valid(safePolicy.endDate) || safePolicy.endDate <= safePolicy.startDate)) {
    return res.json(reminders.preview({ client: { birthDate: valid(client.birthDate) ? client.birthDate : undefined } }, rules));
  }
  return res.json(reminders.preview({ client: { birthDate: valid(client.birthDate) ? client.birthDate : undefined }, policy: safePolicy }, rules));
}));

/* Reminder rules – managers change timings; all follow-ups are regenerated. */
router.get('/rules', asyncRoute(async (req, res) => {
  const rules = await ReminderRule.find().sort({ order: 1 }).lean();
  res.json({ rules: rules.map((r) => ({ ...r, id: r._id })) });
}));

router.put('/rules/:key', requirePermission('rules.edit'), asyncRoute(async (req, res) => {
  const rule = await ReminderRule.findOne({ key: req.params.key });
  if (!rule) throw new HttpError(404, 'Rule not found');
  const { offsetDays, repeatEveryDays, active } = req.body;
  if (offsetDays !== undefined) {
    const n = Number(offsetDays);
    if (!Number.isInteger(n) || n < -365 || n > 365) throw new HttpError(422, 'Days must be between -365 and 365', { offsetDays: 'invalidNumber' });
    if (rule.category === 'overdue' && n <= 0) throw new HttpError(422, 'A missed-installment reminder comes after the due date', { offsetDays: 'invalidNumber' });
    rule.offsetDays = n;
  }
  if (repeatEveryDays !== undefined) {
    const n = Number(repeatEveryDays);
    if (!Number.isInteger(n) || n < 0 || n > 90) throw new HttpError(422, 'Repeat must be 0 to 90 days', { repeatEveryDays: 'invalidNumber' });
    rule.repeatEveryDays = n;
  }
  if (active !== undefined) rule.active = Boolean(active);
  const changes = rule.modifiedPaths().map((k) => `${k}: ${rule[k]}`).join(', ');
  await rule.save();
  if (changes) await audit(req, 'rule.update', { type: 'rule', id: rule._id, summary: `${rule.label?.en || rule.key}: ${changes}` });
  await reminders.syncAll();
  res.json({ rule });
}));

/* Staff accounts – admin only. */
router.get('/users', requirePermission('users.view'), asyncRoute(async (req, res) => {
  const users = await User.find().sort({ name: 1 }).collation({ locale: 'fa', strength: 1 });
  res.json({ users: users.map((u) => u.toPublic()) });
}));

router.post('/users', requirePermission('users.manage'), asyncRoute(async (req, res) => {
  const username = clean(req.body.username || '').toLowerCase();
  const name = clean(req.body.name || '');
  const password = String(req.body.password || '');
  const errors = {};
  if (!/^[a-z0-9._-]{3,30}$/.test(username)) errors.username = 'invalidUsername';
  if (!name) errors.name = 'required';
  if (password.length < 8) errors.password = 'shortPassword';
  if (req.body.role && !ROLES.includes(req.body.role)) errors.role = 'required';
  if (Object.keys(errors).length) throw new HttpError(422, 'Please check the highlighted fields', errors);
  if (await User.exists({ username })) throw new HttpError(409, 'This username is taken', { username: 'duplicate' });
  const user = await User.create({
    username, name, title: clean(req.body.title || ''), role: req.body.role || 'staff',
    passwordHash: await bcrypt.hash(password, 10),
  });
  await audit(req, 'user.create', { type: 'user', id: user._id, summary: `${user.name} (${user.username}, ${user.role})` });
  res.status(201).json({ user: user.toPublic() });
}));

router.put('/users/:id', requirePermission('users.manage'), asyncRoute(async (req, res) => {
  if (!isId(req.params.id)) throw new HttpError(404, 'User not found');
  const user = await User.findById(req.params.id);
  if (!user) throw new HttpError(404, 'User not found');
  if (req.body.name !== undefined) user.name = clean(req.body.name) || user.name;
  if (req.body.title !== undefined) user.title = clean(req.body.title);
  if (req.body.role !== undefined) {
    if (!ROLES.includes(req.body.role)) throw new HttpError(422, 'Unknown role', { role: 'required' });
    if (String(user._id) === String(req.user._id) && req.body.role !== 'admin') throw new HttpError(400, 'You cannot remove your own admin role');
    user.role = req.body.role;
  }
  if (req.body.active !== undefined) {
    if (String(user._id) === String(req.user._id) && !req.body.active) throw new HttpError(400, 'You cannot deactivate yourself');
    user.active = Boolean(req.body.active);
  }
  if (req.body.password) {
    if (String(req.body.password).length < 8) throw new HttpError(422, 'Password must be at least 8 characters', { password: 'shortPassword' });
    user.passwordHash = await bcrypt.hash(String(req.body.password), 10);
    user.passwordChangedAt = new Date(); // signs the user out everywhere
  }
  const changed = user.modifiedPaths().filter((k) => !['passwordHash', 'passwordChangedAt'].includes(k));
  if (req.body.password) changed.push('password');
  await user.save();
  if (changed.length) {
    await audit(req, 'user.update', {
      type: 'user', id: user._id,
      summary: `${user.name}: ${changed.map((k) => (k === 'role' ? `role → ${user.role}` : k === 'active' ? (user.active ? 'activated' : 'deactivated') : k)).join(', ')}`,
    });
  }
  res.json({ user: user.toPublic() });
}));

module.exports = router;
