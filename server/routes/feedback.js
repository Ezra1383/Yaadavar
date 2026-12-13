/*
 * Feedback from staff (Week 10): problems, missing requirements, workflow comments and Persian/RTL issues.
 * Anyone signed in can send one and see their own; managers see all, set the status and reply.
 */
const express = require('express');
const {
  Feedback, UsabilitySession, FEEDBACK_TYPES, FEEDBACK_SEVERITIES, FEEDBACK_STATUSES,
} = require('../models');
const { asyncRoute, HttpError, clean } = require('../util');
const { requirePermission } = require('../auth');
const { can } = require('../permissions');
const { isId } = require('../access');
const { audit } = require('../services/audit');
const { sendCsv } = require('../services/csv');
const Usability = require('../../shared/usability');
const config = require('../config');

const router = express.Router();

const text = (v, max) => String(clean(v || '') || '').slice(0, max);

function toJson(f) {
  return {
    id: f._id,
    type: f.type,
    severity: f.severity,
    description: f.description,
    steps: f.steps,
    page: f.page,
    context: f.context,
    status: f.status,
    response: f.response,
    session: f.session && (f.session.participant ? { id: f.session._id, participant: f.session.participant } : { id: f.session }),
    taskKey: f.taskKey,
    createdBy: f.createdBy && f.createdBy.name ? { id: f.createdBy._id, name: f.createdBy.name } : undefined,
    createdAt: f.createdAt,
    updatedAt: f.updatedAt,
  };
}

/* POST /api/feedback – "Report a problem". */
router.post('/', asyncRoute(async (req, res) => {
  const b = req.body || {};
  const errors = {};
  if (!FEEDBACK_TYPES.includes(b.type)) errors.type = 'required';
  const severity = FEEDBACK_SEVERITIES.includes(b.severity) ? b.severity : 'medium';
  const description = text(b.description, 4000);
  if (description.length < 5) errors.description = 'describeProblem';
  if (Object.keys(errors).length) throw new HttpError(422, 'Describe the problem in a few words', errors);
  let session;
  if (b.sessionId && can(req.user, 'usability.run')) {
    if (!isId(b.sessionId) || !await UsabilitySession.exists({ _id: b.sessionId })) throw new HttpError(404, 'Session not found');
    session = b.sessionId;
  }
  const ctx = b.context || {};
  const f = await Feedback.create({
    createdBy: req.user._id,
    type: b.type,
    severity,
    description,
    steps: text(b.steps, 4000),
    page: text(b.page, 200),
    context: {
      lang: ['en', 'fa'].includes(ctx.lang) ? ctx.lang : undefined,
      screen: text(ctx.screen, 30),
      userAgent: text(req.get('user-agent'), 300),
      appVersion: config.version,
    },
    session,
    taskKey: session && Usability.taskByKey(b.taskKey) ? b.taskKey : undefined,
  });
  res.status(201).json({ feedback: { id: f._id } });
}));

function listFilter(req) {
  const q = {};
  if (!can(req.user, 'feedback.manage')) q.createdBy = req.user._id;
  if (FEEDBACK_STATUSES.includes(req.query.status)) q.status = req.query.status;
  else if (req.query.status === 'open') q.status = { $in: ['new', 'planned', 'in_progress'] };
  if (FEEDBACK_TYPES.includes(req.query.type)) q.type = req.query.type;
  if (isId(req.query.session)) q.session = req.query.session;
  return q;
}

/* GET /api/feedback?status=&type=&session= */
router.get('/', asyncRoute(async (req, res) => {
  const q = listFilter(req);
  const [rows, counts] = await Promise.all([
    Feedback.find(q).sort({ createdAt: -1 }).limit(500).populate('createdBy', 'name').populate('session', 'participant').lean(),
    Feedback.aggregate([
      { $match: can(req.user, 'feedback.manage') ? {} : { createdBy: req.user._id } },
      { $group: { _id: { type: '$type', status: '$status' }, n: { $sum: 1 } } },
    ]),
  ]);
  const byType = {};
  const byStatus = {};
  counts.forEach((c) => {
    byType[c._id.type] = (byType[c._id.type] || 0) + c.n;
    byStatus[c._id.status] = (byStatus[c._id.status] || 0) + c.n;
  });
  res.json({ feedback: rows.map(toJson), counts: { byType, byStatus } });
}));

/* GET /api/feedback/export.csv – the issue log for the test report. */
router.get('/export.csv', requirePermission('feedback.manage'), asyncRoute(async (req, res) => {
  const rows = await Feedback.find(listFilter(req)).sort({ createdAt: 1 }).populate('createdBy', 'name').populate('session', 'participant').lean();
  sendCsv(res, 'yaadavar-feedback.csv',
    ['date', 'type', 'severity', 'status', 'description', 'steps', 'page', 'reported_by', 'usability_session', 'task', 'language', 'screen', 'response'],
    rows.map((f) => [
      f.createdAt, f.type, f.severity, f.status, f.description, f.steps, f.page, f.createdBy && f.createdBy.name,
      f.session && f.session.participant, f.taskKey, f.context && f.context.lang, f.context && f.context.screen, f.response,
    ]));
}));

/* PUT /api/feedback/:id { status?, severity?, response? } – managers triage. */
router.put('/:id', requirePermission('feedback.manage'), asyncRoute(async (req, res) => {
  if (!isId(req.params.id)) throw new HttpError(404, 'Feedback not found');
  const f = await Feedback.findById(req.params.id);
  if (!f) throw new HttpError(404, 'Feedback not found');
  const old = f.status;
  if (req.body.status !== undefined) {
    if (!FEEDBACK_STATUSES.includes(req.body.status)) throw new HttpError(422, 'Please check the highlighted fields', { status: 'required' });
    f.status = req.body.status;
  }
  if (req.body.severity !== undefined) {
    if (!FEEDBACK_SEVERITIES.includes(req.body.severity)) throw new HttpError(422, 'Please check the highlighted fields', { severity: 'required' });
    f.severity = req.body.severity;
  }
  if (req.body.response !== undefined) f.response = text(req.body.response, 4000);
  f.updatedBy = req.user._id;
  await f.save();
  if (old !== f.status) await audit(req, 'feedback.status', { type: 'feedback', id: f._id, summary: `${f.description.slice(0, 60)}: ${old} → ${f.status}`,
    details: { name: f.description.slice(0, 60), from: old, to: f.status, kind: 'feedbackStatus' },
  });
  res.json({ feedback: { id: f._id, status: f.status } });
}));

module.exports = router;
