/*
 * Usability test sessions (Week 10). A facilitator (manager) records each participant's task results
 * and their SUS questionnaire; the summary and CSV feed the test report.
 * Participants are recorded by code (P1, P2…), not by name.
 */
const express = require('express');
const { UsabilitySession, Feedback, TASK_RESULTS } = require('../models');
const {
  asyncRoute, HttpError, clean, today, isIsoDate,
} = require('../util');
const { requirePermission } = require('../auth');
const { isId } = require('../access');
const { sendCsv } = require('../services/csv');
const Usability = require('../../shared/usability');

const router = express.Router();
router.use(requirePermission('usability.run'));

const text = (v, max) => String(clean(v || '') || '').slice(0, max);
const intOrUndef = (v, max) => {
  if (v === undefined || v === null || v === '') return undefined;
  const n = Math.round(Number(clean(String(v))));
  return Number.isFinite(n) && n >= 0 && n <= max ? n : NaN;
};

function toJson(s, feedbackCount) {
  const sus = s.sus && s.sus.score !== undefined && s.sus.score !== null ? {
    answers: s.sus.answers, score: s.sus.score, grade: Usability.susGrade(s.sus.score), band: Usability.susBand(s.sus.score), submittedAt: s.sus.submittedAt,
  } : null;
  return {
    id: s._id,
    participant: s.participant,
    participantRole: s.participantRole,
    experienceYears: s.experienceYears,
    lang: s.lang,
    device: s.device,
    date: s.date,
    status: s.status,
    facilitator: s.facilitator && s.facilitator.name ? { id: s.facilitator._id, name: s.facilitator.name } : undefined,
    tasks: s.tasks,
    sus,
    notes: s.notes,
    feedbackCount,
    createdAt: s.createdAt,
  };
}

async function load(id) {
  if (!isId(id)) throw new HttpError(404, 'Session not found');
  const s = await UsabilitySession.findById(id).populate('facilitator', 'name');
  if (!s) throw new HttpError(404, 'Session not found');
  return s;
}

function readSession(body, s) {
  const errors = {};
  if (body.participant !== undefined) {
    s.participant = text(body.participant, 40);
    if (!s.participant) errors.participant = 'required';
  }
  if (body.participantRole !== undefined) {
    if (!['staff', 'manager'].includes(body.participantRole)) errors.participantRole = 'required';
    else if (s.participantRole !== body.participantRole) {
      s.participantRole = body.participantRole;
      s.tasks = Usability.tasksFor(s.participantRole).map((t) => ({ key: t.key }));
    }
  }
  if (body.experienceYears !== undefined) {
    const n = intOrUndef(body.experienceYears, 60);
    if (Number.isNaN(n)) errors.experienceYears = 'invalidNumber'; else s.experienceYears = n;
  }
  if (body.lang !== undefined) s.lang = body.lang === 'en' ? 'en' : 'fa';
  if (body.device !== undefined) s.device = text(body.device, 80);
  if (body.date !== undefined) {
    if (!isIsoDate(body.date)) errors.date = 'invalidDate'; else s.date = body.date;
  }
  if (body.status !== undefined) {
    if (!['planned', 'in_progress', 'completed'].includes(body.status)) errors.status = 'required'; else s.status = body.status;
  }
  if (body.notes !== undefined) s.notes = text(body.notes, 4000);
  if (Object.keys(errors).length) throw new HttpError(422, 'Please check the highlighted fields', errors);
}

/* GET /api/usability/tasks – the task cards and the SUS wording. */
router.get('/tasks', (req, res) => {
  res.json({ tasks: Usability.TASKS, sus: Usability.SUS, scale: Usability.SCALE });
});

router.get('/sessions', asyncRoute(async (req, res) => {
  const [rows, fb] = await Promise.all([
    UsabilitySession.find().sort({ date: -1, createdAt: -1 }).populate('facilitator', 'name').lean(),
    Feedback.aggregate([{ $match: { session: { $ne: null } } }, { $group: { _id: '$session', n: { $sum: 1 } } }]),
  ]);
  const fbCount = Object.fromEntries(fb.map((f) => [String(f._id), f.n]));
  res.json({ sessions: rows.map((s) => toJson(s, fbCount[String(s._id)] || 0)) });
}));

router.post('/sessions', asyncRoute(async (req, res) => {
  const s = new UsabilitySession({ date: today(), facilitator: req.user._id, participantRole: 'staff' });
  s.tasks = Usability.tasksFor('staff').map((t) => ({ key: t.key }));
  readSession({ participant: '', ...req.body }, s);
  await s.save();
  res.status(201).json({ session: toJson(s, 0) });
}));

router.get('/sessions/:id', asyncRoute(async (req, res) => {
  const s = await load(req.params.id);
  const fb = await Feedback.find({ session: s._id }).sort({ createdAt: 1 }).lean();
  res.json({
    session: toJson(s, fb.length),
    feedback: fb.map((f) => ({ id: f._id, type: f.type, severity: f.severity, description: f.description, taskKey: f.taskKey, status: f.status })),
  });
}));

