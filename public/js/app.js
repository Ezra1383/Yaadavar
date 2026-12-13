/* Yaadavar single-page app: routing, screens and the Log call flow. */
(function () {
  const { t, num, txt } = I18n;
  const {
    html, raw, esc, icon, api, ApiError, toast, openModal, confirmDialog, fmtDate, fmtMoney, fmtPhone, initials,
    monthName, describe, eventChip, chip, productChip, ruleTiming, ruleLabel, dateInput, dateValue, setDate, field,
    showFieldErrors, closePicker,
  } = UI;

  const state = {
    me: null,
    meta: null,
    todayFilter: 'all',
    staffFilter: localStorage.getItem('yaadavar.staff') || '',
    calendarFrom: null,
    config: { env: 'development', testData: true },
  };
  const isManager = () => state.me && ['manager', 'admin'].includes(state.me.role);
  /** Permission from the server's list (see server/permissions.js). */
  const can = (perm) => Boolean(state.me && (state.me.permissions || []).includes(perm));
  const today = () => (state.meta && state.meta.today) || new Date().toISOString().slice(0, 10);
  window.App = { today };

  const app = document.getElementById('app');
  let renderToken = 0;

  /* ---------- Routing ---------- */
  const ID = '([a-f0-9]{24})';
  const routes = [
    { re: /^\/login$/, view: viewLogin, public: true },
    { re: /^\/(today)?$/, view: viewToday, nav: 'today' },
    { re: /^\/clients\/new$/, view: viewClientForm, nav: 'clients' },
    { re: new RegExp(`^/clients/${ID}/edit$`), view: viewClientForm, nav: 'clients' },
    { re: new RegExp(`^/clients/${ID}/policies/new$`), view: viewPolicyForm, nav: 'clients' },
    { re: new RegExp(`^/policies/${ID}/edit$`), view: viewPolicyForm, nav: 'clients', policyEdit: true },
    { re: new RegExp(`^/clients/${ID}$`), view: viewProfile, nav: 'clients' },
    { re: /^\/clients$/, view: viewClients, nav: 'clients' },
    { re: /^\/calendar$/, view: viewCalendar, nav: 'calendar' },
    { re: /^\/reports$/, view: viewReports, nav: 'reports' },
    { re: /^\/settings$/, view: viewSettings, nav: 'settings', perm: 'users.view' },
  ];
  // Extra screens (manager.js, testing.js) register here: { re, view, nav, perm }.
  const extraNav = []; // [key, href, icon, labelKey, perm, afterKey]
  function addRoute(r) { routes.push(r); }
  function addNav(item) { extraNav.push(item); }

  function parseHash() {
    const h = location.hash.replace(/^#/, '') || '/today';
    const [path, qs] = h.split('?');
    return { path, query: Object.fromEntries(new URLSearchParams(qs || '')) };
  }
  const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };

  /* Unsaved changes: forms call watchDirty(form); leaving the page asks first. */
  let dirtyForm = null;
  let lastHash = location.hash;
  // Remember the last non-client/form route so "Back" on a client profile returns to the list instead of an edit form.
  let lastOrigin = null;
  function watchDirty(form) {
    dirtyForm = null;
    const mark = () => { dirtyForm = form; };
    form.addEventListener('input', mark);
    form.addEventListener('change', mark);
  }
  const clearDirty = () => { dirtyForm = null; };
  window.addEventListener('beforeunload', (e) => {
    if (dirtyForm && document.body.contains(dirtyForm)) { e.preventDefault(); e.returnValue = ''; }
  });
  function onHashChange() {
    if (dirtyForm && document.body.contains(dirtyForm) && location.hash !== lastHash) {
      // eslint-disable-next-line no-alert
      if (!window.confirm(t('unsavedLeave'))) {
        history.replaceState(null, '', lastHash || '#/today');
        return;
      }
    }
    dirtyForm = null;
    render();
  }

  async function render() {
    closePicker();
    lastHash = location.hash;
    const token = ++renderToken;
    const { path, query } = parseHash();
    const route = routes.find((r) => r.re.test(path));
    if (!state.me && !(route && route.public)) {
      if (path !== '/login') sessionStorage.setItem('yaadavar.after', location.hash);
      location.hash = '#/login';
      return;
    }
    if (route && route.public) {
      document.getElementById('modal-root').innerHTML = '';
      await route.view(app, {}, query, token);
      return;
    }
    const main = ensureShell(route ? route.nav : '');
    if (!route || (route.perm && !can(route.perm))) {
      main.innerHTML = html`<div class="card error-view">
        <div class="error-icon">${icon('info')}</div>
        <h2>${route ? t('noAccessTitle') : t('notFoundTitle')}</h2>
        <p class="muted">${route ? t('api_managerOnly') : t('notFound')}</p>
        <a class="btn" href="#/today">${t('backToToday')}</a></div>`.value;
      return;
    }
    if (![viewProfile, viewClientForm, viewPolicyForm].includes(route.view)) {
      lastOrigin = location.hash || '#/clients';
    }
    const params = path.match(route.re).slice(1);
    main.innerHTML = '<div class="spinner"></div>';
    try {
      await route.view(main, { params, route }, query, token);
    } catch (e) {
      if (token !== renderToken) return;
      if (e instanceof ApiError && e.status === 401) return; // handled by the sign-in redirect
      console.error(e);
      let title = t('loadFailed');
      if (e instanceof ApiError && e.status === 403) title = t('noAccessTitle');
      else if (e instanceof ApiError && e.status === 404) title = t('notFoundTitle');
      main.innerHTML = html`<div class="card error-view">
        <div class="error-icon">${icon('info')}</div>
        <h2>${title}</h2>
        <p class="muted">${e.message}</p>
        <div class="head-actions" style="justify-content:center"><button class="btn primary" data-retry>${icon('refresh')} ${t('tryAgain')}</button><a class="btn" href="#/today">${t('backToToday')}</a></div>
      </div>`.value;
      main.querySelector('[data-retry]').addEventListener('click', () => render());
    }
  }
  const stale = (token) => token !== renderToken;

  /* ---------- Shell ---------- */
  function ensureShell(active) {
    let shell = app.querySelector('.shell');
    if (!shell) {
      app.innerHTML = '';
      shell = document.createElement('div');
      shell.className = 'shell';
      app.appendChild(shell);
    }
    const me = state.me;
    const navItems = [
      ['today', '#/today', 'clock', t('navToday')],
      ['clients', '#/clients', 'users', t('navClients')],
      ['calendar', '#/calendar', 'calendar', t('navCalendar')],
      ['reports', '#/reports', 'chart', t('navReports')],
    ];
    extraNav.forEach(([k, href, ic, labelKey, perm, after]) => {
      if (perm && !can(perm)) return;
      const i = navItems.findIndex((n) => n[0] === after);
      navItems.splice(i >= 0 ? i + 1 : navItems.length, 0, [k, href, ic, t(labelKey)]);
    });
    if (can('users.view')) navItems.push(['settings', '#/settings', 'settings', t('navSettings')]);
    shell.innerHTML = html`
      <aside class="sidebar">
        <div class="brand"><div class="brand-logo">${icon('shield')}</div><div><div class="brand-name">${t('appName')}</div><div class="brand-sub">${t('appTagline')}</div></div><div class="brand-actions" data-alert-slot></div></div>
        <nav class="nav">${navItems.map(([k, href, ic, label]) => html`<a href="${href}" class="${k === active ? 'active' : ''}">${icon(ic)}<span>${label}</span></a>`)}</nav>
        <div class="sidebar-foot">
          <button class="btn report-btn" data-report>${icon('flag')} ${t('reportProblem')}</button>
          <div class="lang-row"><span>${t('language')}</span>${langSwitch()}</div>
          <div class="me">
            <div class="avatar">${initials(...me.name.split(' '))}</div>
            <div><div class="me-name">${me.name}</div><div class="me-title">${me.title || t(`role_${me.role}`)}</div></div>
            <button class="icon-btn plain" data-logout title="${t('signOut')}" aria-label="${t('signOut')}">${icon('logout', 'flip')}</button>
          </div>
        </div>
      </aside>
      <div class="main-col">
        ${state.config.testData ? html`<div class="env-banner" role="note">${icon('info')} <span>${state.config.env === 'test' ? t('testServerBanner') : t('devServerBanner')}</span></div>` : ''}
        <div class="offline-banner hidden" role="alert">${t('offlineBanner')}</div>
        <main class="main" id="main"></main>
      </div>`.value;
    shell.querySelector('[data-logout]').addEventListener('click', logout);
    shell.querySelector('[data-report]').addEventListener('click', () => window.Testing && window.Testing.openReport());
    bindLangSwitch(shell);
    updateOnline();
    if (window.Alerts) window.Alerts.mount(shell.querySelector('[data-alert-slot]'));
    return shell.querySelector('#main');
  }

  function langSwitch() {
    return html`<div class="seg" role="group"><button data-lang="en" class="${I18n.lang === 'en' ? 'on' : ''}">English</button><button data-lang="fa" class="${I18n.lang === 'fa' ? 'on' : ''}">فارسی</button></div>`;
  }
  function bindLangSwitch(root) {
    root.querySelectorAll('[data-lang]').forEach((b) => b.addEventListener('click', async () => {
      if (b.dataset.lang === I18n.lang) return;
      I18n.setLang(b.dataset.lang);
      if (state.me) api('/auth/me', { method: 'PATCH', body: { lang: I18n.lang } }).catch(() => {});
      app.innerHTML = '';
      render();
    }));
  }

  function updateOnline() {
    const b = document.querySelector('.offline-banner');
    if (b) b.classList.toggle('hidden', navigator.onLine !== false);
  }
  window.addEventListener('online', updateOnline);
  window.addEventListener('offline', updateOnline);

  async function logout() {
    if (window.Alerts) window.Alerts.stop();
    await api('/auth/logout', { method: 'POST', body: {} }).catch(() => {});
    state.me = null;
    state.meta = null;
    app.innerHTML = '';
    go('#/login');
  }

  async function loadMeta() { state.meta = await api('/meta'); }
  const rulesFor = (appliesTo) => state.meta.rules.filter((r) => r.appliesTo === appliesTo && r.active);
  const ruleByKey = (key) => state.meta.rules.find((r) => r.key === key);

  function staffSelect(value, { allLabel = t('allStaff'), name = 'staff' } = {}) {
    return html`<select name="${name}" class="staff-select" style="border:1px solid var(--border-strong);border-radius:8px;padding:7px 10px;background:#fff">
      ${allLabel ? html`<option value="">${allLabel}</option>` : ''}
      ${state.meta.staff.map((s) => html`<option value="${s.id}" ${String(s.id) === String(value) ? raw('selected') : ''}>${s.name}</option>`)}
    </select>`;
  }
  const staffQuery = () => (can('clients.viewAll') && state.staffFilter ? `staff=${encodeURIComponent(state.staffFilter)}` : '');

  /* ---------- Login ---------- */
  async function viewLogin(root) {
    root.innerHTML = html`
      <div class="login-wrap">
        <div class="login-lang">${langSwitch()}</div>
        <div>
          <form class="card login-card" novalidate>
            <div class="brand-logo">${icon('shield')}</div>
            <h1>${t('appName')}</h1>
            <div class="tag">${t('loginTagline')}</div>
            <div class="form-error hidden" data-error></div>
            ${field(t('username'), html`<input name="username" autocomplete="username" required dir="ltr">`)}
            ${field(t('password'), html`<input name="password" type="password" autocomplete="current-password" required dir="ltr">`)}
            <button class="btn primary" type="submit">${t('signIn')}</button>
            <div class="login-note">${icon('lock')} ${t('companyNetwork')}</div>
          </form>
          ${state.config.testData ? html`<div class="login-demo">${state.config.env === 'test' ? t('testLoginNote') : t('demoNote')}</div>` : ''}
        </div>
      </div>`.value;
    bindLangSwitch(root);
    const form = root.querySelector('form');
    form.username.focus();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = form.querySelector('[data-error]');
      const btn = form.querySelector('button[type=submit]');
      btn.disabled = true;
      btn.textContent = t('signingIn');
      try {
        const { user } = await api('/auth/login', { method: 'POST', body: { username: form.username.value, password: form.password.value } });
        state.me = user;
        if (!localStorage.getItem('yaadavar.lang')) I18n.setLang(user.lang);
        await loadMeta();
        app.innerHTML = '';
        if (window.Alerts) window.Alerts.start();
        const after = sessionStorage.getItem('yaadavar.after');
        sessionStorage.removeItem('yaadavar.after');
        go(after && after !== '#/login' ? after : '#/today');
      } catch (ex) {
        err.textContent = ex.message;
        err.classList.remove('hidden');
        btn.disabled = false;
        btn.textContent = t('signIn');
        form.password.select();
      }
    });
  }

  /* ---------- Today ---------- */
  async function viewToday(main, ctx, query, token) {
    const data = await api(`/today?${staffQuery()}`);
    if (stale(token)) return;
    state.meta.today = data.today;
    const s = data.stats;
    const subCalls = [
      s.overdueInList ? t('includingOverdue', { n: s.overdueInList }) : '',
      s.callsLogged ? (s.callsLogged === 1 ? t('callLogged') : t('callsLogged', { n: s.callsLogged })) : '',
    ].filter(Boolean).join(' · ') || ' ';

    main.innerHTML = html`
      <div class="page-head">
        <div><h1>${t('today')}</h1><div class="sub">${fmtDate(data.today, 'full')}</div></div>
        <div class="head-actions">
          ${can('clients.viewAll') ? staffSelect(state.staffFilter) : ''}
          <form class="search" data-search>${icon('search')}<input name="q" placeholder="${t('searchPlaceholder')}" aria-label="${t('searchPlaceholder')}"></form>
          <button class="icon-btn" data-bell title="${t('notifications', { n: s.overdueInstallments })}">${icon('bell')}${s.overdueInstallments ? html`<span class="badge">${num(s.overdueInstallments)}</span>` : ''}</button>
          <a class="btn primary" href="#/clients/new">${icon('plus')} ${t('newClient')}</a>
        </div>
      </div>
      <div class="stats">
        ${statCard(t('todaysCalls'), s.todaysCalls, '', subCalls)}
        ${statCard(t('overdue'), s.overdueInstallments, 'red', t('unpaidInstallments'))}
        ${statCard(t('renewals30'), s.renewals30, 'amber', t('oneYearPolicies'))}
        ${statCard(t('milestones'), s.milestones30, 'green', t('milestonesSub'))}
      </div>
      <section class="card">
        <div class="card-head">
          <h2>${t('todaysCalls')}</h2>
          <div class="filters" role="tablist">
            ${[['all', 'filterAll'], ['overdue', 'filterOverdue'], ['due', 'filterDue'], ['renewal', 'filterRenewal'], ['milestone', 'filterMilestones']].map(([k, l]) => html`<button class="pill ${state.todayFilter === k ? 'on' : ''}" data-filter="${k}">${t(l)}</button>`)}
          </div>
        </div>
        <ul class="rows" data-rows></ul>
      </section>`.value;

    const rowsEl = main.querySelector('[data-rows]');
    const drawRows = () => {
      const items = data.items.filter((i) => matchesFilter(i, state.todayFilter, data.today));
      rowsEl.innerHTML = items.length
        ? items.map((i) => followUpRow(i, data.today, { showStaff: can('clients.viewAll') && !state.staffFilter, now: data.now }).value).join('')
        : html`<li class="empty">${data.items.length ? t('nothingInFilter') : t('nothingToday')}</li>`.value;
    };
    drawRows();

    main.querySelectorAll('[data-filter]').forEach((b) => b.addEventListener('click', () => {
      state.todayFilter = b.dataset.filter;
      main.querySelectorAll('[data-filter]').forEach((x) => x.classList.toggle('on', x === b));
      drawRows();
    }));
    main.querySelector('[data-bell]').addEventListener('click', () => {
      state.todayFilter = 'overdue';
      main.querySelectorAll('[data-filter]').forEach((x) => x.classList.toggle('on', x.dataset.filter === 'overdue'));
      drawRows();
    });
    main.querySelector('[data-search]').addEventListener('submit', (e) => {
      e.preventDefault();
      const q = e.target.q.value.trim();
      go(`#/clients${q ? `?q=${encodeURIComponent(q)}` : ''}`);
    });
    const sel = main.querySelector('.staff-select');
    if (sel) sel.addEventListener('change', () => { state.staffFilter = sel.value; localStorage.setItem('yaadavar.staff', sel.value); render(); });
    rowsEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-log]');
      if (!btn) return;
      const item = data.items.find((i) => String(i.id) === btn.dataset.log);
      openLogCall({
        item,
        onSaved: () => {
          const li = btn.closest('.row');
          li.classList.add('leaving');
          setTimeout(() => render(), 260);
          if (window.Alerts) window.Alerts.refresh();
        },
        onStale: () => render(),
      });
    });
  }

  function statCard(label, value, tone, sub) {
    return html`<div class="card stat"><div class="stat-label">${label}</div><div class="stat-value ${tone}">${num(value)}</div><div class="stat-sub">${sub}</div></div>`;
  }

  function matchesFilter(i, f, todayIso) {
    if (f === 'all') return true;
    const overdue = i.category === 'overdue' || (i.category === 'due' && i.eventDate < todayIso);
    if (f === 'overdue') return overdue;
    if (f === 'due') return !overdue && (i.category === 'due' || i.category === 'callback');
    if (f === 'renewal') return i.category === 'renewal';
    if (f === 'milestone') return i.category === 'milestone';
    return true;
  }

  function followUpRow(i, todayIso, { showStaff = false, canLog = true, now = '' } = {}) {
    const c = eventChip(i, todayIso);
    const timed = i.dueTime && i.dueDate === todayIso;
    const timeChip = timed ? html`<span class="chip ${now && i.dueTime <= now ? 'red' : 'blue'}" title="${t('callbackAt')}">${icon('clock', 'ic12')} ${num(i.dueTime)}</span>` : '';
    const p = i.policy;
    let desc = describe(i);
    if (p && p.policyType === 'yearly' && i.installmentNo && p.installmentsTotal) desc = t('descInstallmentNo', { no: i.installmentNo, total: p.installmentsTotal });
    return html`<li class="row">
      <div class="avatar">${initials(i.client.firstName, i.client.lastName)}</div>
      <div class="row-main">
        <div class="row-name"><a href="#/clients/${i.client.id}">${i.client.firstName} ${i.client.lastName}</a>${i.client.wrongNumber ? chip(t('wrongNumber'), 'red') : ''}${timeChip}</div>
        <div class="row-meta">${productChip(p)}<span>${desc}</span>${showStaff && i.assignedTo ? html`<span>· ${i.assignedTo.name}</span>` : ''}</div>
      </div>
      <div class="row-side">
        ${chip(c.text, c.tone)}
        <span class="phone ltr">${fmtPhone(i.client.mobile)}</span>
        ${canLog ? html`<button class="btn sm" data-log="${i.id}">${icon('phone')} ${t('logCall')}</button>` : ''}
      </div>
    </li>`;
  }

  /* ---------- Log call dialog ---------- */
  function outcomeLabel(key, ctx) {
    if (ctx === 'renewal' && (key === 'answered_will_pay' || key === 'already_paid')) return t(`outcome_${key}_renewal`);
    if ((ctx === 'milestone' || ctx === 'callback') && key === 'answered_will_pay') return t('outcome_answered_will_pay_milestone');
    return t(`outcome_${key}`);
  }

  /**
   * opts.item: a follow-up from the Today/Calendar list; or opts.client + opts.policies (from the profile,
   * where the client's earliest due follow-up, if any, is passed as opts.item).
   */
  function openLogCall(opts) {
    const item = opts.item || null;
    const client = item ? item.client : opts.client;
    const policies = opts.policies || [];
    const ctx = item ? item.category : null;
    const outcomes = state.meta.outcomes.filter((o) => !(ctx === 'milestone' && o.key === 'already_paid'));
    const todayIso = today();
    let outcome = null;
    let next = null; // ISO or null
    let nextTouched = false;
    const name = `${client.firstName} ${client.lastName}`;
    const c = item ? eventChip(item, todayIso) : null;
    const p = item && item.policy;
    const detail = [p ? t(`product_${p.product}`) : '', p ? `${t('policyNumber')} ${num(p.policyNumber)}` : '', fmtPhone(client.mobile)].filter(Boolean).join(I18n.lang === 'fa' ? '، ' : ', ');

    const m = openModal(html`
      <form novalidate>
        <div class="modal-head">
          <div><h2>${t('logCallTitle')}</h2><div class="sub">${t('logCallSub')}</div></div>
          <button type="button" class="icon-btn plain" data-close aria-label="${t('cancel')}">${icon('x')}</button>
        </div>
        <div class="modal-body">
          <div class="client-box"><div><div class="n">${name}</div><div class="d">${detail}</div>${item ? html`<div class="d">${describe(item)}</div>` : ''}</div>${c ? chip(c.text, c.tone) : ''}</div>
          ${!item && policies.length ? html`<div class="label">${t('choosePolicy')}</div>
            <div class="field"><select name="policyId"><option value="">${t('noPolicy')}</option>${policies.map((pp) => html`<option value="${pp.id}">${t(`product_${pp.product}`)} · ${num(pp.policyNumber)}</option>`)}</select></div>` : ''}
          <div class="label">${t('callOutcome')}</div>
          <div class="filters" data-outcomes>${outcomes.map((o) => html`<button type="button" class="pill" data-outcome="${o.key}">${outcomeLabel(o.key, ctx)}</button>`)}</div>
          <div class="label">${t('note')}</div>
          <div class="field"><textarea name="note" maxlength="2000" placeholder="${t('notePlaceholder')}"></textarea></div>
          <div class="label">${t('nextFollowUp')}</div>
          <div class="next-row">
            <button type="button" class="pill" data-next="1">${t('tomorrow')}</button>
            <button type="button" class="pill" data-next="3">${t('in3days')}</button>
            <button type="button" class="pill" data-next="7">${t('inAWeek')}</button>
            <button type="button" class="pill" data-next="none">${t('noFollowUp')}</button>
            ${dateInput('nextDate', '')}
          </div>
          <div class="time-row" data-time-row>
            <label for="lc-time">${t('atTime')}</label>
            <input type="time" id="lc-time" name="nextTime" step="300" dir="ltr">
            <span class="muted small">${t('atTimeHint')}</span>
          </div>
          <div data-info></div>
          <div class="form-error hidden" data-error style="margin-top:12px"></div>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn" data-close>${t('cancel')}</button>
          <button type="submit" class="btn primary" data-save>${t('saveCall')}</button>
        </div>
      </form>`.value);

    const form = m.el.querySelector('form');
    const dateEl = form.querySelector('input[name=nextDate]');
    const infoEl = form.querySelector('[data-info]');
    const errEl = form.querySelector('[data-error]');

    const refresh = () => {
      form.querySelectorAll('[data-outcome]').forEach((b) => b.classList.toggle('on', b.dataset.outcome === outcome));
      const stop = outcome === 'wants_to_stop';
      form.querySelectorAll('[data-next]').forEach((b) => {
        const v = b.dataset.next;
        const iso = v === 'none' ? null : Jalali.addDays(todayIso, Number(v));
        b.classList.toggle('on', v === 'none' ? next === null && outcome !== null : iso === next);
        b.disabled = stop && v !== 'none';
      });
      dateEl.disabled = stop;
      form.querySelector('[data-time-row]').classList.toggle('hidden', !next);
      if ((dateEl.dataset.iso || null) !== next) setDate(dateEl, next || '');
      let info = '';
      let warn = false;
      if (outcome === 'wants_to_stop') { info = t('stopInfo'); warn = true; } else if (outcome === 'wrong_number') { info = t('wrongInfo'); warn = true; }
      const extra = outcome === 'already_paid' ? (ctx === 'renewal' ? t('renewedInfo') : t('paidInfo')) : '';
      const nextText = next ? t('nextInfo', { date: fmtDate(next, 'weekday') }) : (outcome ? t('noNextInfo') : '');
      const text = [info, extra, outcome === 'wants_to_stop' ? '' : nextText].filter(Boolean).join(' ');
      infoEl.innerHTML = text ? html`<div class="info ${warn ? 'warn' : ''}">${icon('info')}<span>${text}</span></div>`.value : '';
    };

    form.querySelector('[data-outcomes]').addEventListener('click', (e) => {
      const b = e.target.closest('[data-outcome]');
      if (!b) return;
      outcome = b.dataset.outcome;
      errEl.classList.add('hidden');
      if (!nextTouched || outcome === 'wants_to_stop') {
        const d = state.meta.outcomes.find((o) => o.key === outcome).defaultNextDays;
        next = d === null || d === undefined ? null : Jalali.addDays(todayIso, d);
      }
      refresh();
    });
    form.querySelectorAll('[data-next]').forEach((b) => b.addEventListener('click', () => {
      nextTouched = true;
      next = b.dataset.next === 'none' ? null : Jalali.addDays(todayIso, Number(b.dataset.next));
      refresh();
    }));
    dateEl.addEventListener('change', () => {
      const iso = dateValue(dateEl);
      if (iso === null) return;
      nextTouched = true;
      next = iso || null;
      if (next && next < todayIso) next = todayIso;
      refresh();
    });
    refresh();

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!outcome) {
        errEl.textContent = t('chooseOutcome');
        errEl.classList.remove('hidden');
        return;
      }
      const typed = dateValue(dateEl);
      if (typed === null) { errEl.textContent = t('err_invalidDate'); errEl.classList.remove('hidden'); return; }
      const nextFinal = outcome === 'wants_to_stop' ? null : (typed || next || null);
      const dateErr = Rules.checks.nextDate(nextFinal, todayIso);
      if (dateErr) { errEl.textContent = t(`err_${dateErr}`); errEl.classList.remove('hidden'); return; }
      const timeVal = nextFinal ? Jalali.toEnDigits(form.nextTime.value || '') : '';
      if (Rules.checks.time(timeVal)) { errEl.textContent = t('err_invalidTime'); errEl.classList.remove('hidden'); return; }
      const btn = form.querySelector('[data-save]');
      btn.disabled = true;
      btn.textContent = t('saving');
      try {
        const policySel = form.querySelector('select[name=policyId]');
        const res = await api(`/clients/${client.id}/calls`, {
          method: 'POST',
          body: {
            followUpId: item ? item.id : undefined,
            policyId: policySel && policySel.value ? policySel.value : undefined,
            outcome,
            note: form.note.value,
            nextDate: nextFinal,
            nextTime: timeVal || undefined,
          },
        });
        m.close();
        toast(res.nextFollowUp
          ? t('callSaved', { name, date: `${fmtDate(res.nextFollowUp.dueDate, 'weekday')}${timeVal ? ` ${num(timeVal)}` : ''}` })
          : t('callSavedNoNext', { name }));
        if (opts.onSaved) opts.onSaved(res);
      } catch (ex) {
        // Someone else already handled it, or it was moved to a colleague: refresh the list.
        if (ex instanceof ApiError && (ex.code === 'alreadyHandled' || ex.code === 'followUpNotYours' || ex.code === 'followUpNotFound')) {
          m.close();
          toast(ex.message, { error: true });
          if (opts.onStale) opts.onStale(); else render();
          return;
        }
        const fieldCode = ex.fields && (ex.fields.nextDate || ex.fields.nextTime);
        errEl.textContent = fieldCode && t(`err_${fieldCode}`) !== `err_${fieldCode}` ? t(`err_${fieldCode}`) : ex.message;
        errEl.classList.remove('hidden');
        btn.disabled = false;
        btn.textContent = t('saveCall');
      }
    });
  }

  /* ---------- Clients list ---------- */
  async function viewClients(main, ctx, query, token) {
    const type = ['life_ati', 'yearly'].includes(query.type) ? query.type : '';
    let q = query.q || '';
    let page = 1;
    main.innerHTML = html`
      <div class="page-head">
        <div><h1>${t('clients')}</h1><div class="sub" data-summary>&nbsp;</div></div>
        <div class="head-actions">
          <form class="search" data-search>${icon('search')}<input name="q" value="${q}" placeholder="${t('searchPlaceholder')}" aria-label="${t('searchPlaceholder')}"></form>
          <a class="btn primary" href="#/clients/new">${icon('plus')} ${t('newClient')}</a>
        </div>
      </div>
      <section class="card">
        <div class="card-head">
          <div class="filters" style="align-items:center">
            <span class="muted small" style="display:inline-flex;gap:5px;align-items:center;margin-inline-end:6px">${raw(icon('filter').value.replace('<svg', '<svg style="width:14px;height:14px"'))}${t('insuranceType')}</span>
            <span data-type-pills></span>
            ${can('clients.viewAll') ? staffSelect(state.staffFilter) : ''}
          </div>
          <span class="muted small" data-showing></span>
        </div>
        <div class="table-wrap"><table class="table">
          <thead><tr><th>${t('colClient')}</th><th>${t('colPolicies')}</th><th>${t('colNextEvent')}</th><th>${t('colLastCall')}</th>${isManager() ? html`<th>${t('assignedTo')}</th>` : ''}<th></th></tr></thead>
          <tbody data-body><tr><td colspan="6"><div class="spinner"></div></td></tr></tbody>
        </table></div>
        <div style="text-align:center;padding:12px" class="hidden" data-more><button class="btn sm">${t('loadMore')}</button></div>
      </section>`.value;

    const body = main.querySelector('[data-body]');
    let rows = [];
    const load = async (append = false) => {
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      if (type) params.set('type', type);
      if (can('clients.viewAll') && state.staffFilter) params.set('staff', state.staffFilter);
      params.set('page', page);
      const data = await api(`/clients?${params}`);
      if (stale(token)) return;
      rows = append ? rows.concat(data.clients) : data.clients;
      main.querySelector('[data-summary]').textContent = t('clientsSummary', { c: data.counts.all, p: data.policyTotal });
      main.querySelector('[data-showing]').textContent = t('showing', { n: data.total });
      const pills = [['', t('filterAll'), data.counts.all], ['life_ati', t('typeLife'), data.counts.life_ati], ['yearly', t('typeYearly'), data.counts.yearly]];
      main.querySelector('[data-type-pills]').innerHTML = pills.map(([k, l, n]) => html`<a class="pill ${type === k ? 'on' : ''}" style="text-decoration:none;display:inline-block;margin-inline-end:6px" href="#/clients?${new URLSearchParams({ ...(q ? { q } : {}), ...(k ? { type: k } : {}) })}">${l} (${num(n)})</a>`.value).join('');
      body.innerHTML = rows.length ? rows.map((c) => clientRow(c, data).value).join('')
        : html`<tr><td colspan="6"><div class="empty">${t('noClients')}</div></td></tr>`.value;
      main.querySelector('[data-more]').classList.toggle('hidden', rows.length >= data.total);
    };
    const clientRow = (c) => {
      let next = html`<span class="muted">—</span>`;
      if (c.nextEvent) {
        const ch = eventChip(c.nextEvent, today());
        const pol = c.policies.find((p) => String(p.id) === String(c.nextEvent.policy));
        const label = shortEventLabel(c.nextEvent, pol, ch);
        next = chip(label, ch.tone);
      }
      return html`<tr class="clickable" data-id="${c.id}">
        <td><div class="client-cell"><div class="avatar">${initials(c.firstName, c.lastName)}</div><div><div style="font-weight:600">${c.firstName} ${c.lastName}</div><div class="muted small ltr">${fmtPhone(c.mobile)}</div></div></div></td>
        <td><div class="chips">${c.policies.map((p) => (p.policyType === 'life_ati' ? chip(t('typeLife'), 'blue') : chip(t(`product_${p.product}`))))}</div></td>
        <td>${next}${c.doNotCall ? html` ${chip(t('doNotCall'), 'red')}` : ''}</td>
        <td class="muted">${c.lastCall ? fmtDate(c.lastCall, 'short') : t('noCallsYet')}</td>
        ${isManager() ? html`<td class="muted">${c.assignedTo ? c.assignedTo.name : ''}</td>` : ''}
        <td style="text-align:end"><a href="#/clients/${c.id}" style="font-weight:600">${t('open')}</a></td>
      </tr>`;
    };
    body.addEventListener('click', (e) => {
      const tr = e.target.closest('tr[data-id]');
      if (tr && !e.target.closest('a')) go(`#/clients/${tr.dataset.id}`);
    });
    let timer = null;
    const input = main.querySelector('[data-search] input');
    input.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        q = input.value.trim();
        page = 1;
        const qs = new URLSearchParams({ ...(q ? { q } : {}), ...(type ? { type } : {}) }).toString();
        const nextHash = `#/clients${qs ? `?${qs}` : ''}`;
        history.replaceState(null, '', nextHash);
        lastHash = nextHash;
        lastOrigin = nextHash;
        load();
      }, 250);
    });
    main.querySelector('[data-search]').addEventListener('submit', (e) => e.preventDefault());
    main.querySelector('[data-more] button').addEventListener('click', () => { page += 1; load(true); });
    const sel = main.querySelector('.staff-select');
    if (sel) sel.addEventListener('change', () => { state.staffFilter = sel.value; localStorage.setItem('yaadavar.staff', sel.value); page = 1; load(); });
    if (q) { input.focus(); input.setSelectionRange(q.length, q.length); }
    await load();
  }

  /** "Aban installment, 2 days overdue", "Renewal, 30 Azar" – compact label for list cells. */
  function shortEventLabel(ev, policy, ch) {
    const month = ev.eventDate ? monthName(ev.eventDate) : '';
    const sep = I18n.lang === 'fa' ? '، ' : ', ';
    if (ev.category === 'overdue' || ev.category === 'due') return `${t('instOfMonth', { month })}${sep}${ch.text}`;
    if (ev.category === 'renewal') return `${t('ctx_renewal')}${sep}${fmtDate(ev.eventDate, 'short')}`;
    if (ev.category === 'milestone') return ch.text;
    return `${t('ctx_callback')}${sep}${fmtDate(ev.dueDate, 'short')}`;
  }

  /* ---------- Client profile ---------- */
  async function viewProfile(main, { params }, query, token) {
    const id = params[0];
    const data = await api(`/clients/${id}`);
    if (stale(token)) return;
    const { client, policies, followUps, calls } = data;
    const todayIso = data.today;
    const dueNow = followUps.filter((f) => f.dueDate <= todayIso);
    // Missed-installment reminders ahead are contingent (only if unpaid), so they are not listed as upcoming.
    const upcoming = followUps.slice(1).filter((f) => !(f.category === 'overdue' && f.source === 'rule' && f.dueDate > todayIso));
    const joinedYear = Jalali.format(UI.dayOf(client.createdAt), 'year', I18n.lang);
    const line = [
      t('clientSince', { year: joinedYear }),
      fmtPhone(client.mobile),
      client.nationalId ? t('nationalIdShort', { id: client.nationalId }) : '',
      client.birthDate ? t('born', { date: fmtDate(client.birthDate) }) : '',
      txt(client.city),
    ].filter(Boolean).join(I18n.lang === 'fa' ? '، ' : ', ');

    main.innerHTML = html`
      <a class="back-link" href="${lastOrigin || '#/clients'}" data-back>${icon('arrowLeft', 'flip')} ${t('back')}</a>
      <section class="card profile-head">
        <div class="avatar lg">${initials(client.firstName, client.lastName)}</div>
        <div class="pinfo">
          <div class="profile-name">${client.firstName} ${client.lastName}</div>
          <div class="profile-line">${line}</div>
          <div class="chips">
            ${chip(policies.length === 1 ? t('onePolicy') : t('nPolicies', { n: policies.length }))}
            ${dueNow.length ? chip(t('followUpToday'), 'red') : ''}
            ${client.doNotCall ? chip(t('doNotCall'), 'red') : ''}
            ${client.wrongNumber ? chip(t('wrongNumber'), 'amber') : ''}
            ${client.assignedTo ? chip(`${t('assignedTo')}: ${client.assignedTo.name}`, 'outline') : ''}
          </div>
        </div>
        <div class="head-actions">
          <button class="btn primary" data-log ${client.doNotCall ? raw('disabled') : ''}>${icon('phone')} ${t('logCall')}</button>
          ${client.canEdit ? html`<a class="btn" href="#/clients/${client.id}/policies/new">${icon('plus')} ${t('addPolicy')}</a>
          <a class="btn" href="#/clients/${client.id}/edit">${icon('edit')} ${t('edit')}</a>` : html`<span class="chip outline" title="${t('viewOnlyHint')}">${icon('lock', 'ic12')} ${t('viewOnly')}</span>`}
        </div>
      </section>
      <div class="grid-2">
        <div>
          <div class="section-title">${t('policies')}</div>
          <div class="stack" data-policies>
            ${policies.length ? policies.map((p) => policyCard(p, todayIso)) : html`<div class="card empty">${t('noPolicies')}</div>`}
          </div>
        </div>
        <div>
          <div class="section-title">${t('followUps')}</div>
          <div class="stack">
            ${followUps.length ? nextFollowUpBox(followUps[0], policies, todayIso) : html`<div class="card empty">${t('noFollowUps')}</div>`}
            ${upcoming.length ? html`<div class="card list-card">${upcoming.slice(0, 5).map((f) => {
              const ch = eventChip(f, todayIso);
              const pol = policies.find((p) => String(p.id) === String(f.policy));
              return html`<div class="item"><div class="item-top">${chip(ch.text, ch.tone)}<span>${fmtDate(f.dueDate, 'weekday')}</span></div><div class="item-text">${pol ? `${t(`product_${pol.product}`)} · ` : ''}${describe(f)}</div></div>`;
            })}</div>` : ''}
            <div class="section-title" style="margin:6px 0 0">${t('callHistory')}</div>
            ${calls.length ? html`<div class="card list-card">${calls.map((c) => callItem(c))}</div>` : html`<div class="card empty">${t('noCallsYet')}</div>`}
          </div>
        </div>
      </div>`.value;

    const logBtn = main.querySelector('[data-log]');
    logBtn.addEventListener('click', () => {
      const first = dueNow.find((f) => f.mine);
      const item = first ? {
        ...first,
        client: { id: client.id, firstName: client.firstName, lastName: client.lastName, mobile: client.mobile },
        policy: policies.find((p) => String(p.id) === String(first.policy)),
      } : null;
      openLogCall({ item, client, policies, onSaved: () => { render(); if (window.Alerts) window.Alerts.refresh(); }, onStale: () => render() });
    });
    main.querySelector('[data-policies]').addEventListener('click', async (e) => {
      const seg = e.target.closest('[data-inst]');
      if (seg) {
        const pol = policies.find((p) => String(p.id) === seg.dataset.policy);
        const inst = pol.installments.find((i) => i.no === Number(seg.dataset.inst));
        const ok = await confirmDialog(t(inst.paid ? 'toggleUnpaid' : 'togglePaid', { no: inst.no, date: fmtDate(inst.dueDate) }));
        if (!ok) return;
        try {
          await api(`/policies/${pol.id}/installments/${inst.no}`, { method: 'POST', body: { paid: !inst.paid } });
          toast(t('saved'));
          render();
        } catch (ex) { toast(ex.message, { error: true }); }
        return;
      }
      const renew = e.target.closest('[data-renew]');
      if (renew) {
        const pol = policies.find((p) => String(p.id) === renew.dataset.renew);
        const to = Jalali.addYears(pol.endDate, 1);
        const values = await confirmDialog(t('renewTitle'), {
          okLabel: t('renew'),
          extra: html`<p class="muted" style="margin-top:0">${t('renewText', { from: fmtDate(pol.endDate), to: fmtDate(to) })}</p>
            ${field(t('newPremium'), html`<input name="premium" inputmode="numeric" value="${pol.premium || ''}">`)}
            <div style="height:10px"></div>
            ${field(t('newPolicyNumber'), html`<input name="policyNumber" dir="ltr">`)}`.value,
        });
        if (!values) return;
        try {
          const res = await api(`/policies/${pol.id}/renew`, { method: 'POST', body: { premium: Jalali.toEnDigits(values.premium).replace(/[,\s]/g, '') || undefined, policyNumber: values.policyNumber.trim() || undefined } });
          toast(t('renewed', { date: fmtDate(res.policy.endDate) }));
          render();
        } catch (ex) { toast(ex.message, { error: true }); }
      }
    });
  }

  function policyCard(p, todayIso) {
    if (p.policyType === 'life_ati') return lifeCard(p, todayIso);
    return yearlyCard(p, todayIso);
  }

  function lifeCard(p, todayIso) {
    const insts = p.installments || [];
    const overdue = insts.filter((i) => !i.paid && i.dueDate < todayIso);
    const nextUnpaid = insts.find((i) => !i.paid) || insts[insts.length - 1];
    const status = p.status !== 'active' ? chip(t(p.status), '')
      : overdue.length ? chip(t('installmentOverdue', { month: monthName(overdue[0].dueDate) }), 'red') : chip(t('active'), 'green');
    const curYear = Jalali.fromISO(todayIso).jy;
    let year = curYear;
    let shown = insts.filter((i) => Jalali.fromISO(i.dueDate).jy === year);
    if (!shown.length && insts.length) {
      year = Jalali.fromISO((nextUnpaid || insts[insts.length - 1]).dueDate).jy;
      shown = insts.filter((i) => Jalali.fromISO(i.dueDate).jy === year);
    }
    const cols = `grid-template-columns:repeat(${Math.max(shown.length, 1)},1fr)`;
    const ruleText = rulesFor('life_ati').map((r) => ruleTiming(r)).join(I18n.lang === 'fa' ? '؛ ' : '; ');
    const currentAmount = (insts.find((i) => i.dueDate >= todayIso) || insts[insts.length - 1] || {}).amount;
    return html`<article class="card policy-card">
      <div class="policy-title"><div class="left"><h3>${t('product_life_ati')}</h3>${chip(t('longTerm'), 'blue')}</div>${status}</div>
      <div class="policy-no">${t('policyNumber')} ${num(p.policyNumber)}${I18n.lang === 'fa' ? '،' : ','} ${t(`freq_${p.installmentFrequency}`)}${p.assignedTo ? ` · ${p.assignedTo.name}` : ''}</div>
      <div class="kv">
        <div><div class="k">${t('start')}</div><div class="v">${fmtDate(p.startDate)}</div></div>
        <div><div class="k">${t('installment')}</div><div class="v">${fmtMoney(currentAmount)}</div></div>
        <div><div class="k">${t('yearlyIncrease')}</div><div class="v">${I18n.percent(p.yearlyIncrease || 0)}</div></div>
        <div><div class="k">${t('savingsEnds')}</div><div class="v">${fmtDate(p.endDate, 'month')}</div></div>
      </div>
      ${shown.length ? html`
        <div class="inst-head"><span>${t('monthlyInstallments', { year })}</span>
          <span class="legend"><span><i style="background:#1f9d55"></i>${t('paid')}</span><span><i style="background:#c0392b"></i>${t('overdue')}</span><span><i style="background:#d1d5db"></i>${t('upcomingLegend')}</span></span></div>
        <div class="inst-bar" style="${cols}">${shown.map((i) => {
          const cls = i.paid ? 'paid' : (i.dueDate < todayIso ? 'over' : '');
          const state2 = i.paid ? t('paid') : (i.dueDate < todayIso ? t('overdue') : t('upcomingLegend'));
          return p.canEdit
            ? html`<button class="inst-seg ${cls}" data-inst="${i.no}" data-policy="${p.id}" title="${fmtDate(i.dueDate)} · ${fmtMoney(i.amount)} · ${state2}" aria-label="${fmtDate(i.dueDate)}: ${state2}"></button>`
            : html`<span class="inst-seg ro ${cls}" title="${fmtDate(i.dueDate)} · ${fmtMoney(i.amount)} · ${state2}"></span>`;
        })}</div>
        <div class="inst-nums" style="${cols}">${shown.map((i) => html`<span class="${!i.paid && i.dueDate < todayIso ? 'over' : ''}">${num(Jalali.fromISO(i.dueDate).jm)}</span>`)}</div>` : ''}
      <div class="rule-line">${icon('info')}<span>${t('remindersLife', { text: ruleText })}</span></div>
      ${p.canEdit ? html`<div class="policy-actions"><a class="btn sm" href="#/policies/${p.id}/edit">${icon('edit')} ${t('edit')}</a></div>` : ''}
    </article>`;
  }

  function yearlyCard(p, todayIso) {
    const d = Jalali.diffDays(p.endDate, todayIso);
    let status;
    if (p.status === 'cancelled') status = chip(t('cancelled'));
    else if (p.status === 'expired' || d < 0) status = chip(t('expired'), 'red');
    else if (d <= 30) status = chip(t('chipExpiresIn', { n: d }), 'amber');
    else status = chip(t('active'), 'green');
    const dates = rulesFor('yearly').map((r) => fmtDate(Jalali.addDays(p.endDate, r.offsetDays), 'short')).join(I18n.lang === 'fa' ? '، ' : ', ');
    return html`<article class="card policy-card">
      <div class="policy-title"><div class="left"><h3>${t(`product_${p.product}`)}</h3>${chip(t('oneYear'))}</div>${status}</div>
      <div class="policy-no">${t('policyNumber')} ${num(p.policyNumber)}${p.description ? `, ${txt(p.description)}` : ''}${p.assignedTo ? ` · ${p.assignedTo.name}` : ''}</div>
      <div class="kv">
        <div><div class="k">${t('start')}</div><div class="v">${fmtDate(p.startDate)}</div></div>
        <div><div class="k">${t('expiry')}</div><div class="v">${fmtDate(p.endDate)}</div></div>
        <div><div class="k">${t('payment')}</div><div class="v">${t(`pay_${p.paymentMethod}`)}</div></div>
        <div><div class="k">${t('noClaims')}</div><div class="v">${I18n.percent(p.noClaimsDiscount || 0)}</div></div>
        <div><div class="k">${t('premium')}</div><div class="v">${fmtMoney(p.premium)}</div></div>
      </div>
      <div class="rule-line">${icon('info')}<span>${t('renewalReminders', { text: dates })}</span></div>
      ${p.canEdit ? html`<div class="policy-actions">
        <a class="btn sm" href="#/policies/${p.id}/edit">${icon('edit')} ${t('edit')}</a>
        ${p.status !== 'cancelled' ? html`<button class="btn sm" data-renew="${p.id}">${icon('refresh')} ${t('renew')}</button>` : ''}
      </div>` : ''}
    </article>`;
  }

  function nextFollowUpBox(f, policies, todayIso) {
    const pol = policies.find((p) => String(p.id) === String(f.policy));
    const when = f.dueDate <= todayIso ? t('today') : fmtDate(f.dueDate, 'weekday');
    const rule = f.source === 'rule' ? ruleByKey(f.ruleKey) : null;
    const ruleText = rule ? `${ruleLabel(rule)}: ${ruleTiming(rule)}` : txt(f.note || '');
    return html`<div class="next-box">
      <div class="lbl">${t('nextFollowUpTitle')}</div>
      <div class="what">${when}${f.dueTime ? ` ${num(f.dueTime)}` : ''}${I18n.lang === 'fa' ? '، ' : ', '}${describe({ ...f, note: '' })}</div>
      ${pol ? html`<div class="rule">${t(`product_${pol.product}`)} · ${num(pol.policyNumber)}</div>` : ''}
      ${ruleText ? html`<div class="rule">${rule ? t('rulePrefix', { text: ruleText }) : ruleText}</div>` : ''}
    </div>`;
  }

  const OUTCOME_TONE = { answered_will_pay: 'blue', already_paid: 'green', no_answer: '', call_back_later: 'amber', wrong_number: 'red', wants_to_stop: 'red' };
  function callItem(c) {
    return html`<div class="item">
      <div class="item-top">${chip(outcomeLabel(c.outcome, c.context), OUTCOME_TONE[c.outcome])}<span>${fmtDate(c.callDate, 'short')}${c.staff ? `, ${c.staff.name}` : ''}</span></div>
      <div class="item-text">${txt(c.note) || (c.context ? t(`ctx_${c.context}`) : '')}${c.policy ? html`<span class="muted small"> · ${t(`product_${c.policy.product}`)}</span>` : ''}</div>
      ${c.nextDate ? html`<div class="muted small" style="margin-top:4px">${t('nextFollowUp')}: ${fmtDate(c.nextDate, 'weekday')}</div>` : ''}
    </div>`;
  }

  /* ---------- Client form (new / edit) ---------- */
  async function viewClientForm(main, { params }, query, token) {
    const editId = params[0];
    let client = {};
    if (editId) {
      const data = await api(`/clients/${editId}`);
      if (stale(token)) return;
      client = { ...data.client, assignedTo: data.client.assignedTo && data.client.assignedTo.id };
    }
    const isNew = !editId;
    main.innerHTML = html`
      <a class="back-link" href="${isNew ? '#/today' : `#/clients/${editId}`}">${icon('arrowLeft', 'flip')} ${isNew ? t('backToToday') : t('back')}</a>
      <div class="page-head"><div><h1>${isNew ? t('newClientTitle') : t('editClientTitle')}</h1>${isNew ? html`<div class="sub">${t('newClientSub')}</div>` : ''}</div></div>
      <form class="form-layout" novalidate>
        <div>
          <div class="form-error hidden" data-error></div>
          <section class="card card-body">
            <h2 style="margin-bottom:14px">${t('clientDetails')}</h2>
            <div class="form-grid">
              ${field(t('firstName'), html`<input name="firstName" value="${client.firstName || ''}" required>`, { name: 'firstName' })}
              ${field(t('lastName'), html`<input name="lastName" value="${client.lastName || ''}" required>`, { name: 'lastName' })}
              ${field(t('mobile'), html`<input name="mobile" value="${client.mobile || ''}" inputmode="tel" dir="ltr" placeholder="09…" required>`, { name: 'mobile' })}
              ${field(t('nationalId'), html`<input name="nationalId" value="${client.nationalId || ''}" inputmode="numeric" dir="ltr" maxlength="10">`, { name: 'nationalId' })}
              ${field(t('dateOfBirth'), dateInput('birthDate', client.birthDate), { name: 'birthDate' })}
              ${field(t('city'), html`<input name="city" value="${client.city || ''}">`, { name: 'city' })}
              ${can('clients.reassign') ? field(t('responsibleStaff'), staffSelect(client.assignedTo || state.me.id, { allLabel: '', name: 'assignedTo' }), { name: 'assignedTo' }) : ''}
              ${!isNew ? field(t('flags'), html`<div class="checks"><label><input type="checkbox" name="doNotCall" ${client.doNotCall ? raw('checked') : ''}> ${t('doNotCall')}</label><label><input type="checkbox" name="wrongNumber" ${client.wrongNumber ? raw('checked') : ''}> ${t('wrongNumber')}</label></div>`) : ''}
              ${field(t('notes'), html`<textarea name="notes">${client.notes || ''}</textarea>`, { name: 'notes', span: 3 })}
            </div>
          </section>
          ${isNew ? html`<section class="card card-body" style="margin-top:14px" data-policy-section>${policyFields({ policyType: 'yearly', product: 'car_third_party', paymentMethod: 'cash' })}</section>` : ''}
          <div class="form-actions">
            <a class="btn" href="${isNew ? '#/today' : `#/clients/${editId}`}">${t('cancel')}</a>
            <button class="btn primary" type="submit">${isNew ? t('saveAndCreate') : t('saveChanges')}</button>
          </div>
        </div>
        ${isNew ? html`<aside class="preview" data-preview></aside>` : html`<div></div>`}
      </form>`.value;

    const form = main.querySelector('form');
    if (isNew) bindPolicyFields(form, { withBirthday: true });
    bindLiveValidation(form);
    watchDirty(form);
    form.firstName.focus();

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = form.querySelector('[data-error]');
      errBox.classList.add('hidden');
      const body = readClient(form);
      const clientErrors = checkClient(body);
      let policy;
      if (isNew) {
        policy = readPolicy(form);
        Object.entries(policy.__errors).forEach(([k, v]) => { clientErrors[`policy.${k}`] = v; });
        delete policy.__errors;
        body.policy = policy;
      }
      if (Object.keys(clientErrors).length) {
        showErrorsSplit(form, clientErrors);
        errBox.textContent = t('api_checkFields');
        errBox.classList.remove('hidden');
        return;
      }
      const btn = form.querySelector('button[type=submit]');
      btn.disabled = true;
      try {
        clearDirty();
        if (isNew) {
          const res = await api('/clients', { method: 'POST', body });
          toast(t('clientCreated', { n: res.followUpsCreated }));
          go(`#/clients/${res.client.id}`);
        } else {
          await api(`/clients/${editId}`, { method: 'PUT', body });
          toast(t('saved'));
          go(`#/clients/${editId}`);
        }
      } catch (ex) {
        btn.disabled = false;
        dirtyForm = form;
        showApiError(form, ex);
      }
    });
  }

  /* Same rules as the server (shared/rules.js), checked before sending. */
  function checkClient(body) {
    const e = {};
    const set = (k, code) => { if (code) e[k] = code; };
    set('firstName', Rules.checks.name(body.firstName));
    set('lastName', Rules.checks.name(body.lastName));
    set('mobile', Rules.checks.mobile(body.mobile));
    set('nationalId', Rules.checks.nationalId(body.nationalId));
    if (body.birthDate === null) e.birthDate = 'invalidDate';
    else set('birthDate', Rules.checks.birthDate(body.birthDate, today()));
    return e;
  }

  /** Show a field's error as soon as the user leaves it, and clear it once it is fixed. */
  function bindLiveValidation(form) {
    const rules = {
      firstName: (v) => Rules.checks.name(v),
      lastName: (v) => Rules.checks.name(v),
      mobile: (v) => Rules.checks.mobile(v),
      nationalId: (v) => Rules.checks.nationalId(v),
      policyNumber: (v) => Rules.checks.policyNumber(v),
      premium: (v) => Rules.checks.amount(v),
      noClaimsDiscount: (v) => Rules.checks.percent(v),
      installmentAmount: (v) => Rules.checks.amount(v, { required: true }),
      yearlyIncrease: (v) => Rules.checks.percent(v),
    };
    const check = (el, onlyClear) => {
      const fn = rules[el.name];
      const fieldEl = el.closest('.field');
      if (!fn || !fieldEl || fieldEl.classList.contains('hidden')) return;
      const code = fn(el.value);
      if (onlyClear && code) return;
      UI.setFieldError(fieldEl, code ? t(`err_${code}`) : '');
    };
    form.addEventListener('focusout', (e) => { if (e.target.name && e.target.value !== '') check(e.target, false); });
    form.addEventListener('input', (e) => { if (e.target.closest && e.target.closest('.field.invalid')) check(e.target, true); });
  }

  function readClient(form) {
    const v = (n) => (form.elements[n] ? form.elements[n].value.trim() : undefined);
    const body = {
      firstName: v('firstName'), lastName: v('lastName'), mobile: v('mobile'), nationalId: v('nationalId'),
      birthDate: dateValue(form.querySelector('input[name=birthDate]')), city: v('city'), notes: v('notes'),
    };
    if (body.birthDate === '') body.birthDate = undefined;
    if (form.elements.assignedTo) body.assignedTo = v('assignedTo');
    if (form.elements.doNotCall) body.doNotCall = form.elements.doNotCall.checked;
    if (form.elements.wrongNumber) body.wrongNumber = form.elements.wrongNumber.checked;
    return body;
  }

  function showErrorsSplit(form, fields) {
    const clientFields = {};
    const policyFields2 = {};
    Object.entries(fields || {}).forEach(([k, v]) => {
      if (k.startsWith('policy.')) policyFields2[k.slice(7)] = v; else clientFields[k] = v;
    });
    form.querySelectorAll('.field.invalid').forEach((f) => UI.setFieldError(f, ''));
    const ps = form.querySelector('[data-policy-section]');
    const mainPart = form;
    if (ps) {
      showFieldErrors(ps, policyFields2);
      // client fields live outside the policy section
      Object.entries(clientFields).forEach(([k, code]) => {
        const f = [...mainPart.querySelectorAll(`.field[data-field="${CSS.escape(k)}"]`)].find((x) => !x.closest('[data-policy-section]'));
        if (f) UI.setFieldError(f, t(`err_${code}`) !== `err_${code}` ? t(`err_${code}`) : t('err_invalid'));
      });
      const first = form.querySelector('.field.invalid');
      if (first) first.scrollIntoView({ block: 'center', behavior: 'smooth' });
    } else {
      showFieldErrors(form, clientFields);
    }
  }

  function showApiError(form, ex) {
    const errBox = form.querySelector('[data-error]');
    if (ex instanceof ApiError && ex.fields && Object.keys(ex.fields).length) {
      showErrorsSplit(form, ex.fields);
    }
    if (ex instanceof ApiError && ex.status === 0) ex.message = t('errNetworkSaved');
    errBox.innerHTML = html`${ex.message}${ex.fields && ex.fields.clientId ? html` · <a href="#/clients/${ex.fields.clientId}">${t('openExisting')}</a>` : ''}`.value;
    errBox.classList.remove('hidden');
    errBox.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  /* ---------- Policy fields (shared by New client, Add policy, Edit policy) ---------- */
  function policyFields(p, { lockType = false } = {}) {
    const type = p.policyType || 'yearly';
    const products = state.meta.products.yearly;
    return html`
      <h2 style="margin-bottom:12px">${t('policy')}</h2>
      <div class="field" data-field="policyType"><label>${t('policyType')}</label>
        <div class="filters">
          <button type="button" class="pill ${type === 'yearly' ? 'on' : ''}" data-type="yearly" ${lockType && type !== 'yearly' ? raw('disabled') : ''}>${t('yearlyTypeLong')}</button>
          <button type="button" class="pill ${type === 'life_ati' ? 'on' : ''}" data-type="life_ati" ${lockType && type !== 'life_ati' ? raw('disabled') : ''}>${t('typeLife')}</button>
        </div>
        <input type="hidden" name="policyType" value="${type}"><div class="err"></div>
      </div>
      <div class="form-grid" style="margin-top:12px">
        ${field(t('product'), html`<select name="product">${products.map((k) => html`<option value="${k}" ${p.product === k ? raw('selected') : ''}>${t(`product_${k}`)}</option>`)}</select>`, { name: 'product' })}
        ${field(t('policyNumber'), html`<input name="policyNumber" value="${p.policyNumber || ''}" dir="ltr" required>`, { name: 'policyNumber' })}
        ${field(t('paymentMethod'), html`<select name="paymentMethod">${['cash', 'installments', 'cheque'].map((k) => html`<option value="${k}" ${p.paymentMethod === k ? raw('selected') : ''}>${t(`pay_${k}`)}</option>`)}</select>`, { name: 'paymentMethod' })}
        ${field(t('startDate'), dateInput('startDate', p.startDate), { name: 'startDate' })}
        ${field(type === 'life_ati' ? t('savingsEndDate') : t('expiryDate'), dateInput('endDate', p.endDate), { name: 'endDate' })}
        ${field(t('premiumRials'), html`<input name="premium" value="${p.premium ?? ''}" inputmode="numeric" dir="ltr">`, { name: 'premium' })}
        ${field(t('noClaimsPct'), html`<input name="noClaimsDiscount" value="${p.noClaimsDiscount ?? ''}" inputmode="numeric" dir="ltr">`, { name: 'noClaimsDiscount' })}
        ${field(t('descriptionField'), html`<input name="description" value="${p.description || ''}">`, { name: 'description', span: 2 })}
        ${field(t('installmentAmount'), html`<input name="installmentAmount" value="${p.installmentAmount ?? ''}" inputmode="numeric" dir="ltr">`, { name: 'installmentAmount' })}
        ${field(t('frequency'), html`<select name="installmentFrequency">${state.meta.frequencies.map((k) => html`<option value="${k}" ${(p.installmentFrequency || 'monthly') === k ? raw('selected') : ''}>${t(`freq_${k}`)}</option>`)}</select>`, { name: 'installmentFrequency' })}
        ${field(t('yearlyIncreasePct'), html`<input name="yearlyIncrease" value="${p.yearlyIncrease ?? 15}" inputmode="numeric" dir="ltr">`, { name: 'yearlyIncrease' })}
      </div>`;
  }

  const YEARLY_ONLY = ['product', 'paymentMethod', 'premium', 'noClaimsDiscount', 'description'];
  const LIFE_ONLY = ['installmentAmount', 'installmentFrequency', 'yearlyIncrease'];

  function bindPolicyFields(form, { withBirthday = false } = {}) {
    const section = form.querySelector('[data-policy-section]');
    const typeInput = section.querySelector('input[name=policyType]');
    const start = section.querySelector('input[name=startDate]');
    const end = section.querySelector('input[name=endDate]');
    let endAuto = !dateValue(end);

    const applyType = () => {
      const life = typeInput.value === 'life_ati';
      YEARLY_ONLY.forEach((n) => section.querySelector(`.field[data-field="${n}"]`).classList.toggle('hidden', life));
      LIFE_ONLY.forEach((n) => section.querySelector(`.field[data-field="${n}"]`).classList.toggle('hidden', !life));
      section.querySelector('.field[data-field="endDate"] label').textContent = life ? t('savingsEndDate') : t('expiryDate');
      section.querySelectorAll('[data-type]').forEach((b) => b.classList.toggle('on', b.dataset.type === typeInput.value));
    };
    const autoEnd = () => {
      const s = dateValue(start);
      if (s && endAuto) {
        setDate(end, Jalali.addYears(s, typeInput.value === 'life_ati' ? 20 : 1));
        endAuto = true;
      }
    };
    section.querySelectorAll('[data-type]').forEach((b) => b.addEventListener('click', () => {
      if (b.disabled) return;
      typeInput.value = b.dataset.type;
      applyType();
      if (endAuto) autoEnd();
      schedulePreview();
    }));
    start.addEventListener('change', () => { autoEnd(); schedulePreview(); });
    end.addEventListener('change', () => { if (document.activeElement === end || dateValue(end) !== null) endAuto = false; schedulePreview(); });
    applyType();

    const previewEl = form.querySelector('[data-preview]');
    let timer = null;
    let seq = 0;
    function schedulePreview() {
      if (!previewEl) return;
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const my = ++seq;
        const p = readPolicy(form);
        const birth = withBirthday ? dateValue(form.querySelector('input[name=birthDate]')) : null;
        const body = {
          client: { birthDate: birth || undefined },
          policy: { policyType: p.policyType, startDate: p.startDate || undefined, endDate: p.endDate || undefined, installmentFrequency: p.installmentFrequency, installmentAmount: p.installmentAmount, yearlyIncrease: p.yearlyIncrease },
        };
        try {
          const res = await api('/reminders/preview', { method: 'POST', body });
          if (my === seq) drawPreview(previewEl, res, p.policyType, Boolean(p.startDate && p.endDate));
        } catch (e) { /* preview is best-effort */ }
      }, 250);
    }
    form.addEventListener('input', schedulePreview);
    form.addEventListener('change', schedulePreview);
    schedulePreview();
  }

  function drawPreview(el, res, type, hasDates) {
    const typeName = type === 'life_ati' ? t('typeLife') : t('typeYearly').toLowerCase();
    el.innerHTML = html`
      <div class="preview-title">${icon('bellRing')} ${t('remindersWillBeCreated')}</div>
      <div class="sub">${hasDates ? t('basedOnRules', { type: typeName }) : t('basedOnRulesNone')}</div>
      ${res.items.map((it) => {
        const rule = ruleByKey(it.ruleKey);
        const label = rule ? `${ruleLabel(rule)}${rule.anchor === 'birthday' ? '' : `, ${ruleTiming(rule)}`}` : it.ruleKey;
        return html`<div class="preview-item"><span>${label}</span><span class="date">${fmtDate(it.dueDate)}</span></div>`;
      })}
      ${res.total > res.items.length ? html`<div class="foot">${t('andMore', { n: res.total - res.items.length })}</div>` : ''}
      <div class="foot">${t('managerCanChange')}</div>`.value;
  }

  function readPolicy(form) {
    const s = form.querySelector('[data-policy-section]');
    const v = (n) => { const el = s.querySelector(`[name=${n}]`); return el ? el.value.trim() : undefined; };
    const numVal = (n) => { const x = v(n); return x ? Jalali.toEnDigits(x).replace(/[,\s٬]/g, '') : undefined; };
    const errors = {};
    const startDate = dateValue(s.querySelector('input[name=startDate]'));
    const endDate = dateValue(s.querySelector('input[name=endDate]'));
    const type = v('policyType');
    const p = { policyType: type, policyNumber: v('policyNumber'), startDate: startDate || undefined, endDate: endDate || undefined };
    const set = (k, code) => { if (code) errors[k] = code; };
    set('policyNumber', Rules.checks.policyNumber(p.policyNumber));
    Object.assign(errors, Rules.checks.policyDates(type, startDate, endDate, today()));
    // an existing policy may keep a start date older than new ones are allowed
    if (s.dataset.origStart && startDate === s.dataset.origStart && errors.startDate === 'dateOutOfRange') delete errors.startDate;
    if (type === 'yearly') {
      Object.assign(p, { product: v('product'), paymentMethod: v('paymentMethod'), premium: numVal('premium'), noClaimsDiscount: numVal('noClaimsDiscount'), description: v('description') });
      set('premium', Rules.checks.amount(p.premium));
      set('noClaimsDiscount', Rules.checks.percent(p.noClaimsDiscount));
    } else {
      Object.assign(p, { product: 'life_ati', installmentAmount: numVal('installmentAmount'), installmentFrequency: v('installmentFrequency'), yearlyIncrease: numVal('yearlyIncrease') });
      set('installmentAmount', Rules.checks.amount(p.installmentAmount, { required: true }));
      set('yearlyIncrease', Rules.checks.percent(p.yearlyIncrease));
    }
    p.__errors = errors;
    return p;
  }

  /* ---------- Add / edit policy ---------- */
  async function viewPolicyForm(main, { params, route }, query, token) {
    let policy = { policyType: 'yearly', product: 'car_third_party', paymentMethod: 'cash' };
    let clientId = params[0];
    let clientName = '';
    if (route.policyEdit) {
      const data = await api(`/policies/${params[0]}`);
      policy = data.policy;
      clientId = policy.client;
    }
    const cdata = await api(`/clients/${clientId}`);
    if (stale(token)) return;
    clientName = `${cdata.client.firstName} ${cdata.client.lastName}`;
    const isEdit = Boolean(route.policyEdit);
    main.innerHTML = html`
      <a class="back-link" href="#/clients/${clientId}">${icon('arrowLeft', 'flip')} ${clientName}</a>
      <div class="page-head"><div><h1>${isEdit ? t('editPolicyTitle') : t('addPolicyTitle')}</h1><div class="sub">${t('policyFor', { name: clientName })}</div></div></div>
      <form class="form-layout" novalidate>
        <div>
          <div class="form-error hidden" data-error></div>
          <section class="card card-body" data-policy-section>${policyFields(policy, { lockType: isEdit })}
            ${can('policies.reassign') ? html`<div class="form-grid" style="margin-top:12px">${field(t('responsibleStaff'), staffSelect(policy.assignedTo || cdata.client.assignedTo?.id, { allLabel: '', name: 'assignedTo' }), { name: 'assignedTo' })}
              ${isEdit && can('policies.cancel') ? field(t('policyStatus'), html`<select name="status"><option value="active" ${policy.status === 'active' ? raw('selected') : ''}>${t('active')}</option><option value="cancelled" ${policy.status === 'cancelled' ? raw('selected') : ''}>${t('cancelled')}</option>${policy.status === 'expired' ? html`<option value="expired" selected>${t('expired')}</option>` : ''}</select>`, { name: 'status' }) : ''}</div>` : ''}
          </section>
          <div class="form-actions">
            <a class="btn" href="#/clients/${clientId}">${t('cancel')}</a>
            <button class="btn primary" type="submit">${isEdit ? t('saveChanges') : t('saveAndCreate')}</button>
          </div>
        </div>
        <aside class="preview" data-preview></aside>
      </form>`.value;
    const form = main.querySelector('form');
    if (isEdit) form.querySelector('[data-policy-section]').dataset.origStart = policy.startDate;
    bindPolicyFields(form);
    bindLiveValidation(form);
    watchDirty(form);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const p = readPolicy(form);
      const errors = p.__errors;
      delete p.__errors;
      if (Object.keys(errors).length) {
        showFieldErrors(form, errors);
        const errBox = form.querySelector('[data-error]');
        errBox.textContent = t('api_checkFields');
        errBox.classList.remove('hidden');
        return;
      }
      if (form.elements.assignedTo) p.assignedTo = form.elements.assignedTo.value;
      if (form.elements.status && form.elements.status.value !== 'expired') p.status = form.elements.status.value;
      const btn = form.querySelector('button[type=submit]');
      btn.disabled = true;
      try {
        clearDirty();
        if (isEdit) await api(`/policies/${policy.id}`, { method: 'PUT', body: p });
        else await api(`/clients/${clientId}/policies`, { method: 'POST', body: p });
        toast(isEdit ? t('saved') : t('policyCreated'));
        go(`#/clients/${clientId}`);
      } catch (ex) {
        btn.disabled = false;
        dirtyForm = form;
        const errBox = form.querySelector('[data-error]');
        showFieldErrors(form, ex.fields || {});
        errBox.textContent = ex.message;
        errBox.classList.remove('hidden');
      }
    });
  }

  /* ---------- Calendar ---------- */
  async function viewCalendar(main, ctx, query, token) {
    const from = state.calendarFrom || today();
    const to = Jalali.addDays(from, 29);
    const data = await api(`/followups?from=${from}&to=${to}${staffQuery() ? `&${staffQuery()}` : ''}`);
    if (stale(token)) return;
    const groups = new Map();
    data.items.forEach((i) => { if (!groups.has(i.dueDate)) groups.set(i.dueDate, []); groups.get(i.dueDate).push(i); });
    main.innerHTML = html`
      <div class="page-head">
        <div><h1>${t('calendar')}</h1><div class="sub">${t('calendarSub', { from: fmtDate(from), to: fmtDate(to) })}</div></div>
        <div class="head-actions">
          ${can('clients.viewAll') ? staffSelect(state.staffFilter) : ''}
          <button class="btn" data-shift="-30">${icon(I18n.lang === 'fa' ? 'chevR' : 'chevL')} ${t('prev')}</button>
          <button class="btn" data-shift="0">${t('today')}</button>
          <button class="btn" data-shift="30">${t('next')} ${icon(I18n.lang === 'fa' ? 'chevL' : 'chevR')}</button>
        </div>
      </div>
      ${groups.size ? [...groups.entries()].map(([day, items]) => html`
        <div class="day-group">
          <div class="day-title">${fmtDate(day, 'full')} ${day === data.today ? chip(t('today'), 'teal') : ''}<span class="muted small">· ${num(items.length)}</span></div>
          <section class="card"><ul class="rows">${items.map((i) => followUpRow(i, data.today, { showStaff: can('clients.viewAll') && !state.staffFilter, canLog: day <= data.today }))}</ul></section>
        </div>`) : html`<div class="card empty">${t('nothingPlanned')}</div>`}`.value;
    main.querySelectorAll('[data-shift]').forEach((b) => b.addEventListener('click', () => {
      const n = Number(b.dataset.shift);
      state.calendarFrom = n === 0 ? null : Jalali.addDays(from, n);
      render();
    }));
    const sel = main.querySelector('.staff-select');
    if (sel) sel.addEventListener('change', () => { state.staffFilter = sel.value; localStorage.setItem('yaadavar.staff', sel.value); render(); });
    main.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-log]');
      if (!btn) return;
      const item = data.items.find((i) => String(i.id) === btn.dataset.log);
      openLogCall({ item, onSaved: () => render(), onStale: () => render() });
    });
  }

  /* ---------- Reports (later milestone) ---------- */
  async function viewReports(main) {
    main.innerHTML = html`<div class="page-head"><div><h1>${t('reports')}</h1></div></div><div class="card empty">${t('reportsSoon')}</div>`.value;
  }

  /* ---------- Settings: reminder rules and staff ---------- */
  async function viewSettings(main, ctx, query, token) {
    const tabs = [['rules', t('reminderRules')], ['staff', t('staff')]];
    if (can('testdata.reset') && state.config.testData) tabs.push(['testdata', t('testDataTab')]);
    const tab = tabs.some(([k]) => k === query.tab) ? query.tab : 'rules';
    main.innerHTML = html`
      <div class="page-head"><div><h1>${t('settings')}</h1></div></div>
      <div class="tabs">${tabs.map(([k, l]) => html`<button class="${tab === k ? 'on' : ''}" data-tab="${k}">${l}</button>`)}</div>
      <div data-tab-body><div class="spinner"></div></div>`.value;
    main.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => go(`#/settings?tab=${b.dataset.tab}`)));
    const body = main.querySelector('[data-tab-body]');
    if (tab === 'rules') await rulesTab(body, token);
    else if (tab === 'staff') await staffTab(body, token);
    else window.Testing.testDataTab(body);
  }

  async function rulesTab(body, token) {
    const { rules } = await api('/rules');
    if (stale(token)) return;
    const groups = [['client', t('appliesClient')], ['life_ati', t('appliesLife')], ['yearly', t('appliesYearly')]];
    const editable = can('rules.edit');
    body.innerHTML = html`<p class="muted" style="margin-top:0">${t('rulesSub')}</p>
      ${groups.map(([k, label]) => html`<section class="card" style="margin-bottom:14px">
        <div class="card-head"><h2>${label}</h2></div>
        <table class="table"><tbody>${rules.filter((r) => r.appliesTo === k).map((r) => html`<tr data-rule="${r.key}">
          <td style="width:32%"><div style="font-weight:600">${ruleLabel(r)}</div><div class="muted small">${ruleTiming(r)}</div></td>
          <td><div class="rule-edit">
            <input type="number" name="days" min="0" max="365" value="${Math.abs(r.offsetDays)}"> <span>${t('days')}</span>
            <select name="dir"><option value="-1" ${r.offsetDays < 0 ? raw('selected') : ''}>${t('before')}</option><option value="0" ${r.offsetDays === 0 ? raw('selected') : ''}>${t('onTheDay')}</option><option value="1" ${r.offsetDays > 0 ? raw('selected') : ''}>${t('after')}</option></select>
            <span class="muted">${t(`anchor_${r.anchor}`)}</span>
            ${r.category === 'overdue' ? html`<label class="muted small" style="display:flex;gap:5px;align-items:center">${t('repeatDays')} <input type="number" name="repeat" min="0" max="90" value="${r.repeatEveryDays}"></label>` : ''}
          </div></td>
          <td><label style="display:flex;gap:6px;align-items:center"><input type="checkbox" name="active" ${r.active ? raw('checked') : ''}> ${t('activeRule')}</label></td>
          <td style="text-align:end">${editable ? html`<button class="btn sm" data-save-rule>${t('save')}</button>` : ''}</td>
        </tr>`)}</tbody></table></section>`)}`.value;
    body.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-save-rule]');
      if (!b) return;
      const tr = b.closest('tr');
      const dir = Number(tr.querySelector('[name=dir]').value);
      const days = Math.abs(parseInt(Jalali.toEnDigits(tr.querySelector('[name=days]').value), 10) || 0);
      const payload = { offsetDays: dir === 0 ? 0 : dir * days, active: tr.querySelector('[name=active]').checked };
      const rep = tr.querySelector('[name=repeat]');
      if (rep) payload.repeatEveryDays = parseInt(rep.value, 10) || 0;
      b.disabled = true;
      try {
        await api(`/rules/${tr.dataset.rule}`, { method: 'PUT', body: payload });
        await loadMeta();
        toast(t('ruleSaved'));
        render();
      } catch (ex) { toast(ex.message, { error: true }); b.disabled = false; }
    });
  }

  async function staffTab(body, token) {
    const { users } = await api('/users');
    if (stale(token)) return;
    const admin = can('users.manage');
    body.innerHTML = html`
      <section class="card" style="margin-bottom:16px"><table class="table">
        <thead><tr><th>${t('name')}</th><th>${t('username')}</th><th>${t('role')}</th><th></th></tr></thead>
        <tbody>${users.map((u) => html`<tr data-user="${u.id}">
          <td><div style="font-weight:600">${u.name}</div><div class="muted small">${u.title}</div></td>
          <td class="ltr">${u.username}</td>
          <td>${admin ? html`<select name="role">${['staff', 'manager', 'admin'].map((r) => html`<option value="${r}" ${u.role === r ? raw('selected') : ''}>${t(`role_${r}`)}</option>`)}</select>` : t(`role_${u.role}`)} ${u.active ? '' : chip(t('inactive'))}</td>
          <td style="text-align:end">${admin ? html`<div class="head-actions" style="justify-content:flex-end">
            <button class="btn sm" data-act="role">${t('save')}</button>
            <button class="btn sm" data-act="password">${t('resetPassword')}</button>
            <button class="btn sm ${u.active ? 'danger' : ''}" data-act="active">${u.active ? t('deactivate') : t('activate')}</button></div>` : ''}</td>
        </tr>`)}</tbody></table></section>
      ${admin ? html`<section class="card card-body"><h2 style="margin-bottom:12px">${t('addStaff')}</h2>
        <form class="form-grid" data-add novalidate>
          ${field(t('name'), html`<input name="name">`, { name: 'name' })}
          ${field(t('title'), html`<input name="title">`, { name: 'title' })}
          ${field(t('role'), html`<select name="role">${['staff', 'manager', 'admin'].map((r) => html`<option value="${r}">${t(`role_${r}`)}</option>`)}</select>`, { name: 'role' })}
          ${field(t('username'), html`<input name="username" dir="ltr" autocomplete="off">`, { name: 'username' })}
          ${field(t('password'), html`<input name="password" type="password" dir="ltr" autocomplete="new-password">`, { name: 'password' })}
          <div class="field" style="display:flex;align-items:flex-end"><button class="btn primary" type="submit">${t('create')}</button></div>
        </form></section>` : ''}`.value;
    if (!admin) return;
    body.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const tr = b.closest('tr');
      const u = users.find((x) => String(x.id) === tr.dataset.user);
      let payload;
      if (b.dataset.act === 'role') payload = { role: tr.querySelector('[name=role]').value };
      if (b.dataset.act === 'active') payload = { active: !u.active };
      if (b.dataset.act === 'password') {
        const v = await confirmDialog(`${t('resetPassword')}: ${u.name}`, { extra: field(t('newPassword'), html`<input name="password" type="password" dir="ltr" autocomplete="new-password">`).value });
        if (!v || !v.password) return;
        payload = { password: v.password };
      }
      try {
        await api(`/users/${u.id}`, { method: 'PUT', body: payload });
        await loadMeta();
        toast(t('userSaved'));
        render();
      } catch (ex) { toast(ex.message, { error: true }); }
    });
    const form = body.querySelector('[data-add]');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = Object.fromEntries(['name', 'title', 'role', 'username', 'password'].map((n) => [n, form.elements[n].value.trim()]));
      try {
        await api('/users', { method: 'POST', body: payload });
        await loadMeta();
        toast(t('userSaved'));
        render();
      } catch (ex) {
        if (!showFieldErrors(form, ex.fields)) toast(ex.message, { error: true });
      }
    });
  }

  /* ---------- Boot ---------- */
  window.addEventListener('hashchange', onHashChange);
  window.addEventListener('yaadavar:unauthorized', () => {
    if (!state.me) return;
    state.me = null;
    dirtyForm = null;
    if (window.Alerts) window.Alerts.stop();
    document.getElementById('modal-root').innerHTML = '';
    app.innerHTML = '';
    if (location.hash && location.hash !== '#/login') sessionStorage.setItem('yaadavar.after', location.hash);
    toast(t('sessionEnded'), { error: true, ms: 7000 });
    go('#/login');
  });
  // Last-resort error handling: never fail silently.
  window.addEventListener('unhandledrejection', (e) => {
    const err = e.reason;
    if (err instanceof ApiError && err.status === 401) return;
    console.error(err);
    toast(err && err.message ? err.message : t('api_serverError'), { error: true });
  });
  window.addEventListener('error', (e) => {
    if (!e.error) return;
    console.error(e.error);
    toast(t('unexpectedError'), { error: true });
  });

  Object.assign(window.App, {
    state, can, isManager, go, render, stale, staffSelect, followUpRow, openLogCall, loadMeta, addRoute, addNav, watchDirty, clearDirty,
  });

  // Boot once every script has loaded, so alerts.js, manager.js and testing.js can register first.
  document.addEventListener('DOMContentLoaded', async () => {
    try { state.config = await api('/config'); } catch (e) { /* keep the defaults */ }
    try {
      const { user } = await api('/auth/me');
      state.me = user;
      await loadMeta();
    } catch (e) {
      state.me = null;
    }
    if (state.me && location.hash === '#/login') location.hash = '#/today';
    render();
    if (state.me && window.Alerts) window.Alerts.start();
  });
})();
