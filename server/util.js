const Jalali = require('../shared/jalali');
const config = require('./config');

/** Calendar dates are stored as Gregorian "YYYY-MM-DD" strings: they sort correctly and have no time-zone drift. */
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Today's date in the agency's time zone. TODAY_OVERRIDE lets tests and demos pin the date. */
function today() {
  if (process.env.TODAY_OVERRIDE) return process.env.TODAY_OVERRIDE;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: config.tz, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const get = (t) => parts.find((p) => p.type === t).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function isIsoDate(s) {
  if (typeof s !== 'string' || !ISO_DATE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Normalise user input: Persian/Arabic digits to Latin, Arabic-keyboard yeh/kaf (ي ك) to the Persian
 * letters (ی ک) so names typed on either keyboard match in search, trim.
 */
function clean(s) {
  if (s === undefined || s === null) return s;
  return Jalali.toEnDigits(String(s)).replace(/\u064A/g, '\u06CC').replace(/\u0643/g, '\u06A9').trim();
}

/** Sort text the way a Persian reader expects (پ چ ژ ک گ in their alphabet places); Latin text still sorts A–Z. */
const COLLATION = { locale: 'fa', strength: 1 };

/** Current time "HH:MM" in the agency's time zone (timed call-backs). */
function nowTime() {
  if (process.env.TIME_OVERRIDE) return process.env.TIME_OVERRIDE;
  return new Intl.DateTimeFormat('en-GB', { timeZone: config.tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
}

/*
 * Every API error carries a stable code next to its English message. The browser shows the
 * message in the user's language from the code (api_<code> in i18n.js), falling back to English.
 */
const ERROR_CODES = {
  'Client not found': 'clientNotFound',
  'This client is assigned to another staff member': 'clientNotYours',
  'Only the responsible staff member or a manager can change this client': 'clientEditNotAllowed',
  'Only the responsible staff member or a manager can change this policy': 'policyEditNotAllowed',
  'This follow-up is assigned to another staff member': 'followUpNotYours',
  'Policy not found': 'policyNotFound',
  'Send JSON': 'sendJson',
  'Not found': 'notFound',
  'Not signed in': 'notSignedIn',
  'Session expired': 'sessionExpired',
  'Account is not active': 'accountInactive',
  'You do not have permission for this': 'noPermission',
  'Too many attempts. Try again in a few minutes.': 'tooManyAttempts',
  'Rule not found': 'ruleNotFound',
  'Days must be between -365 and 365': 'daysRange',
  'A missed-installment reminder comes after the due date': 'missedAfterDue',
  'Repeat must be 0 to 90 days': 'repeatRange',
  'Please check the highlighted fields': 'checkFields',
  'This username is taken': 'usernameTaken',
  'User not found': 'userNotFound',
  'Unknown role': 'unknownRole',
  'You cannot remove your own admin role': 'ownAdminRole',
  'You cannot deactivate yourself': 'deactivateSelf',
  'Password must be at least 8 characters': 'shortPassword',
  'Enter your username and password': 'enterCredentials',
  'Wrong username or password': 'wrongCredentials',
  'Unknown language': 'unknownLanguage',
  'Current password is wrong': 'wrongCurrentPassword',
  'A client with this mobile or national ID already exists': 'duplicateClient',
  'Choose a staff member': 'chooseStaff',
  'A policy with this number already exists': 'duplicatePolicy',
  'Only a manager can reassign clients': 'managerOnly',
  'Only a manager can reassign policies': 'managerOnly',
  'Only a manager can cancel a policy': 'managerOnly',
  'Choose a range of up to 120 days': 'rangeTooLong',
  'Choose a date from today on': 'dateFromToday',
  'Choose the call outcome': 'chooseOutcome',
  'The next follow-up must be today or later': 'nextFromToday',
  'The next follow-up can be at most a year ahead': 'nextTooFar',
  'Enter the time as HH:MM': 'invalidTime',
  'Follow-up not found': 'followUpNotFound',
  'This follow-up was already handled': 'alreadyHandled',
  'Installment not found': 'installmentNotFound',
  'Only one-year policies are renewed': 'onlyYearlyRenew',
  'Feedback not found': 'feedbackNotFound',
  'Describe the problem in a few words': 'describeProblem',
  'Session not found': 'sessionNotFound',
  'Unknown task': 'unknownTask',
  'Answer all 10 questions with 1 to 5': 'susIncomplete',
  'Test data can only be reset on a test or development server': 'resetNotAllowed',
  'Something went wrong. Please try again.': 'serverError',
  'Invalid JSON': 'invalidJson',
  'This record already exists': 'duplicate',
};

class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
    this.code = ERROR_CODES[message];
  }
}

const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

module.exports = {
  today, nowTime, isIsoDate, escapeRegex, clean, HttpError, asyncRoute, ISO_DATE, ERROR_CODES, COLLATION, Jalali,
};
