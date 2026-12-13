const mongoose = require('mongoose');
const { ISO_DATE } = require('./util');

const { Schema } = mongoose;
const ref = (model) => ({ type: Schema.Types.ObjectId, ref: model });
const isoDate = (required = false) => ({ type: String, match: ISO_DATE, required });

/* ---------- Staff users ---------- */
const ROLES = ['admin', 'manager', 'staff'];

const userSchema = new Schema({
  username: { type: String, required: true, unique: true, lowercase: true, trim: true },
  name: { type: String, required: true, trim: true },
  title: { type: String, trim: true, default: '' },
  role: { type: String, enum: ROLES, default: 'staff' },
  passwordHash: { type: String, required: true },
  active: { type: Boolean, default: true },
  lang: { type: String, enum: ['en', 'fa'], default: 'fa' },
  // Desktop pop-up and sound alerts for follow-ups that come due.
  alertPrefs: {
    sound: { type: Boolean, default: true },
    desktop: { type: Boolean, default: true },
  },
  passwordChangedAt: Date, // tokens issued before this are refused
}, { timestamps: true });

userSchema.methods.toPublic = function toPublic() {
  return {
    id: this._id, username: this.username, name: this.name, title: this.title, role: this.role, active: this.active, lang: this.lang,
    alertPrefs: { sound: this.alertPrefs?.sound !== false, desktop: this.alertPrefs?.desktop !== false },
  };
};

/* ---------- Clients ---------- */
const clientSchema = new Schema({
  firstName: { type: String, required: true, trim: true },
  lastName: { type: String, required: true, trim: true },
  mobile: { type: String, required: true, trim: true, match: /^09\d{9}$/ },
  nationalId: { type: String, trim: true, match: /^(\d{10})?$/, default: '' },
  birthDate: isoDate(),
  city: { type: String, trim: true, default: '' },
  notes: { type: String, default: '' },
  assignedTo: { ...ref('User'), required: true },
  doNotCall: { type: Boolean, default: false },
  wrongNumber: { type: Boolean, default: false },
  createdBy: ref('User'),
}, { timestamps: true });

clientSchema.index({ assignedTo: 1, lastName: 1 });
clientSchema.index({ mobile: 1 });
clientSchema.index({ nationalId: 1 });
clientSchema.virtual('fullName').get(function fullName() { return `${this.firstName} ${this.lastName}`; });

/* ---------- Policies ---------- */
const POLICY_TYPES = ['life_ati', 'yearly'];
// Products offered by the agency, grouped by policy type.
const PRODUCTS = {
  life_ati: ['life_ati'],
  yearly: ['car_third_party', 'car_body', 'fire', 'health', 'travel', 'liability', 'other'],
};
const FREQUENCIES = { monthly: 1, quarterly: 3, semiannual: 6, annual: 12 };

const installmentSchema = new Schema({
  no: { type: Number, required: true },
  dueDate: isoDate(true),
  amount: { type: Number, min: 0 },
  paid: { type: Boolean, default: false },
  paidAt: isoDate(),
}, { _id: false });

const termSchema = new Schema({ startDate: String, endDate: String, premium: Number, renewedAt: String }, { _id: false });

const policySchema = new Schema({
  client: { ...ref('Client'), required: true, index: true },
  assignedTo: { ...ref('User'), required: true },
  policyType: { type: String, enum: POLICY_TYPES, required: true },
  product: { type: String, required: true },
  policyNumber: { type: String, required: true, trim: true, unique: true },
  description: { type: String, trim: true, default: '' }, // e.g. vehicle "Peugeot 207", property address
  startDate: isoDate(true),
  endDate: isoDate(true), // yearly: expiry date; life & ati: savings period end
  status: { type: String, enum: ['active', 'expired', 'cancelled'], default: 'active' },
  // one-year policies
  premium: { type: Number, min: 0 },
  paymentMethod: { type: String, enum: ['cash', 'installments', 'cheque'], default: 'cash' },
  noClaimsDiscount: { type: Number, min: 0, max: 100 },
  terms: [termSchema], // previous yearly terms (renewal history)
  // life & ati
  installmentAmount: { type: Number, min: 0 },
  installmentFrequency: { type: String, enum: Object.keys(FREQUENCIES), default: 'monthly' },
  yearlyIncrease: { type: Number, min: 0, max: 100, default: 0 },
  installments: [installmentSchema],
  createdBy: ref('User'),
}, { timestamps: true });

