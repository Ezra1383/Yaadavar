/*
 * Desktop pop-up and sound alerts (Week 9).
 *
 * Every minute the page asks /api/alerts for the signed-in user's due follow-ups. It alerts on:
 *   - the first check of the day: a summary ("8 calls today, 2 from earlier days"; managers also get the team backlog);
 *   - follow-ups that came due since the last check (new reminders, work moved to this user by a manager);
 *   - timed call-backs ("call back tomorrow at 10:30") when their time comes.
 * Each alert plays a short chime (if sound is on), shows an in-app pop-up, and when the portal is in the
 * background shows a desktop notification (if allowed). What was already announced is remembered per
 * user and day in localStorage, so a reload does not repeat it.
 */
(function () {
  const { t, num } = I18n;
  const { html, icon, api, toast, describe, openModal } = UI;

  const POLL_MS = 60 * 1000;
  let timer = null;
  let data = null;
  let slot = null;
  let audioCtx = null;
  let running = false;
  const recent = []; // alerts shown this session, newest first

  const me = () => window.App && App.state.me;
  const prefs = () => (me() && me().alertPrefs) || { sound: true, desktop: true };
  const canDesktop = () => 'Notification' in window && window.isSecureContext;
  const nameOf = (i) => `${i.client.firstName} ${i.client.lastName}`;

  /* ---------- Sound: a short two-note chime made with Web Audio (no sound file needed) ---------- */
  function unlockAudio() {
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch (e) { audioCtx = null; }
  }
  // Browsers only allow sound after the user has clicked or typed on the page once.
  ['pointerdown', 'keydown'].forEach((ev) => document.addEventListener(ev, unlockAudio, { once: true, capture: true }));

  function chime(urgent = false) {
    if (!audioCtx) return;
    const notes = urgent ? [988, 784, 988] : [880, 660];
    const t0 = audioCtx.currentTime + 0.02;
    notes.forEach((freq, k) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = t0 + k * 0.22;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.35);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(start);
      osc.stop(start + 0.4);
    });
  }

  /* ---------- In-app pop-up ---------- */
  function popupRoot() {
    let root = document.getElementById('alert-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'alert-root';
      root.setAttribute('aria-live', 'assertive');
      document.body.appendChild(root);
    }
    return root;
  }

  function showPopup(a) {
    const el = document.createElement('div');
    el.className = `alert-pop ${a.urgent ? 'urgent' : ''}`;
    el.setAttribute('role', 'alert');
    el.innerHTML = html`
      <div class="alert-ic">${icon(a.urgent ? 'phone' : 'bellRing')}</div>
      <div class="alert-txt"><div class="alert-title">${a.title}</div>${a.body ? html`<div class="alert-body">${a.body}</div>` : ''}</div>
      <div class="alert-actions">
        ${a.href ? html`<button class="btn sm primary" data-open>${t('open')}</button>` : ''}
        <button class="icon-btn plain" data-dismiss aria-label="${t('dismiss')}">${icon('x')}</button>
      </div>`.value;
    const close = () => el.remove();
    el.querySelector('[data-dismiss]').addEventListener('click', close);
    const open = el.querySelector('[data-open]');
    if (open) open.addEventListener('click', () => { close(); location.hash = a.href; });
    popupRoot().prepend(el);
    // timed call-backs stay until dismissed; other pop-ups fade after 20 seconds
    if (!a.urgent) setTimeout(close, 20000);
    const all = popupRoot().children;
    while (all.length > 4) all[all.length - 1].remove();
  }

  /* ---------- Desktop notification ---------- */
  function showDesktop(a, force) {
    if (!prefs().desktop || !canDesktop() || Notification.permission !== 'granted') return false;
    if (!force && !document.hidden && document.hasFocus()) return false; // the in-app pop-up is enough
    try {
      const n = new Notification(a.title, {
        body: a.body || '', tag: a.tag || undefined, lang: I18n.lang, dir: I18n.lang === 'fa' ? 'rtl' : 'ltr', requireInteraction: Boolean(a.urgent),
      });
      n.onclick = () => { window.focus(); if (a.href) location.hash = a.href; n.close(); };
      return true;
    } catch (e) { return false; }
  }

  function notify(a, { force = false } = {}) {
    recent.unshift({ ...a, at: new Date() });
    recent.length = Math.min(recent.length, 20);
    if (prefs().sound) chime(a.urgent);
    showPopup(a);
    showDesktop(a, force);
  }

  /* ---------- What is new since the last check ---------- */
  const storeKey = (day) => `yaadavar.alerted.${me().id}.${day}`;
  function loadSeen(day) {
    const raw = localStorage.getItem(storeKey(day));
    return raw === null ? null : new Set(JSON.parse(raw));
  }
  function saveSeen(day, set) {
    localStorage.setItem(storeKey(day), JSON.stringify([...set].slice(-500)));
    // forget earlier days
    Object.keys(localStorage).filter((k) => k.startsWith(`yaadavar.alerted.${me().id}.`) && k !== storeKey(day)).forEach((k) => localStorage.removeItem(k));
  }

  /** quiet: the user just saved something themselves; take note of new untimed items without announcing them. */
  function evaluate(quiet = false) {
    const { today, now, items } = data;
    const isReady = (i) => !(i.dueTime && i.dueDate === today && i.dueTime > now);
    const ready = items.filter(isReady);
    let seen = loadSeen(today);

    if (seen === null) {
      // first check today: one summary instead of an alert per item
      seen = new Set(ready.map((i) => i.id));
      saveSeen(today, seen);
      const parts = [];
      if (data.counts.due) parts.push(data.counts.due === 1 ? t('alertOneCall') : t('alertNCalls', { n: data.counts.due }));
      if (data.counts.overdue) parts.push(t('alertFromEarlier', { n: data.counts.overdue }));
      if (data.counts.timedLater) parts.push(t('alertTimedLater', { n: data.counts.timedLater }));
      if (data.team && data.team.overdue) {
        const top = data.team.staff[0];
        parts.push(t('alertTeamOverdue', { n: data.team.overdue, name: top ? top.name : '', m: top ? top.overdue : 0 }));
      }
      if (parts.length) {
        notify({ title: t('alertSummaryTitle'), body: parts.join(I18n.lang === 'fa' ? '؛ ' : ' · '), href: data.team && !data.counts.due ? '#/overview' : '#/today', tag: `summary-${today}` });
      }
      return;
    }

    const fresh = ready.filter((i) => !seen.has(String(i.id)) && !seen.has(i.id));
    if (!fresh.length) return;
    fresh.forEach((i) => seen.add(i.id));
    saveSeen(today, seen);

    fresh.filter((i) => i.dueTime && i.dueDate === today).forEach((i) => notify({
      title: t('alertCallbackNow', { time: num(i.dueTime) }),
      body: `${nameOf(i)} · ${describe(i)}`,
      href: `#/clients/${i.client.id}`,
      tag: String(i.id),
      urgent: true,
    }));
    const others = fresh.filter((i) => !(i.dueTime && i.dueDate === today));
    if (quiet) return;
    if (others.length === 1) {
      const i = others[0];
      notify({ title: t('alertNewFollowUp'), body: `${nameOf(i)} · ${describe(i)}`, href: `#/clients/${i.client.id}`, tag: String(i.id) });
    } else if (others.length > 1) {
      const names = others.slice(0, 3).map(nameOf).join(I18n.lang === 'fa' ? '، ' : ', ');
      notify({ title: t('alertNewFollowUps', { n: others.length }), body: others.length > 3 ? `${names}…` : names, href: '#/today', tag: `batch-${Date.now()}` });
    }
  }

  async function poll(quiet = false) {
    if (!me()) return;
    try {
      data = await api('/alerts');
    } catch (e) {
      return; // offline or signed out: the banner / sign-in screen says so
    }
    if (!me()) return;
    try { evaluate(quiet === true); } catch (e) { console.error(e); }
    renderBell();
  }

  /* ---------- Bell in the sidebar ---------- */
  function renderBell() {
    if (!slot || !document.body.contains(slot)) return;
    const n = data ? data.counts.due : 0;
    const label = data ? t('alertBellLabel', { n }) : t('alerts');
    slot.innerHTML = html`<button class="icon-btn" data-bell-open title="${label}" aria-label="${label}">${icon('bell')}${n ? html`<span class="badge">${num(n > 99 ? '99+' : n)}</span>` : ''}</button>`.value;
    slot.querySelector('[data-bell-open]').addEventListener('click', openPanel);
  }

  async function savePrefs(patch) {
    const res = await api('/auth/me', { method: 'PATCH', body: { alertPrefs: patch } });
    App.state.me.alertPrefs = res.user.alertPrefs;
  }

  function permissionText() {
    if (!('Notification' in window)) return { text: t('desktopUnsupported'), tone: 'amber' };
    if (!window.isSecureContext) return { text: t('desktopNeedsHttps'), tone: 'amber' };
    if (Notification.permission === 'granted') return { text: t('desktopAllowed'), tone: 'green' };
    if (Notification.permission === 'denied') return { text: t('desktopBlocked'), tone: 'red' };
    return { text: t('desktopNotYet'), tone: 'amber' };
  }

  function openPanel() {
    unlockAudio();
    const d = data || { counts: { due: 0, overdue: 0, timedLater: 0 }, items: [], today: App.today(), now: '' };
    const p = prefs();
    const perm = permissionText();
    const dueItems = d.items.filter((i) => !(i.dueTime && i.dueDate === d.today && i.dueTime > d.now));
    const later = d.items.filter((i) => i.dueTime && i.dueDate === d.today && i.dueTime > d.now);
    const itemLi = (i) => html`<li><a href="#/clients/${i.client.id}" data-close-panel><b>${nameOf(i)}</b></a>${i.dueTime ? html` <span class="chip blue">${icon('clock', 'ic12')} ${num(i.dueTime)}</span>` : ''}<div class="muted small">${describe(i)}</div></li>`;

    const m = openModal(html`
      <div class="modal-head"><div><h2>${t('alerts')}</h2><div class="sub">${t('alertsSub')}</div></div>
        <button type="button" class="icon-btn plain" data-close aria-label="${t('cancel')}">${icon('x')}</button></div>
      <div class="modal-body">
        <div class="alert-counts">
          <div><div class="v">${num(d.counts.due)}</div><div class="k">${t('alertDueNow')}</div></div>
          <div><div class="v ${d.counts.overdue ? 'red' : ''}">${num(d.counts.overdue)}</div><div class="k">${t('alertEarlierDays')}</div></div>
          <div><div class="v">${num(d.counts.timedLater)}</div><div class="k">${t('alertLaterToday')}</div></div>
        </div>
        ${d.team ? html`<div class="info ${d.team.overdue ? 'warn' : ''}">${icon('users')}<span>${d.team.overdue
          ? t('alertTeamLine', { n: d.team.overdue, who: d.team.staff.slice(0, 3).map((s) => `${s.name} (${num(s.overdue)})`).join(I18n.lang === 'fa' ? '، ' : ', ') })
          : t('alertTeamClear')} <a href="#/overview" data-close-panel>${t('openOverview')}</a></span></div>` : ''}
        ${dueItems.length ? html`<div class="label">${t('alertDueList')}</div><ul class="alert-list">${dueItems.slice(0, 8).map(itemLi)}</ul>${dueItems.length > 8 ? html`<a href="#/today" data-close-panel class="small">${t('andMore', { n: dueItems.length - 8 })}</a>` : ''}` : html`<p class="muted">${t('alertNothingDue')}</p>`}
        ${later.length ? html`<div class="label">${t('alertLaterList')}</div><ul class="alert-list">${later.map(itemLi)}</ul>` : ''}
        <div class="label">${t('alertSettings')}</div>
        <div class="alert-settings">
          <label class="switch-row"><input type="checkbox" name="sound" ${p.sound ? html`checked` : ''}> <span><b>${t('alertSound')}</b><span class="muted small">${t('alertSoundHint')}</span></span></label>
          <label class="switch-row"><input type="checkbox" name="desktop" ${p.desktop ? html`checked` : ''}> <span><b>${t('alertDesktop')}</b><span class="muted small">${t('alertDesktopHint')}</span></span></label>
          <div class="perm-row"><span class="chip ${perm.tone}">${perm.text}</span>
            ${canDesktop() && Notification.permission === 'default' ? html`<button class="btn sm" data-allow>${t('allowDesktop')}</button>` : ''}
          </div>
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn" data-test>${icon('bellRing')} ${t('alertTest')}</button>
        <button class="btn primary" data-close>${t('done')}</button>
      </div>`.value);

    m.el.querySelectorAll('[data-close-panel]').forEach((a) => a.addEventListener('click', () => m.close()));
    m.el.querySelectorAll('input[type=checkbox]').forEach((cb) => cb.addEventListener('change', async () => {
      try {
        await savePrefs({ [cb.name]: cb.checked });
        toast(t('saved'));
        if (cb.name === 'desktop' && cb.checked && canDesktop() && Notification.permission === 'default') {
          await Notification.requestPermission();
          m.close();
          openPanel();
        }
      } catch (e) {
        cb.checked = !cb.checked;
        toast(e.message, { error: true });
      }
    }));
    const allow = m.el.querySelector('[data-allow]');
    if (allow) {
      allow.addEventListener('click', async () => {
        const r = await Notification.requestPermission();
        if (r === 'granted' && !prefs().desktop) await savePrefs({ desktop: true }).catch(() => {});
        m.close();
        openPanel();
      });
    }
    m.el.querySelector('[data-test]').addEventListener('click', () => {
      unlockAudio();
      notify({ title: t('alertTestTitle'), body: t('alertTestBody'), href: '#/today', tag: 'test' }, { force: true });
    });
  }

  function onVisible() { if (!document.hidden && running) poll(); }

  window.Alerts = {
    start() {
      if (running) return;
      running = true;
      poll();
      timer = setInterval(poll, POLL_MS);
      document.addEventListener('visibilitychange', onVisible);
    },
    stop() {
      running = false;
      clearInterval(timer);
      timer = null;
      data = null;
      document.removeEventListener('visibilitychange', onVisible);
      const root = document.getElementById('alert-root');
      if (root) root.innerHTML = '';
    },
    /** After the user's own change (a logged call): update the bell without announcing what they just created. */
    refresh() { if (running) poll(true); },
    mount(el) { slot = el; renderBell(); },
    recent: () => recent.slice(),
  };
})();
