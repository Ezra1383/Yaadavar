/*
 * Field rules shared by the server and the browser, so a form shows the same error before and after saving.
 * Each check returns an error code (translated as err_<code> in the UI) or '' when the value is fine.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./jalali'));
  else root.Rules = factory(root.Jalali);
}(typeof self !== 'undefined' ? self : this, (Jalali) => {
  const toEn = (s) => Jalali.toEnDigits(String(s ?? '')).trim();
  /** A real Gregorian "YYYY-MM-DD" date (how dates are stored). */
  function isIso(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }

  /** 09123456789 from +98 912…, 0098…, 912… and Persian digits. */
  function normalizeMobile(s) {
    let m = toEn(s).replace(/[\s\-()]/g, '');
    if (m.startsWith('+98')) m = `0${m.slice(3)}`;
    else if (m.startsWith('0098')) m = `0${m.slice(4)}`;
    else if (/^9\d{9}$/.test(m)) m = `0${m}`;
    return m;
  }

  /** Iranian national ID (code melli) checksum. */
  function validNationalId(id) {
    if (!/^\d{10}$/.test(id) || /^(\d)\1{9}$/.test(id)) return false;
    const d = id.split('').map(Number);
    const sum = d.slice(0, 9).reduce((acc, x, i) => acc + x * (10 - i), 0) % 11;
    return sum < 2 ? d[9] === sum : d[9] === 11 - sum;
  }

  // Letters in any script, spaces, the Persian half-space (ZWNJ), dots, apostrophes and hyphens.
  const NAME_RE = /^[\p{L}\p{M}\s.'‌-]+$/u;
  const POLICY_NO_RE = /^[0-9A-Za-z/._-]{3,40}$/;
  const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
  const MAX_AMOUNT = 1e13; // rials

  const checks = {
    name(v) {
      const s = String(v ?? '').trim();
      if (!s) return 'required';
      if (s.length > 60) return 'tooLong';
      return NAME_RE.test(s) ? '' : 'invalidName';
    },
    mobile(v) {
      const m = normalizeMobile(v);
      if (!m) return 'required';
      return /^09\d{9}$/.test(m) ? '' : 'invalidMobile';
    },
    nationalId(v) {
      const s = toEn(v).replace(/\D/g, '');
      if (!s) return '';
      return validNationalId(s) ? '' : 'invalidNationalId';
    },
    /** birth date: a real past date, at most 120 years ago. */
    birthDate(iso, today) {
      if (!iso) return '';
      if (!isIso(iso) || iso > today || iso < Jalali.addYears(today, -120)) return 'invalidDate';
      return '';
    },
    policyNumber(v) {
      const s = toEn(v);
      if (!s) return 'required';
      return POLICY_NO_RE.test(s) ? '' : 'invalidPolicyNumber';
    },
    amount(v, { required = false } = {}) {
      if (v === undefined || v === null || v === '') return required ? 'required' : '';
      const n = Number(toEn(v).replace(/[,\s٬]/g, ''));
      if (!Number.isFinite(n) || n < 0) return 'invalidNumber';
      if (required && n <= 0) return 'invalidNumber';
      return n > MAX_AMOUNT ? 'amountTooLarge' : '';
    },
    percent(v) {
      if (v === undefined || v === null || v === '') return '';
      const n = Number(toEn(v));
      return Number.isFinite(n) && n >= 0 && n <= 100 ? '' : 'invalidPercent';
    },
    /** Policy dates: start within 1350 … one year ahead; term length depends on the type. */
    policyDates(type, start, end, today) {
      const errors = {};
      if (!start || !isIso(start)) errors.startDate = 'invalidDate';
      else if (start < Jalali.toISO(1350, 1, 1) || start > Jalali.addYears(today, 1)) errors.startDate = 'dateOutOfRange';
      if (!end || !isIso(end)) errors.endDate = 'invalidDate';
      if (errors.startDate || errors.endDate) return errors;
      if (end <= start) errors.endDate = 'endBeforeStart';
      else if (type === 'yearly' && end > Jalali.addYears(start, 2)) errors.endDate = 'termTooLong';
      else if (type === 'life_ati' && end < Jalali.addYears(start, 1)) errors.endDate = 'termTooShort';
      else if (type === 'life_ati' && end > Jalali.addYears(start, 50)) errors.endDate = 'termTooLong';
      return errors;
    },
    /** Next follow-up: today up to a year ahead. */
    nextDate(iso, today) {
      if (!iso) return '';
      if (!isIso(iso) || iso < today) return 'notBeforeToday';
      return iso > Jalali.addYears(today, 1) ? 'tooFarAhead' : '';
    },
    time(v) {
      if (!v) return '';
      return TIME_RE.test(toEn(v)) ? '' : 'invalidTime';
    },
  };

  return { isIso, normalizeMobile, validNationalId, checks, NAME_RE, POLICY_NO_RE, TIME_RE, MAX_AMOUNT };
}));