policySchema.index({ assignedTo: 1, policyType: 1 });

/* ---------- Reminder rules (editable by managers) ---------- */
const ANCHORS = ['installment_due', 'expiry', 'policy_anniversary', 'savings_end', 'birthday'];
const CATEGORIES = ['due', 'overdue', 'renewal', 'milestone', 'callback'];

const ruleSchema = new Schema({
  key: { type: String, required: true, unique: true },
  appliesTo: { type: String, enum: ['life_ati', 'yearly', 'client'], required: true },
  anchor: { type: String, enum: ANCHORS, required: true },
  offsetDays: { type: Number, required: true, min: -365, max: 365 }, // negative = before the event
  repeatEveryDays: { type: Number, default: 0, min: 0, max: 90 }, // >0: repeat until resolved (missed installments)
  category: { type: String, enum: CATEGORIES, required: true },
  label: { en: String, fa: String },
  active: { type: Boolean, default: true },
  order: { type: Number, default: 0 },
}, { timestamps: true });

/* ---------- Follow-ups (the Today list is made of these) ---------- */
const followUpSchema = new Schema({
  client: { ...ref('Client'), required: true },
  policy: ref('Policy'),
  assignedTo: { ...ref('User'), required: true },
  dueDate: isoDate(true), // the day it shows on the Today list
  dueTime: { type: String, match: /^([01]\d|2[0-3]):[0-5]\d$/ }, // optional "HH:MM" for a call-back at a set time (alert fires then)
  eventDate: isoDate(), // the underlying event: installment due date, expiry, birthday...
  category: { type: String, enum: CATEGORIES, required: true },
  ruleKey: String, // rule that produced it ('call' when created from a call outcome)
  installmentNo: Number,
  seq: { type: Number, default: 0 }, // 0 on schedule, -1 catch-up created late, k>0 k-th weekly repeat
  source:{ type: String, enum: ['rule', 'call', 'manual'], required: true },
  dedupeKey: { type: String, unique: true, sparse: true },
  note: { type: String, default: '' },
  status: { type: String, enum: ['open', 'done', 'cancelled'], default: 'open' },
  completedAt: Date,
  completedOn: isoDate(), // agency-calendar day it was handled
  completedBy: ref('User'),
  call: ref('Call'),
  cancelReason: String,
}, { timestamps: true });

followUpSchema.index({ status: 1, assignedTo: 1, dueDate: 1 });
followUpSchema.index({ client: 1, status: 1, dueDate: 1 });
followUpSchema.index({ policy: 1, status: 1 });

/* ---------- Call log ---------- */
const OUTCOMES = ['answered_will_pay', 'already_paid', 'no_answer', 'call_back_later', 'wrong_number', 'wants_to_stop'];

const callSchema = new Schema({
  client: { ...ref('Client'), required: true, index: true },
  policy: ref('Policy'),
  followUp: ref('FollowUp'),
  staff: { ...ref('User'), required: true },
  outcome: { type: String, enum: OUTCOMES, required: true },
  context: { type: String, enum: CATEGORIES }, // category of the follow-up the call answered
  note: { type: String, default: '' },
  callDate: isoDate(true),
  nextDate: isoDate(),
  nextFollowUp: ref('FollowUp'),
}, { timestamps: true });

callSchema.index({ client: 1, createdAt: -1 });

