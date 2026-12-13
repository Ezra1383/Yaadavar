/*
 * Input validation for clients and policies. Each returns { value, errors } where errors maps field -> code.
 * The field rules live in shared/rules.js so the browser shows the same messages before saving.
 */
const Rules = require('../shared/rules');
const { clean, today } = require('./util');
const { POLICY_TYPES, PRODUCTS, FREQUENCIES } = require('./models');

const { normalizeMobile, validNationalId, checks } = Rules;

function str(v, max = 200) {
  if (v === undefined || v === null) return '';
  return clean(v).slice(0, max);
}

function num(v) {
  if (v === undefined || v === null || v === '') return undefined;
  const n = Number(clean(String(v)).replace(/[,\s٬]/g, ''));
  return Number.isFinite(n) ? n : NaN;
}

function setIf(errors, key, code) { if (code) errors[key] = code; }

function validateClient(body, { partial = false } = {}) {
  const errors = {};
  const value = {};
  const has = (k) => !partial || body[k] !== undefined;
  const t = today();

  if (has('firstName')) {
    value.firstName = str(body.firstName, 61);
    setIf(errors, 'firstName', checks.name(value.firstName));
  }
  if (has('lastName')) {
    value.lastName = str(body.lastName, 61);
    setIf(errors, 'lastName', checks.name(value.lastName));
  }
  if (has('mobile')) {
    value.mobile = normalizeMobile(body.mobile);
    setIf(errors, 'mobile', checks.mobile(value.mobile));
  }
  if (has('nationalId')) {
    value.nationalId = str(body.nationalId, 20).replace(/\D/g, '');
    setIf(errors, 'nationalId', checks.nationalId(value.nationalId));
  }
  if (has('birthDate')) {
    value.birthDate = body.birthDate || undefined;
    setIf(errors, 'birthDate', checks.birthDate(value.birthDate, t));
  }
  if (has('city')) {
    value.city = str(body.city, 61);
    if (value.city.length > 60) errors.city = 'tooLong';
  }
  if (has('notes')) {
    value.notes = str(body.notes, 2001);
    if (value.notes.length > 2000) errors.notes = 'tooLong';
  }
  return { value, errors };
}

function validatePolicy(body, { existing = null } = {}) {
  const errors = {};
  const src = { ...(existing ? existing.toObject() : {}), ...body };
  const value = {};

  value.policyType = src.policyType;
  if (!POLICY_TYPES.includes(value.policyType)) errors.policyType = 'required';
  value.product = src.product || (value.policyType === 'life_ati' ? 'life_ati' : undefined);
  if (!errors.policyType && !(PRODUCTS[value.policyType] || []).includes(value.product)) errors.product = 'required';
  value.policyNumber = str(src.policyNumber, 41);
  setIf(errors, 'policyNumber', checks.policyNumber(value.policyNumber));
  value.description = str(src.description, 121);
  if (value.description.length > 120) errors.description = 'tooLong';

  value.startDate = src.startDate;
  value.endDate = src.endDate;
  // An existing policy keeps its original start even if that is now "out of range" (very old policies).
  const dateErrors = checks.policyDates(value.policyType, value.startDate, value.endDate, today());
  if (existing && dateErrors.startDate === 'dateOutOfRange' && value.startDate === existing.startDate) delete dateErrors.startDate;
  Object.assign(errors, dateErrors);

  if (value.policyType === 'yearly') {
    value.premium = num(src.premium);
    setIf(errors, 'premium', checks.amount(src.premium));
    value.paymentMethod = src.paymentMethod || 'cash';
    if (!['cash', 'installments', 'cheque'].includes(value.paymentMethod)) errors.paymentMethod = 'required';
    value.noClaimsDiscount = num(src.noClaimsDiscount);
    setIf(errors, 'noClaimsDiscount', checks.percent(src.noClaimsDiscount));
  } else if (value.policyType === 'life_ati') {
    value.installmentAmount = num(src.installmentAmount);
    setIf(errors, 'installmentAmount', checks.amount(src.installmentAmount, { required: true }));
    value.installmentFrequency = src.installmentFrequency || 'monthly';
    if (!FREQUENCIES[value.installmentFrequency]) errors.installmentFrequency = 'required';
    value.yearlyIncrease = num(src.yearlyIncrease) ?? 0;
    setIf(errors, 'yearlyIncrease', checks.percent(src.yearlyIncrease));
  }
  return { value, errors };
}

module.exports = { validateClient, validatePolicy, normalizeMobile, validNationalId };
