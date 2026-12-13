/*
 * Week 10 – usability testing with staff:
 *   Report a problem (everyone)         – problems, missing requirements, workflow and Persian/RTL issues
 *   #/feedback                          – the issue log (managers triage; staff see their own reports)
 *   #/usability                         – test sessions, results summary, CSV export
 *   #/usability/<id>                    – facilitator screen: tasks with timer, result, errors, notes
 *   #/usability/<id>/sus                – the SUS questionnaire, filled in by the participant
 *   #/usability/print                   – printable task cards and SUS form
 *   Settings › Test data                – rebuild the mock data between sessions (admin, not in production)
 */
(function () {
  const { t, num, txt } = I18n;
  const {
    html, raw, icon, api, toast, chip, fmtDate, openModal, confirmDialog, field, showFieldErrors, dateInput, dateValue,
  } = UI;
  const U = window.Usability;

  const TYPES = ['bug', 'missing', 'workflow', 'suggestion', 'persian'];
  const SEVERITIES = ['low', 'medium', 'high', 'critical'];
  const STATUSES = ['new', 'planned', 'in_progress', 'fixed', 'wont_fix'];
  const SEV_TONE = { low: '', medium: 'blue', high: 'amber', critical: 'red' };
  const STATUS_TONE = { new: 'amber', planned: 'blue', in_progress: 'blue', fixed: 'green', wont_fix: '' };
  const RESULT_TONE = { success: 'green', with_help: 'amber', failed: 'red', skipped: '' };
  const BAND_TONE = { excellent: 'green', good: 'green', ok: 'amber', poor: 'red' };

  /** Screen name for the current page, e.g. "Client profile". */
  function screenName(hash) {
    const p = (hash || location.hash).replace(/^#/, '').split('?')[0] || '/today';
    const map = [
      [/^\/(today)?$/, 'navToday'], [/^\/clients\/new$/, 'newClientTitle'], [/^\/clients\/[a-f0-9]{24}\/edit$/, 'editClientTitle'],
      [/policies\/new$/, 'addPolicyTitle'], [/^\/policies\/.*edit$/, 'editPolicyTitle'], [/^\/clients\/[a-f0-9]{24}$/, 'screenProfile'],
      [/^\/clients/, 'navClients'], [/^\/calendar/, 'navCalendar'], [/^\/overview/, 'navOverview'], [/^\/settings/, 'navSettings'],
      [/^\/feedback/, 'navFeedback'], [/^\/usability/, 'navUsability'], [/^\/reports/, 'navReports'],
    ];
    const hit = map.find(([re]) => re.test(p));
    return hit ? t(hit[1]) : p;
  }

  /* ---------- Report a problem ---------- */
  function openReport({ sessionId, taskKey, page } = {}) {
    const from = page || location.hash || '#/today';
    let type = '';
    const task = taskKey && U.taskByKey(taskKey);
    const m = openModal(html`
      <form novalidate>
        <div class="modal-head"><div><h2>${t('reportProblem')}</h2><div class="sub">${task ? `${t('duringTask')}: ${task.title[I18n.lang]}` : t('reportSub')}</div></div>
          <button type="button" class="icon-btn plain" data-close aria-label="${t('cancel')}">${icon('x')}</button></div>
        <div class="modal-body">
          <div class="label">${t('fbType')}</div>
          <div class="field" data-field="type"><div class="filters" data-types>${TYPES.map((k) => html`<button type="button" class="pill" data-type="${k}" title="${t(`fbTypeHint_${k}`)}">${t(`fbType_${k}`)}</button>`)}</div><div class="muted small" data-type-hint style="margin-top:6px"></div><div class="err"></div></div>
          <div class="form-grid" style="grid-template-columns:1fr 1fr;margin-top:12px">
            ${field(t('fbSeverity'), html`<select name="severity">${SEVERITIES.map((k) => html`<option value="${k}" ${k === 'medium' ? raw('selected') : ''}>${t(`sev_${k}`)}</option>`)}</select>`, { name: 'severity' })}
            ${field(t('fbScreen'), html`<input value="${screenName(from)}" readonly>`)}
            ${field(t('fbDescription'), html`<textarea name="description" maxlength="4000" placeholder="${t('fbDescriptionPh')}"></textarea>`, { name: 'description', span: 2 })}
            ${field(t('fbSteps'), html`<textarea name="steps" maxlength="4000" placeholder="${t('fbStepsPh')}"></textarea>`, { name: 'steps', span: 2 })}
          </div>
          <p class="muted small">${t('fbPrivacy')}</p>
          <div class="form-error hidden" data-error></div>
        </div>
        <div class="modal-foot"><button type="button" class="btn" data-close>${t('cancel')}</button><button class="btn primary" type="submit">${t('fbSend')}</button></div>
      </form>`.value);
    const form = m.el.querySelector('form');
    form.querySelector('[data-types]').addEventListener('click', (e) => {
      const b = e.target.closest('[data-type]');
      if (!b) return;
      type = b.dataset.type;
      form.querySelectorAll('[data-type]').forEach((x) => x.classList.toggle('on', x === b));
      form.querySelector('[data-type-hint]').textContent = t(`fbTypeHint_${type}`);
      UI.setFieldError(form.querySelector('[data-field=type]'), '');
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errs = {};
      if (!type) errs.type = 'chooseType';
      if (form.description.value.trim().length < 5) errs.description = 'describeProblem';
      if (Object.keys(errs).length) { showFieldErrors(form, errs); return; }
      const btn = form.querySelector('[type=submit]');
      btn.disabled = true;
      try {
        await api('/feedback', {
          method: 'POST',
          body: {
            type, severity: form.severity.value, description: form.description.value, steps: form.steps.value,
            page: from.replace(/^#/, '').replace(/[a-f0-9]{24}/g, ':id'),
            context: { lang: I18n.lang, screen: `${window.innerWidth}x${window.innerHeight}` },
            sessionId, taskKey,
          },
        });
        m.close();
        toast(t('fbThanks'));
        if (location.hash.startsWith('#/feedback') || location.hash.startsWith('#/usability/')) App.render();
      } catch (ex) {
        btn.disabled = false;
        if (!showFieldErrors(form, ex.fields)) {
          const err = form.querySelector('[data-error]');
          err.textContent = ex.message;
          err.classList.remove('hidden');
        }
      }
    });
  }

  /* ---------- Feedback list ---------- */
  async function viewFeedback(main, ctx, query, token) {
    const manage = App.can('feedback.manage');
    const status = query.status || (manage ? 'open' : '');
    const type = TYPES.includes(query.type) ? query.type : '';
    const params = new URLSearchParams({ ...(status ? { status } : {}), ...(type ? { type } : {}) });
    const data = await api(`/feedback?${params}`);
    if (App.stale(token)) return;
    const link = (patch) => `#/feedback?${new URLSearchParams({ ...(status ? { status } : {}), ...(type ? { type } : {}), ...patch })}`;
    const statusPills = [['open', t('fbOpen')], ['', t('filterAll')], ...STATUSES.map((k) => [k, t(`fbStatus_${k}`)])];

    main.innerHTML = html`
      <div class="page-head">
        <div><h1>${manage ? t('feedbackTitle') : t('myReports')}</h1><div class="sub">${manage ? t('feedbackSub') : t('myReportsSub')}</div></div>
        <div class="head-actions">
          ${manage ? html`<a class="btn" href="/api/feedback/export.csv?${params}" download>${icon('download')} ${t('exportCsv')}</a>` : ''}
          <button class="btn primary" data-new>${icon('flag')} ${t('reportProblem')}</button>
        </div>
      </div>
      ${manage ? html`<div class="stats">${TYPES.slice(0, 4).map((k) => html`<div class="card stat"><div class="stat-label">${t(`fbType_${k}`)}</div><div class="stat-value">${num(data.counts.byType[k] || 0)}</div><div class="stat-sub">${t('fbTypeHint_' + k)}</div></div>`)}</div>` : ''}
      <section class="card">
        <div class="card-head">
          <div class="filters">${(manage ? statusPills : [['', t('filterAll')]]).map(([k, l]) => html`<a class="pill ${status === k ? 'on' : ''}" href="${link({ status: k })}">${l}${k && data.counts.byStatus[k] ? ` (${num(data.counts.byStatus[k])})` : ''}</a>`)}</div>
          <div class="filters">${[['', t('allTypes')], ...TYPES.map((k) => [k, t(`fbType_${k}`)])].map(([k, l]) => html`<a class="pill ${type === k ? 'on' : ''}" href="${link({ type: k })}">${l}</a>`)}</div>
        </div>
        <div class="table-wrap"><table class="table">
          <thead><tr><th>${t('date')}</th><th>${t('fbType')}</th><th>${t('fbSeverity')}</th><th>${t('fbDescription')}</th><th>${t('fbScreen')}</th>${manage ? html`<th>${t('reportedBy')}</th>` : ''}<th>${t('status')}</th></tr></thead>
          <tbody>${data.feedback.length ? data.feedback.map((f) => html`<tr class="${manage ? 'clickable' : ''}" data-fb="${f.id}">
            <td class="muted small" style="white-space:nowrap">${fmtDate(UI.dayOf(f.createdAt), 'short')}</td>
            <td>${chip(t(`fbType_${f.type}`))}</td>
            <td>${chip(t(`sev_${f.severity}`), SEV_TONE[f.severity])}</td>
            <td><div>${txt(f.description)}</div>${f.steps ? html`<div class="muted small">${txt(f.steps)}</div>` : ''}${f.session ? html`<div class="muted small">${t('usabilitySession')} ${f.session.participant || ''}${f.taskKey && U.taskByKey(f.taskKey) ? ` · ${U.taskByKey(f.taskKey).title[I18n.lang]}` : ''}</div>` : ''}${f.response ? html`<div class="fb-response">${icon('info', 'ic12')} ${txt(f.response)}</div>` : ''}</td>
            <td class="muted small ltr">${f.page}</td>
            ${manage ? html`<td class="muted small">${f.createdBy ? f.createdBy.name : ''}</td>` : ''}
            <td>${chip(t(`fbStatus_${f.status}`), STATUS_TONE[f.status])}</td>
          </tr>`) : html`<tr><td colspan="7"><div class="empty">${t('fbNone')}</div></td></tr>`}</tbody>
        </table></div>
      </section>`.value;

    main.querySelector('[data-new]').addEventListener('click', () => openReport({ page: '#/feedback' }));
    if (!manage) return;
    main.querySelector('tbody').addEventListener('click', (e) => {
      if (e.target.closest('a')) return;
      const tr = e.target.closest('tr[data-fb]');
      if (!tr) return;
      const f = data.feedback.find((x) => String(x.id) === tr.dataset.fb);
      openTriage(f);
    });
  }

  function openTriage(f) {
    const m = openModal(html`
      <form novalidate>
        <div class="modal-head"><div><h2>${t('fbTriage')}</h2><div class="sub">${t(`fbType_${f.type}`)} · ${f.createdBy ? f.createdBy.name : ''} · ${fmtDate(UI.dayOf(f.createdAt))}</div></div>
          <button type="button" class="icon-btn plain" data-close aria-label="${t('cancel')}">${icon('x')}</button></div>
        <div class="modal-body">
          <div class="client-box" style="display:block"><div>${txt(f.description)}</div>${f.steps ? html`<div class="d">${txt(f.steps)}</div>` : ''}<div class="d ltr">${f.page}${f.context && f.context.screen ? ` · ${f.context.screen}` : ''}${f.context && f.context.lang ? ` · ${f.context.lang}` : ''}</div></div>
          <div class="form-grid" style="grid-template-columns:1fr 1fr;margin-top:12px">
            ${field(t('status'), html`<select name="status">${STATUSES.map((k) => html`<option value="${k}" ${f.status === k ? raw('selected') : ''}>${t(`fbStatus_${k}`)}</option>`)}</select>`, { name: 'status' })}
            ${field(t('fbSeverity'), html`<select name="severity">${SEVERITIES.map((k) => html`<option value="${k}" ${f.severity === k ? raw('selected') : ''}>${t(`sev_${k}`)}</option>`)}</select>`, { name: 'severity' })}
            ${field(t('fbResponse'), html`<textarea name="response" maxlength="4000" placeholder="${t('fbResponsePh')}">${f.response || ''}</textarea>`, { name: 'response', span: 2 })}
          </div>
          <div class="form-error hidden" data-error></div>
        </div>
        <div class="modal-foot"><button type="button" class="btn" data-close>${t('cancel')}</button><button class="btn primary" type="submit">${t('save')}</button></div>
      </form>`.value);
    const form = m.el.querySelector('form');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api(`/feedback/${f.id}`, { method: 'PUT', body: { status: form.status.value, severity: form.severity.value, response: form.response.value } });
        m.close();
        toast(t('saved'));
        App.render();
      } catch (ex) {
        const err = form.querySelector('[data-error]');
        err.textContent = ex.message;
        err.classList.remove('hidden');
      }
    });
  }

  /* ---------- Usability sessions ---------- */
  const susLabel = (sus) => (sus ? html`<span class="chip ${BAND_TONE[sus.band]}">${I18n.decimal(sus.score)} · ${sus.grade} · ${t(`band_${sus.band}`)}</span>` : html`<span class="muted">—</span>`);

  async function viewUsability(main, ctx, query, token) {
    const [list, summary] = await Promise.all([api('/usability/sessions'), api('/usability/summary')]);
    if (App.stale(token)) return;
    const sm = summary.sus;
    const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

    main.innerHTML = html`
      <div class="page-head">
        <div><h1>${t('usabilityTitle')}</h1><div class="sub">${t('usabilitySub')}</div></div>
        <div class="head-actions">
          <a class="btn" href="#/usability/print">${icon('printer')} ${t('printTasks')}</a>
          <a class="btn" href="/api/usability/export.csv" download>${icon('download')} ${t('exportCsv')}</a>
          <button class="btn primary" data-new>${icon('plus')} ${t('newSession')}</button>
        </div>
      </div>
      <div class="stats">
        <div class="card stat"><div class="stat-label">${t('sessionsRun')}</div><div class="stat-value">${num(summary.sessions)}</div><div class="stat-sub">${t('sessionsCompleted', { n: summary.completed })}</div></div>
        <div class="card stat"><div class="stat-label">${t('susAverage')}</div><div class="stat-value ${sm.band ? (BAND_TONE[sm.band] === 'red' ? 'red' : BAND_TONE[sm.band] === 'amber' ? 'amber' : 'green') : ''}">${sm.average === null ? '—' : I18n.decimal(sm.average)}</div><div class="stat-sub">${sm.average === null ? t('susNoResponses') : t('susAvgSub', { n: sm.responses, grade: sm.grade, band: t(`band_${sm.band}`) })}</div></div>
        <div class="card stat"><div class="stat-label">${t('susRange')}</div><div class="stat-value">${sm.min === null ? '—' : `${I18n.decimal(sm.min)}–${I18n.decimal(sm.max)}`}</div><div class="stat-sub">${t('susBenchmark')}</div></div>
        <div class="card stat"><div class="stat-label">${t('taskSuccess')}</div><div class="stat-value">${I18n.percent(pct(summary.tasks.reduce((a, x) => a + x.success, 0), summary.tasks.reduce((a, x) => a + x.attempts, 0)))}</div><div class="stat-sub">${t('taskSuccessSub')}</div></div>
      </div>
      <section class="card" style="margin-bottom:18px">
        <div class="card-head"><h2>${t('sessions')}</h2></div>
        <div class="table-wrap"><table class="table">
          <thead><tr><th>${t('participant')}</th><th>${t('date')}</th><th>${t('role')}</th><th>${t('language')}</th><th>${t('tasksDone')}</th><th>${t('susScore')}</th><th>${t('fbReports')}</th><th>${t('status')}</th></tr></thead>
          <tbody>${list.sessions.length ? list.sessions.map((s) => html`<tr class="clickable" data-session="${s.id}">
            <td style="font-weight:600">${s.participant}</td><td>${fmtDate(s.date, 'short')}</td><td>${t(`role_${s.participantRole}`)}</td><td>${s.lang === 'fa' ? 'فارسی' : 'English'}</td>
            <td>${num(s.tasks.filter((x) => x.result).length)}/${num(s.tasks.length)}</td><td>${susLabel(s.sus)}</td><td>${num(s.feedbackCount || 0)}</td><td>${chip(t(`sessionStatus_${s.status}`), s.status === 'completed' ? 'green' : s.status === 'in_progress' ? 'blue' : '')}</td>
          </tr>`) : html`<tr><td colspan="8"><div class="empty">${t('noSessions')}</div></td></tr>`}</tbody>
        </table></div>
      </section>
      <section class="card">
        <div class="card-head"><h2>${t('taskResults')}</h2><span class="muted small">${t('taskResultsSub')}</span></div>
        <div class="table-wrap"><table class="table">
          <thead><tr><th>${t('task')}</th><th class="num">${t('attempts')}</th><th class="num">${t('result_success')}</th><th class="num">${t('result_with_help')}</th><th class="num">${t('result_failed')}</th><th class="num">${t('avgTime')}</th><th class="num">${t('target')}</th><th class="num">${t('avgErrors')}</th></tr></thead>
          <tbody>${summary.tasks.map((x) => {
            const task = U.taskByKey(x.key);
            const slow = x.avgSeconds !== null && x.avgSeconds > x.targetSeconds;
            return html`<tr><td><div style="font-weight:600">${task.title[I18n.lang]}</div><div class="muted small">${t(`role_${task.role === 'all' ? 'staff' : task.role}`)}${task.role === 'all' ? ` / ${t('role_manager')}` : ''}</div></td>
              <td class="num">${num(x.attempts)}</td><td class="num">${x.attempts ? I18n.percent(pct(x.success, x.attempts)) : '—'}</td><td class="num">${num(x.withHelp)}</td><td class="num ${x.failed ? 'red' : ''}">${num(x.failed)}</td>
              <td class="num ${slow ? 'amber' : ''}">${x.avgSeconds === null ? '—' : t('nSec', { n: Math.round(x.avgSeconds) })}</td><td class="num muted">${t('nSec', { n: x.targetSeconds })}</td><td class="num">${x.avgErrors === null ? '—' : I18n.decimal(x.avgErrors)}</td></tr>`;
          })}</tbody>
        </table></div>
      </section>`.value;

    main.querySelector('[data-new]').addEventListener('click', openNewSession);
    main.querySelector('tbody').addEventListener('click', (e) => {
      const tr = e.target.closest('tr[data-session]');
      if (tr) App.go(`#/usability/${tr.dataset.session}`);
    });
  }

  function sessionFields(s = {}) {
    return html`<div class="form-grid" style="grid-template-columns:1fr 1fr">
      ${field(t('participantCode'), html`<input name="participant" value="${s.participant || ''}" placeholder="P1" maxlength="40" dir="ltr">`, { name: 'participant', hint: t('participantCodeHint') })}
      ${field(t('date'), dateInput('date', s.date || App.today()), { name: 'date' })}
      ${field(t('participantRole'), html`<select name="participantRole">${['staff', 'manager'].map((r) => html`<option value="${r}" ${s.participantRole === r ? raw('selected') : ''}>${t(`role_${r}`)}</option>`)}</select>`, { name: 'participantRole' })}
      ${field(t('experienceYears'), html`<input name="experienceYears" inputmode="numeric" dir="ltr" value="${s.experienceYears ?? ''}">`, { name: 'experienceYears' })}
      ${field(t('testLanguage'), html`<select name="lang"><option value="fa" ${s.lang !== 'en' ? raw('selected') : ''}>فارسی</option><option value="en" ${s.lang === 'en' ? raw('selected') : ''}>English</option></select>`, { name: 'lang' })}
      ${field(t('device'), html`<input name="device" value="${s.device || ''}" placeholder="${t('devicePh')}" maxlength="80">`, { name: 'device' })}
    </div>`;
  }

  function readSessionForm(form) {
    return {
      participant: form.participant.value.trim(),
      date: dateValue(form.querySelector('input[name=date]')) || undefined,
      participantRole: form.participantRole.value,
      experienceYears: Jalali.toEnDigits(form.experienceYears.value.trim()),
      lang: form.lang.value,
      device: form.device.value.trim(),
    };
  }

  function openNewSession() {
    const m = openModal(html`
      <form novalidate>
        <div class="modal-head"><div><h2>${t('newSession')}</h2><div class="sub">${t('newSessionSub')}</div></div>
          <button type="button" class="icon-btn plain" data-close aria-label="${t('cancel')}">${icon('x')}</button></div>
        <div class="modal-body">${sessionFields({ participantRole: 'staff', lang: 'fa' })}<div class="form-error hidden" data-error style="margin-top:12px"></div></div>
        <div class="modal-foot"><button type="button" class="btn" data-close>${t('cancel')}</button><button class="btn primary" type="submit">${t('create')}</button></div>
      </form>`.value);
    const form = m.el.querySelector('form');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = readSessionForm(form);
      if (!body.participant) { showFieldErrors(form, { participant: 'required' }); return; }
      try {
        const res = await api('/usability/sessions', { method: 'POST', body });
        m.close();
        App.go(`#/usability/${res.session.id}`);
      } catch (ex) {
        if (!showFieldErrors(form, ex.fields)) {
          const err = form.querySelector('[data-error]');
          err.textContent = ex.message;
          err.classList.remove('hidden');
        }
      }
    });
  }

  /* Facilitator screen */
  const timers = {}; // task key -> start time (ms), kept while the page is open

  async function viewSession(main, { params }, query, token) {
    const { session: s, feedback } = await api(`/usability/sessions/${params[0]}`);
    if (App.stale(token)) return;
    const L = s.lang; // task wording in the participant's language
    const fbByTask = feedback.reduce((acc, f) => { (acc[f.taskKey || ''] = acc[f.taskKey || ''] || []).push(f); return acc; }, {});

    main.innerHTML = html`
      <a class="back-link" href="#/usability">${icon('arrowLeft', 'flip')} ${t('usabilityTitle')}</a>
      <div class="page-head">
        <div><h1>${t('usabilitySession')} ${s.participant}</h1><div class="sub">${fmtDate(s.date)} · ${t(`role_${s.participantRole}`)} · ${L === 'fa' ? 'فارسی' : 'English'}${s.device ? ` · ${s.device}` : ''}${s.facilitator ? ` · ${t('facilitator')}: ${s.facilitator.name}` : ''}</div></div>
        <div class="head-actions">
          ${chip(t(`sessionStatus_${s.status}`), s.status === 'completed' ? 'green' : s.status === 'in_progress' ? 'blue' : '')}
          <button class="btn" data-edit>${icon('edit')} ${t('edit')}</button>
          <a class="btn primary" href="#/usability/${s.id}/sus">${icon('clipboard')} ${s.sus ? t('susRedo') : t('susOpen')}</a>
          ${s.status !== 'completed' ? html`<button class="btn" data-complete>${t('markCompleted')}</button>` : ''}
        </div>
      </div>
      <div class="info" style="margin:0 0 16px">${icon('info')}<span>${t('facilitatorTip')}</span></div>
      <div class="grid-2">
        <div class="stack" data-tasks>
          ${s.tasks.map((row, idx) => {
            const task = U.taskByKey(row.key);
            if (!task) return '';
            return html`<article class="card task-card" data-task="${row.key}">
              <div class="task-head"><span class="task-no">${num(idx + 1)}</span><h3>${task.title[L]}</h3>${row.result ? chip(t(`result_${row.result}`), RESULT_TONE[row.result]) : ''}</div>
              <p class="task-scenario" dir="${L === 'fa' ? 'rtl' : 'ltr'}" lang="${L}">${task.scenario[L]}</p>
              <div class="muted small"><b>${t('successWhen')}:</b> <span dir="${L === 'fa' ? 'rtl' : 'ltr'}">${task.success[L]}</span> · ${t('targetTime', { n: task.targetSeconds })}</div>
              <div class="task-controls">
                <div class="timer"><button type="button" class="btn sm" data-timer>${icon('clock')} <span>${timers[row.key] ? t('timerStop') : t('timerStart')}</span></button>
                  <label class="sr-only" for="sec-${row.key}">${t('seconds')}</label><input id="sec-${row.key}" name="seconds" inputmode="numeric" dir="ltr" value="${row.seconds ?? ''}" placeholder="${t('seconds')}"> <span class="muted small">${t('secShort')}</span></div>
                <div class="filters" data-results>${['success', 'with_help', 'failed', 'skipped'].map((r) => html`<button type="button" class="pill ${row.result === r ? 'on' : ''}" data-result="${r}">${t(`result_${r}`)}</button>`)}</div>
              </div>
              <div class="task-controls">
                <label class="muted small" style="display:flex;gap:6px;align-items:center">${t('errorsSeen')} <input name="errorCount" inputmode="numeric" dir="ltr" value="${row.errorCount || 0}" style="width:56px"></label>
                <button type="button" class="btn sm" data-problem>${icon('flag')} ${t('logProblem')}</button>
                ${(fbByTask[row.key] || []).length ? html`<span class="muted small">${t('nReports', { n: fbByTask[row.key].length })}</span>` : ''}
              </div>
              <div class="field"><label for="notes-${row.key}" class="sr-only">${t('observations')}</label><textarea id="notes-${row.key}" name="notes" maxlength="2000" placeholder="${t('observationsPh')}">${row.notes || ''}</textarea></div>
              <div class="muted small saved-note" data-saved></div>
            </article>`;
          })}
        </div>
        <div class="stack">
          <section class="card card-body">
            <h2>${t('susScore')}</h2>
            ${s.sus ? html`<div class="sus-score"><div class="big">${I18n.decimal(s.sus.score)}</div><div>${susLabel(s.sus)}<div class="muted small" style="margin-top:6px">${t('susScaleNote')}</div></div></div>
              <table class="table sus-answers"><tbody>${U.SUS[L].map((q, i) => html`<tr><td class="muted small">${num(i + 1)}</td><td class="small" dir="${L === 'fa' ? 'rtl' : 'ltr'}">${q}</td><td class="num">${num(s.sus.answers[i])}</td></tr>`)}</tbody></table>`
              : html`<p class="muted">${t('susNotYet')}</p><a class="btn primary" href="#/usability/${s.id}/sus">${icon('clipboard')} ${t('susOpen')}</a>`}
          </section>
          <section class="card card-body">
            <h2 style="margin-bottom:8px">${t('sessionNotes')}</h2>
            <div class="field"><textarea name="sessionNotes" maxlength="4000" placeholder="${t('sessionNotesPh')}">${s.notes || ''}</textarea></div>
            <div class="muted small saved-note" data-notes-saved></div>
          </section>
          <section class="card list-card">
            <div class="card-head"><h2>${t('fbReports')}</h2><button class="btn sm" data-problem-general>${icon('flag')} ${t('logProblem')}</button></div>
            ${feedback.length ? feedback.map((f) => html`<div class="item"><div class="item-top">${chip(t(`fbType_${f.type}`))}${chip(t(`sev_${f.severity}`), SEV_TONE[f.severity])}</div><div class="item-text">${txt(f.description)}${f.taskKey && U.taskByKey(f.taskKey) ? html`<span class="muted small"> · ${U.taskByKey(f.taskKey).title[I18n.lang]}</span>` : ''}</div></div>`) : html`<div class="empty">${t('fbNone')}</div>`}
          </section>
        </div>
      </div>`.value;

    const saveTask = async (card, patch) => {
      const note = card.querySelector('[data-saved]');
      try {
        await api(`/usability/sessions/${s.id}/tasks/${card.dataset.task}`, { method: 'PUT', body: patch });
        note.textContent = t('savedAt', { time: UI.timeOf(Date.now()) });
      } catch (ex) {
        note.textContent = ex.message;
        note.classList.add('red');
      }
    };

    const tasksEl = main.querySelector('[data-tasks]');
    tasksEl.addEventListener('click', (e) => {
      const card = e.target.closest('[data-task]');
      if (!card) return;
      const key = card.dataset.task;
      const resBtn = e.target.closest('[data-result]');
      if (resBtn) {
        const on = !resBtn.classList.contains('on');
        card.querySelectorAll('[data-result]').forEach((b) => b.classList.toggle('on', on && b === resBtn));
        saveTask(card, { result: on ? resBtn.dataset.result : '' });
        return;
      }
      if (e.target.closest('[data-timer]')) {
        const label = card.querySelector('[data-timer] span');
        const input = card.querySelector('[name=seconds]');
        if (timers[key]) {
          const sec = Math.round((Date.now() - timers[key]) / 1000);
          delete timers[key];
          clearInterval(timers[`${key}:tick`]);
          input.value = sec;
          label.textContent = t('timerStart');
          saveTask(card, { seconds: sec });
        } else {
          timers[key] = Date.now();
          label.textContent = t('timerStop');
          timers[`${key}:tick`] = setInterval(() => {
            if (!document.body.contains(input)) { clearInterval(timers[`${key}:tick`]); return; }
            input.value = Math.round((Date.now() - timers[key]) / 1000);
          }, 1000);
        }
        return;
      }
      if (e.target.closest('[data-problem]')) openReport({ sessionId: s.id, taskKey: key, page: `#/usability/${s.id}` });
    });
    tasksEl.addEventListener('change', (e) => {
      const card = e.target.closest('[data-task]');
      if (!card || !e.target.name) return;
      const v = e.target.value;
      if (e.target.name === 'notes') saveTask(card, { notes: v });
      if (e.target.name === 'seconds') saveTask(card, { seconds: Jalali.toEnDigits(v) });
      if (e.target.name === 'errorCount') saveTask(card, { errorCount: Jalali.toEnDigits(v) });
    });
    main.querySelector('[name=sessionNotes]').addEventListener('change', async (e) => {
      const note = main.querySelector('[data-notes-saved]');
      try {
        await api(`/usability/sessions/${s.id}`, { method: 'PUT', body: { notes: e.target.value } });
        note.textContent = t('saved');
      } catch (ex) { note.textContent = ex.message; }
    });
    main.querySelector('[data-problem-general]').addEventListener('click', () => openReport({ sessionId: s.id, page: `#/usability/${s.id}` }));
    const complete = main.querySelector('[data-complete]');
    if (complete) {
      complete.addEventListener('click', async () => {
        await api(`/usability/sessions/${s.id}`, { method: 'PUT', body: { status: 'completed' } });
        toast(t('saved'));
        App.render();
      });
    }
    main.querySelector('[data-edit]').addEventListener('click', () => {
      const m = openModal(html`<form novalidate>
        <div class="modal-head"><h2>${t('editSession')}</h2><button type="button" class="icon-btn plain" data-close aria-label="${t('cancel')}">${icon('x')}</button></div>
        <div class="modal-body">${sessionFields(s)}<p class="muted small">${t('roleChangeNote')}</p><div class="form-error hidden" data-error></div></div>
        <div class="modal-foot"><button type="button" class="btn" data-close>${t('cancel')}</button><button class="btn primary" type="submit">${t('save')}</button></div>
      </form>`.value);
      const form = m.el.querySelector('form');
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await api(`/usability/sessions/${s.id}`, { method: 'PUT', body: readSessionForm(form) });
          m.close();
          App.render();
        } catch (ex) {
          if (!showFieldErrors(form, ex.fields)) {
            const err = form.querySelector('[data-error]');
            err.textContent = ex.message;
            err.classList.remove('hidden');
          }
        }
      });
    });
  }

  /* SUS questionnaire – shown to the participant in their test language */
  async function viewSus(main, { params }, query, token) {
    const { session: s } = await api(`/usability/sessions/${params[0]}`);
    if (App.stale(token)) return;
    const L = s.lang;
    const dir = L === 'fa' ? 'rtl' : 'ltr';
    const answers = s.sus ? s.sus.answers.slice() : Array(10).fill(null);
    const tl = (key) => (L === 'fa' ? SUS_FA : SUS_EN)[key]; // the participant's language, not the facilitator's

    main.innerHTML = html`
      <a class="back-link" href="#/usability/${s.id}">${icon('arrowLeft', 'flip')} ${t('usabilitySession')} ${s.participant}</a>
      <form class="card sus-form" dir="${dir}" lang="${L}" novalidate>
        <h1>${tl('susTitle')}</h1>
        <p class="muted">${tl('susIntro')}</p>
        <ol class="sus-list">${U.SUS[L].map((q, i) => html`<li>
          <fieldset><legend><span class="q-no">${L === 'fa' ? Jalali.toFaDigits(i + 1) : i + 1}.</span> ${q}</legend>
          <div class="sus-scale">${U.SCALE[L].map((label, k) => html`<label class="sus-opt"><input type="radio" name="q${i}" value="${k + 1}" ${answers[i] === k + 1 ? raw('checked') : ''}><span class="n">${L === 'fa' ? Jalali.toFaDigits(k + 1) : k + 1}</span><span class="l">${label}</span></label>`)}</div></fieldset>
        </li>`)}</ol>
        <div class="form-error hidden" data-error></div>
        <div class="form-actions"><button class="btn primary" type="submit">${tl('susSubmit')}</button></div>
        <p class="muted small">${tl('susCredit')}</p>
      </form>`.value;

    const form = main.querySelector('form');
    // an answered statement stops being marked as missing straight away
    form.addEventListener('change', (e) => { const li = e.target.closest('.sus-list > li'); if (li) li.classList.remove('missing'); });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const vals = U.SUS[L].map((_, i) => {
        const c = form.querySelector(`input[name=q${i}]:checked`);
        return c ? Number(c.value) : null;
      });
      const missing = vals.map((v, i) => (v === null ? i : -1)).filter((i) => i >= 0);
      form.querySelectorAll('.sus-list > li').forEach((li, i) => li.classList.toggle('missing', missing.includes(i)));
      const err = form.querySelector('[data-error]');
      if (missing.length) {
        err.textContent = tl('susMissing');
        err.classList.remove('hidden');
        form.querySelectorAll('.sus-list > li')[missing[0]].scrollIntoView({ block: 'center', behavior: 'smooth' });
        return;
      }
      try {
        const res = await api(`/usability/sessions/${s.id}/sus`, { method: 'POST', body: { answers: vals } });
        main.innerHTML = html`<div class="card sus-form" dir="${dir}" lang="${L}" style="text-align:center">
          <div class="brand-logo" style="margin:0 auto 12px">${icon('check')}</div>
          <h1>${tl('susThanks')}</h1><p class="muted">${tl('susThanksSub')}</p>
          <p class="muted small" dir="${I18n.lang === 'fa' ? 'rtl' : 'ltr'}">${t('susResultForFacilitator', { score: I18n.decimal(res.sus.score), grade: res.sus.grade })}</p>
          <a class="btn" href="#/usability/${s.id}">${t('backToSession')}</a></div>`.value;
      } catch (ex) {
        err.textContent = ex.message;
        err.classList.remove('hidden');
      }
    });
  }
  // The questionnaire's own wording, so it appears in the participant's language whatever the facilitator's UI language is.
  const SUS_EN = {
    susTitle: 'About your experience', susIntro: 'For each statement, choose how much you agree. Answer quickly; your first reaction is best. There are no right or wrong answers.',
    susSubmit: 'Send answers', susMissing: 'Please answer every statement.', susThanks: 'Thank you!', susThanksSub: 'Your answers have been saved. Please hand the device back to the facilitator.',
    susCredit: 'System Usability Scale (SUS), J. Brooke, 1986.',
  };
  const SUS_FA = {
    susTitle: 'درباره تجربه شما', susIntro: 'برای هر جمله، میزان موافقت خود را انتخاب کنید. سریع پاسخ دهید؛ اولین واکنش شما بهترین است. پاسخ درست یا غلط وجود ندارد.',
    susSubmit: 'ارسال پاسخ‌ها', susMissing: 'لطفاً به همه جمله‌ها پاسخ دهید.', susThanks: 'سپاسگزاریم!', susThanksSub: 'پاسخ‌های شما ذخیره شد. لطفاً دستگاه را به برگزارکننده برگردانید.',
    susCredit: 'مقیاس کاربردپذیری سیستم (SUS)، جان بروک، ۱۹۸۶.',
  };

  /* Printable task cards and SUS form (for paper backup and the participant's copy). */
  async function viewPrint(main, ctx, query) {
    const L = query.lang === 'en' ? 'en' : (query.lang === 'fa' ? 'fa' : I18n.lang);
    const role = query.role === 'manager' ? 'manager' : 'staff';
    const dir = L === 'fa' ? 'rtl' : 'ltr';
    const n = (x) => (L === 'fa' ? Jalali.toFaDigits(x) : x);
    const tasks = U.tasksFor(role);
    main.innerHTML = html`
      <div class="page-head no-print">
        <div><h1>${t('printTasks')}</h1><div class="sub">${t('printSub')}</div></div>
        <div class="head-actions">
          <div class="seg">${['fa', 'en'].map((l) => html`<button data-l="${l}" class="${L === l ? 'on' : ''}">${l === 'fa' ? 'فارسی' : 'English'}</button>`)}</div>
          <div class="seg">${['staff', 'manager'].map((r) => html`<button data-r="${r}" class="${role === r ? 'on' : ''}">${t(`role_${r}`)}</button>`)}</div>
          <button class="btn primary" data-print>${icon('printer')} ${t('print')}</button>
        </div>
      </div>
      <div class="print-sheet" dir="${dir}" lang="${L}">
        ${tasks.map((task, i) => html`<div class="print-card">
          <div class="print-no">${L === 'fa' ? 'وظیفه' : 'Task'} ${n(i + 1)}</div>
          <h2>${task.title[L]}</h2>
          <p>${task.scenario[L]}</p>
          <div class="print-lines">${L === 'fa' ? 'زمان: ________   نتیجه: موفق / با کمک / ناموفق   خطا: ____' : 'Time: ________   Result: success / with help / failed   Errors: ____'}</div>
        </div>`)}
        <div class="print-card page-break">
          <h2>${L === 'fa' ? SUS_FA.susTitle : SUS_EN.susTitle}</h2>
          <p class="small">${L === 'fa' ? SUS_FA.susIntro : SUS_EN.susIntro}</p>
          <table class="print-sus"><thead><tr><th></th>${U.SCALE[L].map((s2, k) => html`<th>${n(k + 1)}<br><span class="small">${s2}</span></th>`)}</tr></thead>
            <tbody>${U.SUS[L].map((q, i) => html`<tr><td>${n(i + 1)}. ${q}</td>${U.SCALE[L].map(() => html`<td class="box">☐</td>`)}</tr>`)}</tbody></table>
          <p class="small muted">${L === 'fa' ? SUS_FA.susCredit : SUS_EN.susCredit}</p>
        </div>
      </div>`.value;
    main.querySelectorAll('[data-l]').forEach((b) => b.addEventListener('click', () => App.go(`#/usability/print?lang=${b.dataset.l}&role=${role}`)));
    main.querySelectorAll('[data-r]').forEach((b) => b.addEventListener('click', () => App.go(`#/usability/print?lang=${L}&role=${b.dataset.r}`)));
    main.querySelector('[data-print]').addEventListener('click', () => window.print());
  }

  /* ---------- Settings › Test data ---------- */
  function testDataTab(body) {
    body.innerHTML = html`<section class="card card-body" style="max-width:720px">
      <h2 style="margin-bottom:8px">${t('testDataTitle')}</h2>
      <p class="muted" style="margin-top:0">${t('testDataText')}</p>
      <ul class="muted small"><li>${t('testDataKeeps')}</li><li>${t('testDataRebuilds')}</li></ul>
      <div class="form-grid" style="grid-template-columns:1fr 1fr;align-items:end">
        ${field(t('testDataLang'), html`<select name="locale"><option value="fa">فارسی</option><option value="en" ${I18n.lang === 'en' ? raw('selected') : ''}>English</option></select>`)}
        <div class="field"><button class="btn danger" data-reset>${icon('refresh')} ${t('testDataReset')}</button></div>
      </div>
    </section>`.value;
    body.querySelector('[data-reset]').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const locale = body.querySelector('[name=locale]').value;
      const ok = await confirmDialog(t('testDataConfirm'), { okLabel: t('testDataReset'), extra: html`<p class="muted" style="margin-top:0">${t('testDataConfirmText')}</p>`.value });
      if (!ok) return;
      btn.disabled = true;
      btn.innerHTML = html`<span class="spinner inline"></span> ${t('working')}`.value;
      try {
        await api('/admin/reset-test-data', { method: 'POST', body: { locale } });
        await App.loadMeta();
        toast(t('testDataDone'));
        App.render();
      } catch (ex) {
        toast(ex.message, { error: true });
        btn.disabled = false;
        btn.textContent = t('testDataReset');
      }
    });
  }

  App.addRoute({ re: /^\/feedback$/, view: viewFeedback, nav: 'feedback' });
  App.addRoute({ re: /^\/usability$/, view: viewUsability, nav: 'usability', perm: 'usability.run' });
  App.addRoute({ re: /^\/usability\/print$/, view: viewPrint, nav: 'usability', perm: 'usability.run' });
  App.addRoute({ re: /^\/usability\/([a-f0-9]{24})$/, view: viewSession, nav: 'usability', perm: 'usability.run' });
  App.addRoute({ re: /^\/usability\/([a-f0-9]{24})\/sus$/, view: viewSus, nav: 'usability', perm: 'usability.run' });
  App.addNav(['feedback', '#/feedback', 'message', 'navFeedback', null, 'reports']);
  App.addNav(['usability', '#/usability', 'clipboard', 'navUsability', 'usability.run', 'feedback']);

  window.Testing = { openReport, testDataTab };
})();
