/*
 * Manager overview (Week 9): team totals, each staff member's workload and status, the overdue
 * follow-ups with one-click reassignment, last week's call outcomes and recent changes (audit log).
 */
(function () {
  const { t, num } = I18n;
  const {
    html, icon, api, toast, chip, fmtDate, fmtPhone, describe, initials, openModal, productChip,
  } = UI;

  // Status: icon + label + colour, never colour alone.
  const STATUS = {
    behind: { tone: 'red', icon: 'info' },
    notStarted: { tone: 'amber', icon: 'clock' },
    onTrack: { tone: 'blue', icon: 'phone' },
    clear: { tone: 'green', icon: 'check' },
  };

  function statusChip(status) {
    const s = STATUS[status];
    return html`<span class="chip ${s.tone}">${icon(s.icon, 'ic12')} ${t(`status_${status}`)}</span>`;
  }

  function tile(label, value, sub, tone = '') {
    return html`<div class="card stat"><div class="stat-label">${label}</div><div class="stat-value ${tone}">${num(value)}</div><div class="stat-sub">${sub}</div></div>`;
  }

  /** Done vs still open today, as a thin single-colour meter with the numbers written out. */
  function progress(done, open) {
    const total = done + open;
    const pct = total ? Math.round((done / total) * 100) : 100;
    return html`<div class="meter" title="${t('meterTitle', { done, total })}"><div class="meter-track"><div class="meter-fill" style="width:${pct}%"></div></div><span class="meter-txt">${num(done)}/${num(total)}</span></div>`;
  }

  function lastActivity(iso) {
    if (!iso) return html`<span class="muted">${t('noCallsYet')}</span>`;
    const day = UI.dayOf(iso);
    return day === App.today() ? `${t('today')} ${UI.timeOf(iso)}` : fmtDate(day, 'short');
  }

  /** The change-log line in the reader's language: Jalali dates, translated statuses; older entries fall back to the stored summary. */
  function auditText(a) {
    const d = a.details;
    if (!d) return I18n.txt(a.summary || '');
    if (a.action === 'testdata.reset') return `${t('testDataDone')} (${d.locale === 'fa' ? 'فارسی' : 'English'})`;
    if (d.from === undefined || d.to === undefined) return I18n.txt(a.summary || '');
    const label = (v) => {
      if (d.kind === 'policyStatus') return t(v);
      if (d.kind === 'feedbackStatus') return t(`fbStatus_${v}`);
      return v || '?';
    };
    const arrow = I18n.lang === 'fa' ? '←' : '→';
    return I18n.txt(`${d.name || ''}${d.date ? ` (${fmtDate(d.date, 'short')})` : ''}: ${label(d.from)} ${arrow} ${label(d.to)}`);
  }

  async function viewOverview(main, ctx, query, token) {
    const staffFilter = query.staff || '';
    const data = await api(`/overview${staffFilter ? `?staff=${encodeURIComponent(staffFilter)}` : ''}`);
    if (App.stale(token)) return;
    const s = data.totals;
    const maxOutcome = Math.max(1, ...data.outcomesWeek.map((o) => o.n));
    const staffOptions = App.state.meta.staff;

    main.innerHTML = html`
      <div class="page-head">
        <div><h1>${t('overview')}</h1><div class="sub">${fmtDate(data.today, 'full')} · ${t('overviewSub')}</div></div>
        <div class="head-actions"><button class="btn" data-reload>${icon('refresh')} ${t('refresh')}</button></div>
      </div>
      <div class="stats">
        ${tile(t('teamDueToday'), s.dueToday, t('teamDoneToday', { n: s.doneToday }))}
        ${tile(t('teamOverdue'), s.overdue, s.behind ? t('staffBehind', { n: s.behind }) : t('overdueFollowUpsSub'), s.overdue ? 'red' : '')}
        ${tile(t('teamCallsToday'), s.callsToday, t('callsThisWeek', { n: s.callsWeek }))}
        ${tile(t('renewals30'), s.renewals30, s.expiredNotRenewed ? t('expiredNotRenewed', { n: s.expiredNotRenewed }) : t('oneYearPolicies'), 'amber')}
      </div>

      <section class="card" style="margin-bottom:18px">
        <div class="card-head"><h2>${t('staffWorkload')}</h2><span class="muted small">${t('statusRules', { n: data.thresholds.behindOverdue, d: data.thresholds.behindOldestDays, time: num(data.thresholds.notStartedAfter) })}</span></div>
        <div class="table-wrap"><table class="table">
          <thead><tr>
            <th>${t('staffMember')}</th><th>${t('status')}</th><th>${t('todayProgress')}</th><th class="num">${t('colOverdue')}</th>
            <th class="num">${t('colOldest')}</th><th class="num">${t('colCallsToday')}</th><th class="num">${t('colCallsWeek')}</th>
            <th class="num">${t('colNext7')}</th><th class="num">${t('colClients')}</th><th>${t('colLastCallAt')}</th><th></th>
          </tr></thead>
          <tbody>${data.staff.length ? data.staff.map((r) => html`<tr>
            <td><div class="client-cell"><div class="avatar">${initials(...r.name.split(' '))}</div><div><div style="font-weight:600">${r.name}</div><div class="muted small">${r.title || t(`role_${r.role}`)}</div></div></div></td>
            <td>${statusChip(r.status)}</td>
            <td>${progress(r.doneToday, r.dueToday + r.overdue)}</td>
            <td class="num ${r.overdue ? 'red' : ''}">${num(r.overdue)}</td>
            <td class="num">${r.overdue ? t('nDays', { n: r.oldestOverdueDays }) : '—'}</td>
            <td class="num">${num(r.callsToday)}</td>
            <td class="num">${num(r.callsWeek)}</td>
            <td class="num">${num(r.next7Days)}</td>
            <td class="num">${num(r.clients)}</td>
            <td class="muted small">${lastActivity(r.lastCallAt)}</td>
            <td style="text-align:end;white-space:nowrap"><a class="btn sm" href="#/overview?staff=${r.id}" title="${t('showOverdueOf', { name: r.name })}">${t('overdueList')}</a> <a class="btn sm" href="#/today" data-today-of="${r.id}">${t('navToday')}</a></td>
          </tr>`) : html`<tr><td colspan="11"><div class="empty">${t('noStaffYet')}</div></td></tr>`}</tbody>
        </table></div>
      </section>

      <div class="grid-2">
        <section class="card">
          <div class="card-head">
            <h2>${t('overdueFollowUps')} <span class="muted small">(${num(data.overdue.length)})</span></h2>
            <select class="staff-select" data-filter-staff aria-label="${t('allStaff')}">
              <option value="">${t('allStaff')}</option>
              ${staffOptions.map((o) => html`<option value="${o.id}" ${String(o.id) === staffFilter ? html`selected` : ''}>${o.name}</option>`)}
            </select>
          </div>
          <div class="muted small" style="padding:10px 18px 0">${t('overdueExplain')}</div>
          <ul class="rows" data-overdue>${data.overdue.length ? data.overdue.map((i) => html`<li class="row">
            <div class="avatar">${initials(i.client.firstName, i.client.lastName)}</div>
            <div class="row-main">
              <div class="row-name"><a href="#/clients/${i.client.id}">${i.client.firstName} ${i.client.lastName}</a></div>
              <div class="row-meta">${productChip(i.policy)}<span>${describe(i)}</span><span>· ${i.assignedTo ? i.assignedTo.name : ''}</span></div>
            </div>
            <div class="row-side">
              <span class="chip red">${i.late === 1 ? t('lateOneDay') : t('lateNDays', { n: i.late })}</span>
              <span class="phone ltr">${fmtPhone(i.client.mobile)}</span>
              <button class="btn sm" data-reassign="${i.id}">${icon('users')} ${t('reassign')}</button>
            </div>
          </li>`) : html`<li class="empty">${t('noOverdue')}</li>`}</ul>
        </section>

        <div class="stack">
          <section class="card">
            <div class="card-head"><h2>${t('outcomesWeek')}</h2><span class="muted small">${t('callsThisWeek', { n: s.callsWeek })}</span></div>
            <div class="card-body">
              ${data.outcomesWeek.map((o) => html`<div class="hbar" title="${t(`outcome_${o.outcome}`)}: ${num(o.n)}">
                <span class="hbar-label">${t(`outcome_${o.outcome}`)}</span>
                <span class="hbar-track"><span class="hbar-fill" style="width:${(o.n / maxOutcome) * 100}%"></span></span>
                <span class="hbar-val">${num(o.n)}</span>
              </div>`)}
            </div>
          </section>
          ${data.audit.length ? html`<section class="card list-card">
            <div class="card-head"><h2>${t('recentChanges')}</h2></div>
            ${data.audit.map((a) => html`<div class="item">
              <div class="item-top"><span class="chip">${t(`audit_${a.action.replace('.', '_')}`) !== `audit_${a.action.replace('.', '_')}` ? t(`audit_${a.action.replace('.', '_')}`) : a.action}</span><span>${lastActivity(a.at)}${a.userName ? ` · ${a.userName}` : ''}</span></div>
              <div class="item-text">${auditText(a)}</div>
            </div>`)}
          </section>` : ''}
        </div>
      </div>`.value;

    main.querySelector('[data-reload]').addEventListener('click', () => App.render());
    main.querySelector('[data-filter-staff]').addEventListener('change', (e) => App.go(`#/overview${e.target.value ? `?staff=${e.target.value}` : ''}`));
    main.querySelectorAll('[data-today-of]').forEach((a) => a.addEventListener('click', () => {
      App.state.staffFilter = a.dataset.todayOf;
      localStorage.setItem('yaadavar.staff', a.dataset.todayOf);
    }));
    main.querySelector('[data-overdue]').addEventListener('click', (e) => {
      const b = e.target.closest('[data-reassign]');
      if (!b) return;
      const item = data.overdue.find((i) => String(i.id) === b.dataset.reassign);
      openReassign(item, data.staff);
    });
  }

  function openReassign(item, staffRows) {
    const byId = Object.fromEntries(staffRows.map((r) => [String(r.id), r]));
    const options = App.state.meta.staff.filter((s) => !item.assignedTo || String(s.id) !== String(item.assignedTo.id));
    const m = openModal(html`
      <form novalidate>
        <div class="modal-head"><div><h2>${t('reassignTitle')}</h2><div class="sub">${item.client.firstName} ${item.client.lastName} · ${describe(item)}</div></div>
          <button type="button" class="icon-btn plain" data-close aria-label="${t('cancel')}">${icon('x')}</button></div>
        <div class="modal-body">
          <p class="muted" style="margin-top:0">${t('reassignFrom', { name: item.assignedTo ? item.assignedTo.name : '—' })}</p>
          <div class="field"><label for="ra-to">${t('reassignTo')}</label>
            <select id="ra-to" name="to">${options.map((s) => {
              const w = byId[String(s.id)];
              const load = w ? t('loadHint', { due: w.dueToday + w.overdue }) : '';
              return html`<option value="${s.id}">${s.name}${load ? ` · ${load}` : ''}</option>`;
            })}</select>
          </div>
          <div class="form-error hidden" data-error style="margin-top:12px"></div>
        </div>
        <div class="modal-foot"><button type="button" class="btn" data-close>${t('cancel')}</button><button class="btn primary" type="submit">${t('reassign')}</button></div>
      </form>`.value);
    const form = m.el.querySelector('form');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = form.querySelector('[type=submit]');
      btn.disabled = true;
      try {
        const res = await api(`/followups/${item.id}/reassign`, { method: 'POST', body: { assignedTo: form.to.value } });
        m.close();
        toast(t('reassigned', { name: res.followUp.assignedTo.name }));
        App.render();
      } catch (ex) {
        btn.disabled = false;
        const err = form.querySelector('[data-error]');
        err.textContent = ex.message;
        err.classList.remove('hidden');
      }
    });
  }

  App.addRoute({ re: /^\/overview$/, view: viewOverview, nav: 'overview', perm: 'overview.view' });
  App.addNav(['overview', '#/overview', 'layout', 'navOverview', 'overview.view', 'today']);
})();