/* ---------- Audit log: who changed assignments, rules, accounts, statuses ---------- */
const auditSchema = new Schema({
  user: ref('User'),
  userName: String,
  action: { type: String, required: true }, // e.g. client.reassign, rule.update
  targetType: String,
  targetId: Schema.Types.ObjectId,
  summary: String, // short readable line, e.g. "Maryam Ahmadi → Ali Tehrani"
  details: Schema.Types.Mixed,
}, { timestamps: { createdAt: true, updatedAt: false } });
auditSchema.index({ createdAt: -1 });

/* ---------- Feedback: problems, missing requirements and workflow comments (Week 10 testing) ---------- */
const FEEDBACK_TYPES = ['bug', 'missing', 'workflow', 'suggestion', 'persian'];
const FEEDBACK_SEVERITIES = ['low', 'medium', 'high', 'critical'];
const FEEDBACK_STATUSES = ['new', 'planned', 'in_progress', 'fixed', 'wont_fix'];

const feedbackSchema = new Schema({
  createdBy: { ...ref('User'), required: true },
  type: { type: String, enum: FEEDBACK_TYPES, required: true },
  severity: { type: String, enum: FEEDBACK_SEVERITIES, default: 'medium' },
  description: { type: String, required: true, maxlength: 4000 },
  steps: { type: String, default: '', maxlength: 4000 }, // what they were doing
  page: { type: String, default: '' }, // screen the report was sent from, e.g. /clients/new
  context: { lang: String, screen: String, userAgent: String, appVersion: String },
  session: ref('UsabilitySession'), // when raised during a usability test
  taskKey: String,
  status: { type: String, enum: FEEDBACK_STATUSES, default: 'new' },
  response: { type: String, default: '', maxlength: 4000 },
  updatedBy: ref('User'),
}, { timestamps: true });
feedbackSchema.index({ status: 1, createdAt: -1 });

/* ---------- Usability test sessions with tasks and the SUS questionnaire ---------- */
const TASK_RESULTS = ['success', 'with_help', 'failed', 'skipped'];
const taskResultSchema = new Schema({
  key: { type: String, required: true },
  result: { type: String, enum: TASK_RESULTS },
  seconds: { type: Number, min: 0, max: 7200 },
  errorCount: { type: Number, min: 0, max: 99, default: 0 }, // wrong turns the facilitator saw
  notes: { type: String, default: '', maxlength: 2000 },
}, { _id: false });

const usabilitySessionSchema = new Schema({
  participant: { type: String, required: true, trim: true, maxlength: 40 }, // a code like P3, never a full name
  participantRole: { type: String, enum: ['staff', 'manager'], default: 'staff' },
  experienceYears: { type: Number, min: 0, max: 60 },
  lang: { type: String, enum: ['en', 'fa'], default: 'fa' },
  device: { type: String, default: '', maxlength: 80 },
  date: isoDate(true),
  facilitator: ref('User'),
  status: { type: String, enum: ['planned', 'in_progress', 'completed'], default: 'planned' },
  tasks: [taskResultSchema],
  sus: {
    answers: [{ type: Number, min: 1, max: 5 }],
    score: Number,
    submittedAt: Date,
  },
  notes: { type: String, default: '', maxlength: 4000 },
}, { timestamps: true });

module.exports = {
  AuditLog: mongoose.model('AuditLog', auditSchema),
  Feedback: mongoose.model('Feedback', feedbackSchema),
  UsabilitySession: mongoose.model('UsabilitySession', usabilitySessionSchema),
  FEEDBACK_TYPES, FEEDBACK_SEVERITIES, FEEDBACK_STATUSES, TASK_RESULTS,
  User: mongoose.model('User', userSchema),
  Client: mongoose.model('Client', clientSchema),
  Policy: mongoose.model('Policy', policySchema),
  ReminderRule: mongoose.model('ReminderRule', ruleSchema),
  FollowUp: mongoose.model('FollowUp', followUpSchema),
  Call: mongoose.model('Call', callSchema),
  ROLES, POLICY_TYPES, PRODUCTS, FREQUENCIES, ANCHORS, CATEGORIES, OUTCOMES,
};
