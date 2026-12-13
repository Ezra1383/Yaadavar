/* Shared UI helpers: escaping, icons, API calls, toasts, modals, Jalali date fields and event wording. */
(function () {
  const { t, num } = I18n;

  /* ---------- HTML ---------- */
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
  /** Tagged template that escapes interpolations unless they are raw() values or arrays of them. */
  function html(strings, ...vals) {
    let out = '';
    strings.forEach((s, i) => {
      out += s;
      if (i < vals.length) out += toHtml(vals[i]);
    });
    return raw(out);
  }
  function toHtml(v) {
    if (v === null || v === undefined || v === false) return '';
    if (Array.isArray(v)) return v.map(toHtml).join('');
    if (v && v.__raw) return v.value;
    return esc(v);
  }
  function raw(value) { return { __raw: true, value: String(value), toString() { return this.value; } }; }

  /* ---------- Icons (stroke icons, 24px grid) ---------- */
  const P = {
    shield: '<path d="M12 3l7 3v5c0 4.6-3 8.6-7 10-4-1.4-7-5.4-7-10V6z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.4 3.3-5.5 6.5-5.5s5.9 2.1 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 010 6.8M18 14.7c2 .7 3.3 2.6 3.6 5.3"/>',
    calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    chart: '<path d="M5 20V11M12 20V5M19 20v-6"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    bell: '<path d="M6 8a6 6 0 1112 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 003.4 0"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    phone: '<path d="M22 16.9v3a2 2 0 01-2.2 2 19.8 19.8 0 01-8.6-3.1 19.5 19.5 0 01-6-6A19.8 19.8 0 012.1 4.2 2 2 0 014.1 2h3a2 2 0 012 1.7c.1.9.4 1.9.7 2.8a2 2 0 01-.5 2.1L8 9.9a16 16 0 006 6l1.3-1.3a2 2 0 012.1-.5c.9.3 1.9.6 2.8.7a2 2 0 011.8 2z"/>',
    x: '<path d="M18 6L6 18M6 6l12 12"/>',
    arrowLeft: '<path d="M19 12H5M11 18l-6-6 6-6"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/>',
    logout: '<path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9"/>',
    filter: '<path d="M3 5h18l-7 8.5V19l-4 2v-7.5z"/>',
    edit: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/>',
    refresh: '<path d="M21 12a9 9 0 01-15.4 6.4L3 16M3 12a9 9 0 0115.4-6.4L21 8M21 3v5h-5M3 21v-5h5"/>',
    chevL: '<path d="M15 18l-6-6 6-6"/>',
    chevR: '<path d="M9 18l6-6-6-6"/>',
    check: '<path d="M20 6L9 17l-5-5"/>',
    flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
    download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    printer: '<path d="M7 9V3h10v6M7 17H5a2 2 0 01-2-2v-4a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2h-2"/><rect x="7" y="14" width="10" height="7" rx="1"/>',
    clipboard: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 10h6M9 14h6M9 18h3"/>',
    message: '<path d="M21 12a8 8 0 01-11.6 7.1L4 20.5l1.4-5A8 8 0 1121 12z"/>',
    layout: '<rect x="3.5" y="3.5" width="7" height="8" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="5" rx="1.5"/><rect x="13.5" y="11.5" width="7" height="9" rx="1.5"/><rect x="3.5" y="14.5" width="7" height="6" rx="1.5"/>',
    bellRing: '<path d="M6 8a6 6 0 1112 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 003.4 0M4 2C3 3 2 5 2 7M20 2c1 1 2 3 2 5"/>',
  };
  function icon(name, cls = '') {
    return raw(`<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`);
  }

  /* ---------- API ---------- */
  /** Server error in the user's language: the server sends a code (api_<code> in i18n), English as fallback. */
  class ApiError extends Error {
    constructor(status, body) {
      const code = body && body.code;
      const key = code ? `api_${code}` : '';
      let msg = key && t(key) !== key ? t(key) : ((body && body.error) || t('api_serverError'));
      if (status >= 500 && body && body.requestId) msg += ` (${t('refCode')}: ${body.requestId})`;
      super(msg);
      this.status = status;
      this.code = code;
      this.fields = (body && body.fields) || {};
    }
  }
  async function api(path, { method = 'GET', body } = {}) {
    let res;
    try {
      res = await fetch(`/api${path}`, {
        method,
        headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
        body: body !== undefined ? JSON.stringify(body) : undefined,
        credentials: 'same-origin',
      });
    } catch (e) {
      throw new ApiError(0, { error: t('errNetwork'), code: 'network' });
    }
    let data = null;
    try {
      data = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
    } catch (e) { data = null; }
    if (!data && !res.ok) data = { code: res.status >= 500 || res.status === 0 ? 'serverError' : undefined, error: `HTTP ${res.status}` };
    if (res.status === 401 && path !== '/auth/login' && path !== '/auth/me') {
      window.dispatchEvent(new CustomEvent('yaadavar:unauthorized'));
    }
    if (!res.ok) throw new ApiError(res.status, data);
    return data;
  }

  /* ---------- Toast ---------- */
  function toast(message, { error = false, ms = 4500 } = {}) {
    const el = document.createElement('div');
    el.className = `toast${error ? ' error' : ''}`;
    el.textContent = message;
    document.getElementById('toast-root').appendChild(el);
    setTimeout(() => el.remove(), ms);
  }

  /* ---------- Modal ---------- */
  function openModal(content, { onClose } = {}) {
    const root = document.getElementById('modal-root');
    root.innerHTML = `<div class="overlay" role="dialog" aria-modal="true"><div class="modal">${content}</div></div>`;
    const overlay = root.firstElementChild;
    const close = () => {
      root.innerHTML = '';
      document.removeEventListener('keydown', onKey);
      if (onClose) onClose();
    };
    const onKey = (e) => { if (e.key === 'Escape' && !document.querySelector('.picker')) close(); };
    document.addEventListener('keydown', onKey);
    overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });
    overlay.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
    const first = overlay.querySelector('input:not([type=hidden]), textarea, button.pill');
    if (first) setTimeout(() => first.focus(), 30);
    return { el: overlay.querySelector('.modal'), close };
  }

  function confirmDialog(message, { okLabel = t('confirm'), extra = '' } = {}) {
    return new Promise((resolve) => {
      let done = false;
      const m = openModal(`
        <div class="modal-head"><h2>${esc(message)}</h2></div>
        <div class="modal-body">${extra}</div>
        <div class="modal-foot">
          <button class="btn" data-close>${esc(t('cancel'))}</button>
          <button class="btn primary" data-ok>${esc(okLabel)}</button>
        </div>`, { onClose: () => { if (!done) resolve(null); } });
      m.el.querySelector('[data-ok]').addEventListener('click', () => {
        done = true;
        const values = {};
        m.el.querySelectorAll('[name]').forEach((i) => { values[i.name] = i.value; });
        m.close();
        resolve(values);
      });
    });
  }

  /* ---------- Formatting ---------- */
  const lang = () => I18n.lang;
  const fmtDate = (iso, style = 'long') => (iso ? Jalali.format(iso, style, lang()) : '');
  const fmtMoney = (n) => (n === undefined || n === null ? '—'
    : t('rials', { n: new Intl.NumberFormat(lang() === 'fa' ? 'fa-IR' : 'en-US').format(n) }));
  const fmtNumber = (n) => new Intl.NumberFormat(lang() === 'fa' ? 'fa-IR' : 'en-US').format(n);
  const fmtPhone = (p) => num(p || '');
  const initials = (first, last) => `${(first || '').trim()[0] || ''}${(last || '').trim()[0] || ''}`.toUpperCase();
  const monthName = (iso) => Jalali.format(iso, 'monthName', lang());

  /* ---------- Event wording ---------- */

  /** One line describing why the call is due ("Aban installment unpaid", "Policy renewal, expires 30 Azar"). */
  function describe(item) {
    const month = item.eventDate ? monthName(item.eventDate) : '';
    if (item.source === 'call' || item.source === 'manual') {
      const base = item.category === 'overdue' ? t('descInstallmentUnpaid', { month })
        : item.category === 'due' ? t('descInstallmentReminder', { month })
          : item.category === 'renewal' ? t('descRenewal', { date: fmtDate(item.eventDate, 'short') })
            : t('descCallback');
      const what = item.source === 'call' && item.category !== 'callback' ? t('descFollowUpOf', { what: base }) : base;
      return item.note ? `${what}: ${I18n.txt(item.note)}` : what;
    }
    switch (item.ruleKey) {
      case 'installment_missed': return item.seq > 0 ? t('descInstallmentRepeat', { month }) : t('descInstallmentUnpaid', { month });
      case 'installment_before': return t('descInstallmentReminder', { month });
      case 'renewal_after': return t('descNotRenewed', { date: fmtDate(item.eventDate, 'short') });
      case 'renewal_30': case 'renewal_7': case 'renewal_0': return t('descRenewal', { date: fmtDate(item.eventDate, 'short') });
      case 'yearly_review': return t('descYearlyReview');
      case 'savings_end': return t('descSavingsEnd');
      case 'birthday': return t('descBirthday');
      default: break;
    }
    if (item.category === 'renewal') return t('descRenewal', { date: fmtDate(item.eventDate, 'short') });
    return t('descCallback');
  }

  /** Status chip { text, tone } for an event relative to today. */
  function eventChip(item, today) {
    const ev = item.eventDate;
    const d = ev ? Jalali.diffDays(ev, today) : null; // >0 future, <0 past
    const overdueChip = (n) => ({ text: n === 1 ? t('chipDayOverdue') : t('chipDaysOverdue', { n }), tone: 'red' });
    if (item.category === 'overdue' && d < 0) return overdueChip(-d);
    if (item.category === 'due' || item.category === 'overdue') {
      if (d < 0) return overdueChip(-d);
      if (d === 0) return { text: t('chipDueToday'), tone: 'amber' };
      return { text: t('chipDueOn', { date: fmtDate(ev, 'short') }), tone: 'amber' };
    }
    if (item.category === 'renewal') {
      if (d > 0) return { text: t('chipExpiresIn', { n: d }), tone: 'amber' };
      if (d === 0) return { text: t('chipExpiresToday'), tone: 'red' };
      return { text: t('chipExpiredAgo', { n: -d }), tone: 'red' };
    }
    if (item.category === 'milestone') {
      if (item.ruleKey === 'birthday') return d === 0 ? { text: t('chipBirthdayToday'), tone: 'green' } : { text: t('chipBirthdayOn', { date: fmtDate(ev, 'short') }), tone: 'green' };
      if (item.ruleKey === 'savings_end') {
        const months = Math.round(d / 30.4);
        return months >= 1 ? { text: t('chipRetiresIn', { n: months }), tone: 'green' } : { text: t('chipRetiresSoon', { date: fmtDate(ev, 'short') }), tone: 'green' };
      }
      return { text: t('chipAnniversary', { date: fmtDate(ev, 'short') }), tone: 'green' };
    }
    // call-back
    const due = Jalali.diffDays(item.dueDate, today);
    if (due > 0) return { text: t('chipInDays', { n: due }), tone: 'blue' };
    if (due < 0) return { text: t('chipSince', { date: fmtDate(item.dueDate, 'short') }), tone: 'blue' };
    return { text: t('chipCallback'), tone: 'blue' };
  }

  function chip(text, tone = '') { return html`<span class="chip ${tone}">${text}</span>`; }

  function productChip(policy) {
    if (!policy) return '';
    const tone = policy.policyType === 'life_ati' ? 'blue' : '';
    return chip(t(`product_${policy.product}`), tone);
  }

  /** Human wording of a rule's timing: "7 days before each installment due date". */
  function ruleTiming(rule) {
    const anchor = t(`anchor_${rule.anchor}`);
    let s;
    if (rule.offsetDays < 0) s = t('timingBefore', { n: -rule.offsetDays, anchor });
    else if (rule.offsetDays > 0) s = t('timingAfter', { n: rule.offsetDays, anchor });
    else s = t('timingOn', { anchor });
    if (rule.repeatEveryDays > 0) s += lang() === 'fa' ? `، ${t('repeatEvery', { n: rule.repeatEveryDays })}` : `, ${t('repeatEvery', { n: rule.repeatEveryDays })}`;
    return s;
  }

  function ruleLabel(rule) { return (rule.label && (rule.label[lang()] || rule.label.en)) || rule.key; }

  /* ---------- Jalali date field + picker ---------- */

  /** Markup for a Jalali date input. Its ISO value is read with dateValue(input). */
  function dateInput(name, iso, { id, placeholder } = {}) {
    return html`<div class="date-input"><input type="text" name="${name}" ${id ? raw(`id="${esc(id)}"`) : ''} value="${iso ? fmtDate(iso) : ''}" data-iso="${iso || ''}" data-date autocomplete="off" placeholder="${placeholder || (lang() === 'fa' ? '۱۴۰۵/۰۸/۳۰' : '1405/08/30')}"><button type="button" class="date-btn" tabindex="-1" aria-label="calendar">${icon('calendar')}</button></div>`;
  }

  function dateValue(input) {
    if (!input) return null;
    const v = input.value.trim();
    if (!v) return '';
    if (input.dataset.iso && v === fmtDate(input.dataset.iso)) return input.dataset.iso;
    const iso = Jalali.parse(v);
    return iso || null; // null = invalid
  }

  function setDate(input, iso) {
    input.dataset.iso = iso || '';
    input.value = iso ? fmtDate(iso) : '';
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  let picker = null;
  function closePicker() { if (picker) { picker.remove(); picker = null; } }

  function openPicker(input) {
    closePicker();
    const today = window.App ? window.App.today() : Jalali.toISO(1405, 1, 1);
    const cur = dateValue(input) || today;
    let view = Jalali.fromISO(cur);
    picker = document.createElement('div');
    picker.className = 'picker';
    const render = () => {
      const first = Jalali.toISO(view.jy, view.jm, 1);
      const lead = Jalali.weekday(first);
      const len = Jalali.monthLength(view.jy, view.jm);
      const sel = dateValue(input);
      const months = Jalali.MONTHS[lang()].map((m, i) => `<option value="${i + 1}" ${i + 1 === view.jm ? 'selected' : ''}>${m}</option>`).join('');
      let years = '';
      const ty = Jalali.fromISO(today).jy;
      for (let y = ty + 25; y >= 1300; y -= 1) years += `<option value="${y}" ${y === view.jy ? 'selected' : ''}>${num(y)}</option>`;
      let cells = t('weekdayShort').map((w) => `<div class="wd">${w}</div>`).join('');
      for (let i = 0; i < lead; i += 1) cells += '<div></div>';
      for (let dd = 1; dd <= len; dd += 1) {
        const iso = Jalali.toISO(view.jy, view.jm, dd);
        cells += `<button type="button" data-d="${iso}" class="${iso === sel ? 'sel' : ''} ${iso === today ? 'today' : ''}">${num(dd)}</button>`;
      }
      picker.innerHTML = `
        <div class="picker-head">
          <button type="button" data-nav="-1">${icon(lang() === 'fa' ? 'chevR' : 'chevL')}</button>
          <select data-m>${months}</select><select data-y>${years}</select>
          <button type="button" data-nav="1">${icon(lang() === 'fa' ? 'chevL' : 'chevR')}</button>
        </div>
        <div class="picker-grid">${cells}</div>
        <div class="picker-foot"><button type="button" data-today>${esc(t('today'))}</button><button type="button" data-clear>✕</button></div>`;
    };
    render();
    picker.addEventListener('mousedown', (e) => e.stopPropagation());
    picker.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.d) { setDate(input, b.dataset.d); closePicker(); input.focus(); return; }
      if (b.dataset.nav) {
        const total = view.jy * 12 + view.jm - 1 + Number(b.dataset.nav);
        view = { jy: Math.floor(total / 12), jm: (total % 12) + 1 };
        render();
      }
      if (b.hasAttribute('data-today')) { setDate(input, today); closePicker(); }
      if (b.hasAttribute('data-clear')) { setDate(input, ''); closePicker(); }
    });
    picker.addEventListener('change', (e) => {
      if (e.target.matches('[data-m]')) view.jm = Number(e.target.value);
      if (e.target.matches('[data-y]')) view.jy = Number(e.target.value);
      render();
    });
    document.body.appendChild(picker);
    const r = input.getBoundingClientRect();
    const top = r.bottom + window.scrollY + 4;
    let left = lang() === 'fa' ? r.right + window.scrollX - 264 : r.left + window.scrollX;
    left = Math.max(8, Math.min(left, window.scrollX + document.documentElement.clientWidth - 272));
    picker.style.top = `${top}px`;
    picker.style.left = `${left}px`;
  }

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.date-btn');
    if (btn) {
      e.preventDefault();
      const input = btn.parentElement.querySelector('input');
      if (picker) closePicker(); else openPicker(input);
    }
  });
  document.addEventListener('mousedown', (e) => {
    if (picker && !e.target.closest('.picker') && !e.target.closest('.date-btn')) closePicker();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && picker) { e.stopPropagation(); closePicker(); } }, true);
  // Typed dates: reformat once the field is left.
  document.addEventListener('focusout', (e) => {
    if (!e.target.matches || !e.target.matches('input[data-date]')) return;
    const iso = dateValue(e.target);
    const field = e.target.closest('.field');
    if (iso) {
      if (iso !== e.target.dataset.iso) setDate(e.target, iso);
      else e.target.value = fmtDate(iso);
      if (field) setFieldError(field, '');
    } else if (iso === null && field) {
      setFieldError(field, t('err_invalidDate'));
    }
  });

  /* ---------- Form helpers ---------- */
  let fieldSeq = 0;
  function field(label, control, { name, span, hint } = {}) {
    // Tie the label to its control for screen readers and click-to-focus.
    const id = `fld${++fieldSeq}`;
    const ctl = raw(toHtml(control).replace(/<(input|select|textarea)\b/, `<$1 id="${id}"`));
    return html`<div class="field ${span ? `span-${span}` : ''}" data-field="${name || ''}"><label for="${id}">${label}</label>${ctl}${hint ? html`<div class="muted small">${hint}</div>` : ''}<div class="err"></div></div>`;
  }
  function setFieldError(fieldEl, msg) {
    fieldEl.classList.toggle('invalid', Boolean(msg));
    const e = fieldEl.querySelector('.err');
    if (e) e.textContent = msg || '';
  }
  /** Show server-side field errors ({ firstName: 'required' }) next to their inputs. */
  function showFieldErrors(root, fields, prefix = '') {
    root.querySelectorAll('.field.invalid').forEach((f) => setFieldError(f, ''));
    let first = null;
    Object.entries(fields || {}).forEach(([k, code]) => {
      if (k === 'clientId') return;
      const name = prefix && k.startsWith(prefix) ? k.slice(prefix.length) : k;
      const f = root.querySelector(`.field[data-field="${CSS.escape(name)}"]`);
      if (f) {
        setFieldError(f, t(`err_${code}`) !== `err_${code}` ? t(`err_${code}`) : t('err_invalid'));
        first = first || f;
      }
    });
    if (first) {
      first.scrollIntoView({ block: 'center', behavior: 'smooth' });
      const i = first.querySelector('input, select');
      if (i) i.focus({ preventScroll: true });
    }
    return Boolean(first);
  }

  /* Times on screen follow the branch's time zone (from /api/config), like "today" and call-back times. */
  function appTz() { return (window.App && App.state && App.state.config && App.state.config.tz) || undefined; }
  /** Day (YYYY-MM-DD) of a timestamp, in the branch's time zone. */
  function dayOf(ts) { return new Intl.DateTimeFormat('en-CA', { timeZone: appTz() }).format(new Date(ts)); }
  /** Clock time (HH:MM) of a timestamp, in the branch's time zone, with Persian digits in Persian. */
  function timeOf(ts) {
    return new Intl.DateTimeFormat(I18n.lang === 'fa' ? 'fa-IR' : 'en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: appTz() }).format(new Date(ts));
  }

  window.UI = {
    dayOf, timeOf,
    esc, html, raw, icon, api, ApiError, toast, openModal, confirmDialog, fmtDate, fmtMoney, fmtNumber, fmtPhone,
    initials, monthName, describe, eventChip, chip, productChip, ruleTiming, ruleLabel, dateInput, dateValue, setDate,
    closePicker, field, setFieldError, showFieldErrors,
  };
})();