router.put('/sessions/:id', asyncRoute(async (req, res) => {
  const s = await load(req.params.id);
  readSession(req.body || {}, s);
  await s.save();
  res.json({ session: toJson(s) });
}));

/* PUT /api/usability/sessions/:id/tasks/:key { result, seconds, errorCount, notes } */
router.put('/sessions/:id/tasks/:key', asyncRoute(async (req, res) => {
  const s = await load(req.params.id);
  if (!Usability.taskByKey(req.params.key)) throw new HttpError(404, 'Unknown task');
  let row = s.tasks.find((t) => t.key === req.params.key);
  if (!row) {
    s.tasks.push({ key: req.params.key });
    row = s.tasks[s.tasks.length - 1];
  }
  const b = req.body || {};
  const errors = {};
  if (b.result !== undefined) {
    if (b.result && !TASK_RESULTS.includes(b.result)) errors.result = 'required'; else row.result = b.result || undefined;
  }
  if (b.seconds !== undefined) {
    const n = intOrUndef(b.seconds, 7200);
    if (Number.isNaN(n)) errors.seconds = 'invalidNumber'; else row.seconds = n;
  }
  if (b.errorCount !== undefined) {
    const n = intOrUndef(b.errorCount, 99);
    if (Number.isNaN(n)) errors.errorCount = 'invalidNumber'; else row.errorCount = n || 0;
  }
  if (b.notes !== undefined) row.notes = text(b.notes, 2000);
  if (Object.keys(errors).length) throw new HttpError(422, 'Please check the highlighted fields', errors);
  if (s.status === 'planned') s.status = 'in_progress';
  await s.save();
  res.json({ task: row });
}));

/* POST /api/usability/sessions/:id/sus { answers: [10 × 1–5] } */
router.post('/sessions/:id/sus', asyncRoute(async (req, res) => {
  const s = await load(req.params.id);
  const answers = Array.isArray(req.body.answers) ? req.body.answers.map((a) => Number(a)) : [];
  const score = Usability.susScore(answers);
  if (score === null) throw new HttpError(422, 'Answer all 10 questions with 1 to 5', { answers: 'susIncomplete' });
  s.sus = { answers, score, submittedAt: new Date() };
  await s.save();
  res.json({ sus: { score, grade: Usability.susGrade(score), band: Usability.susBand(score) } });
}));

/* GET /api/usability/summary – average SUS and per-task success, time and errors over all sessions. */
router.get('/summary', asyncRoute(async (req, res) => {
  const sessions = await UsabilitySession.find().lean();
  const scores = sessions.map((s) => s.sus && s.sus.score).filter((x) => typeof x === 'number');
  const avg = (arr) => (arr.length ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10 : null);
  const tasks = Usability.TASKS.map((t) => {
    const rows = sessions.flatMap((s) => s.tasks.filter((r) => r.key === t.key && r.result && r.result !== 'skipped'));
    return {
      key: t.key,
      attempts: rows.length,
      success: rows.filter((r) => r.result === 'success').length,
      withHelp: rows.filter((r) => r.result === 'with_help').length,
      failed: rows.filter((r) => r.result === 'failed').length,
      avgSeconds: avg(rows.map((r) => r.seconds).filter((x) => typeof x === 'number')),
      avgErrors: avg(rows.map((r) => r.errorCount || 0)),
      targetSeconds: t.targetSeconds,
    };
  });
  const susAvg = avg(scores);
  res.json({
    sessions: sessions.length,
    completed: sessions.filter((s) => s.status === 'completed').length,
    sus: { responses: scores.length, average: susAvg, min: scores.length ? Math.min(...scores) : null, max: scores.length ? Math.max(...scores) : null, grade: Usability.susGrade(susAvg), band: Usability.susBand(susAvg) },
    tasks,
  });
}));

/* GET /api/usability/export.csv – one row per participant and task, with the SUS answers. */
router.get('/export.csv', asyncRoute(async (req, res) => {
  const sessions = await UsabilitySession.find().sort({ date: 1 }).populate('facilitator', 'name').lean();
  const rows = [];
  sessions.forEach((s) => {
    const sus = s.sus && s.sus.answers && s.sus.answers.length === 10 ? s.sus.answers : Array(10).fill('');
    const susScoreV = s.sus && typeof s.sus.score === 'number' ? s.sus.score : '';
    (s.tasks.length ? s.tasks : [{}]).forEach((t) => rows.push([
      s.participant, s.participantRole, s.experienceYears, s.lang, s.device, s.date, s.status, s.facilitator && s.facilitator.name,
      t.key, t.result, t.seconds, t.errorCount, t.notes, susScoreV, ...sus,
    ]));
  });
  sendCsv(res, 'yaadavar-usability.csv',
    ['participant', 'role', 'experience_years', 'language', 'device', 'date', 'status', 'facilitator', 'task', 'result', 'seconds', 'errors', 'notes', 'sus_score',
      ...Array.from({ length: 10 }, (_, i) => `sus_q${i + 1}`)],
    rows);
}));

module.exports = router;
