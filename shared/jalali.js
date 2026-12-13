/*
 * Jalali (Persian / Solar Hijri) calendar helpers, shared by the server and the browser.
 * Dates travel through the app as Gregorian ISO strings "YYYY-MM-DD"; this module converts
 * them to and from Jalali for display, input and calendar arithmetic (e.g. "same day next month").
 * Conversion algorithm: Borkowski / jalaali-js (public domain arithmetic).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Jalali = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const BREAKS = [-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097,
    2192, 2262, 2324, 2394, 2456, 3178];

  const div = (a, b) => ~~(a / b);
  const mod = (a, b) => a - ~~(a / b) * b;

  function jalCal(jy) {
    const gy = jy + 621;
    let leapJ = -14, jp = BREAKS[0], jm, jump = 0, n;
    if (jy < jp || jy >= BREAKS[BREAKS.length - 1]) throw new Error('Invalid Jalali year ' + jy);
    for (let i = 1; i < BREAKS.length; i += 1) {
      jm = BREAKS[i];
      jump = jm - jp;
      if (jy < jm) break;
      leapJ = leapJ + div(jump, 33) * 8 + div(mod(jump, 33), 4);
      jp = jm;
    }
    n = jy - jp;
    leapJ = leapJ + div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
    if (mod(jump, 33) === 4 && jump - n === 4) leapJ += 1;
    const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
    const march = 20 + leapJ - leapG;
    if (jump - n < 6) n = n - jump + div(jump + 4, 33) * 33;
    let leap = mod(mod(n + 1, 33) - 1, 4);
    if (leap === -1) leap = 4;
    return { leap, gy, march };
  }

  function g2d(gy, gm, gd) {
    let d = div((gy + div(gm - 8, 6) + 100100) * 1461, 4) + div(153 * mod(gm + 9, 12) + 2, 5) + gd - 34840408;
    d = d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752;
    return d;
  }

  function d2g(jdn) {
    let j = 4 * jdn + 139361631;
    j = j + div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
    const i = div(mod(j, 1461), 4) * 5 + 308;
    const gd = div(mod(i, 153), 5) + 1;
    const gm = mod(div(i, 153), 12) + 1;
    const gy = div(j, 1461) - 100100 + div(8 - gm, 6);
    return { gy, gm, gd };
  }

  function j2d(jy, jm, jd) {
    const r = jalCal(jy);
    return g2d(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1;
  }

  function d2j(jdn) {
    const gy = d2g(jdn).gy;
    let jy = gy - 621;
    const r = jalCal(jy);
    const jdn1f = g2d(gy, 3, r.march);
    let k = jdn - jdn1f;
    if (k >= 0) {
      if (k <= 185) return { jy, jm: 1 + div(k, 31), jd: mod(k, 31) + 1 };
      k -= 186;
    } else {
      jy -= 1;
      k += 179;
      if (r.leap === 1) k += 1;
    }
    return { jy, jm: 7 + div(k, 30), jd: mod(k, 30) + 1 };
  }

  const pad = (n) => String(n).padStart(2, '0');

  function isLeapJalali(jy) { return jalCal(jy).leap === 0; }

  function monthLength(jy, jm) {
    if (jm <= 6) return 31;
    if (jm <= 11) return 30;
    return isLeapJalali(jy) ? 30 : 29;
  }

  /** "2026-11-21" -> { jy: 1405, jm: 8, jd: 30 } */
  function fromISO(iso) {
    const [gy, gm, gd] = String(iso).slice(0, 10).split('-').map(Number);
    return d2j(g2d(gy, gm, gd));
  }

  /** (1405, 8, 30) -> "2026-11-21" */
  function toISO(jy, jm, jd) {
    const g = d2g(j2d(jy, jm, jd));
    return `${g.gy}-${pad(g.gm)}-${pad(g.gd)}`;
  }

  function isValid(jy, jm, jd) {
    return Number.isInteger(jy) && Number.isInteger(jm) && Number.isInteger(jd) &&
      jy >= -61 && jy < 3177 && jm >= 1 && jm <= 12 && jd >= 1 && jd <= monthLength(jy, jm);
  }

  /** Day number for ISO date, handy for differences. */
  function dayNumber(iso) {
    const [gy, gm, gd] = String(iso).slice(0, 10).split('-').map(Number);
    return g2d(gy, gm, gd);
  }

  function isoFromDayNumber(n) {
    const g = d2g(n);
    return `${g.gy}-${pad(g.gm)}-${pad(g.gd)}`;
  }

  function addDays(iso, days) { return isoFromDayNumber(dayNumber(iso) + days); }

  function diffDays(aIso, bIso) { return dayNumber(aIso) - dayNumber(bIso); }

  /** Add Jalali months, clamping the day to the target month length (e.g. 31 Shahrivar + 1 month = 30 Mehr). */
  function addMonths(iso, months) {
    const j = fromISO(iso);
    const total = j.jy * 12 + (j.jm - 1) + months;
    const jy = Math.floor(total / 12);
    const jm = total - jy * 12 + 1;
    return toISO(jy, jm, Math.min(j.jd, monthLength(jy, jm)));
  }

  function addYears(iso, years) { return addMonths(iso, years * 12); }

  /** Day of week, 0 = Saturday ... 6 = Friday (Iranian week). */
  function weekday(iso) { return mod(dayNumber(iso) + 2, 7); }

  const MONTHS = {
    en: ['Farvardin', 'Ordibehesht', 'Khordad', 'Tir', 'Mordad', 'Shahrivar', 'Mehr', 'Aban', 'Azar', 'Dey', 'Bahman', 'Esfand'],
    fa: ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'],
  };
  const WEEKDAYS = {
    en: ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
    fa: ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'],
  };

  const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
  function toFaDigits(s) { return String(s).replace(/[0-9]/g, (d) => FA_DIGITS[d]); }
  function toEnDigits(s) {
    return String(s)
      .replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)))
      .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  }

  /**
   * Format an ISO date in Jalali.
   * style: 'long' -> "30 Aban 1405", 'short' -> "30 Aban", 'month' -> "Aban 1405",
   *        'numeric' -> "1405/08/30", 'full' -> "Saturday, 30 Aban 1405", 'weekday' -> "Saturday 30 Aban"
   */
  function format(iso, style = 'long', lang = 'en') {
    if (!iso) return '';
    const j = fromISO(iso);
    const m = MONTHS[lang][j.jm - 1];
    let out;
    switch (style) {
      case 'short': out = `${j.jd} ${m}`; break;
      case 'month': out = `${m} ${j.jy}`; break;
      case 'monthName': out = m; break;
      case 'year': out = `${j.jy}`; break;
      case 'numeric': out = `${j.jy}/${pad(j.jm)}/${pad(j.jd)}`; break;
      case 'full': out = `${WEEKDAYS[lang][weekday(iso)]}${lang === 'fa' ? '، ' : ', '}${j.jd} ${m} ${j.jy}`; break;
      case 'weekday': out = `${WEEKDAYS[lang][weekday(iso)]} ${j.jd} ${m}`; break;
      default: out = `${j.jd} ${m} ${j.jy}`;
    }
    return lang === 'fa' ? toFaDigits(out) : out;
  }

  /**
   * Parse user input in Jalali: "1405/08/30", "1405-8-30", "30 Aban 1405", "۳۰ آبان ۱۴۰۵".
   * Returns ISO Gregorian or null.
   */
  function parse(input) {
    if (!input) return null;
    const s = toEnDigits(String(input)).trim();
    let m = s.match(/^(\d{3,4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})$/);
    if (m) {
      const [jy, jm, jd] = [Number(m[1]), Number(m[2]), Number(m[3])];
      return isValid(jy, jm, jd) ? toISO(jy, jm, jd) : null;
    }
    m = s.match(/^(\d{1,2})\s+([^\s\d]+)\s+(\d{3,4})$/);
    if (m) {
      const name = m[2].toLowerCase();
      let idx = MONTHS.en.findIndex((x) => x.toLowerCase() === name);
      if (idx < 0) idx = MONTHS.fa.indexOf(m[2]);
      if (idx < 0) return null;
      const [jy, jd] = [Number(m[3]), Number(m[1])];
      return isValid(jy, idx + 1, jd) ? toISO(jy, idx + 1, jd) : null;
    }
    return null;
  }

  return {
    fromISO, toISO, isValid, isLeapJalali, monthLength, addDays, addMonths, addYears, diffDays,
    dayNumber, isoFromDayNumber, weekday, format, parse, toFaDigits, toEnDigits, MONTHS, WEEKDAYS,
  };
});
