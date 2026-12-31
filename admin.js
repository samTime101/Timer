/* ==========================================================================
   Until — Admin panel client logic
   ========================================================================== */

(() => {
  'use strict';

  const LOCAL_STORAGE_KEY = 'until.v1';
  const $ = (sel, root = document) => root.querySelector(sel);

  const els = {
    loadingView: $('#loading-view'),
    loginView: $('#login-view'),
    dashboardView: $('#dashboard-view'),
    logoutBtn: $('#logout-btn'),

    loginForm: $('#login-form'),
    loginEmail: $('#login-email'),
    loginPassword: $('#login-password'),
    loginError: $('#login-error'),
    loginSubmit: $('#login-submit'),

    adminEmailLabel: $('#admin-email-label'),
    storageBadge: $('#storage-badge'),
    storageText: $('#storage-text'),
    storageWarning: $('#storage-warning'),

    editorTitle: $('#editor-title'),
    cancelEditBtn: $('#cancel-edit-btn'),
    editorForm: $('#editor-form'),
    editId: $('#edit-id'),
    editTitle: $('#edit-title'),
    editStartDate: $('#edit-start-date'),
    editStartTime: $('#edit-start-time'),
    editEndDate: $('#edit-end-date'),
    editEndTime: $('#edit-end-time'),
    editActive: $('#edit-active'),
    editorError: $('#editor-error'),
    editorSubmitLabel: $('#editor-submit-label'),

    settingSound: $('#setting-sound'),
    importLocalBtn: $('#import-local-btn'),
    clearFinishedBtn: $('#clear-finished-btn'),

    timersSummary: $('#timers-summary'),
    refreshBtn: $('#refresh-btn'),
    list: $('#admin-timers-list'),
    empty: $('#admin-empty'),
    toastRegion: $('#toast-region'),
  };

  let state = {
    timers: [],
    activeId: null,
    sound: true,
    updatedAt: 0,
    storageMode: 'file',
  };
  let toastTimeout = null;

  const fmtMoment = new Intl.DateTimeFormat(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });

  const pad2 = (n) => String(n).padStart(2, '0');

  function toDateValue(ts) {
    const d = new Date(ts);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function toTimeValue(ts) {
    const d = new Date(ts);
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function parseDateTime(dateVal, timeVal) {
    const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateVal);
    const tm = /^(\d{2}):(\d{2})/.exec(timeVal);
    if (!dm || !tm) return null;
    const d = new Date(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), Number(tm[1]), Number(tm[2]), 0, 0);
    return Number.isFinite(d.getTime()) ? d.getTime() : null;
  }

  function formatRemaining(target, now = Date.now()) {
    const total = Math.max(0, Math.ceil((target - now) / 1000));
    if (total === 0) return 'Time’s up';
    const d = Math.floor(total / 86400);
    const h = Math.floor((total % 86400) / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const clock = `${pad2(h)}h ${pad2(m)}m ${pad2(s)}s`;
    return d > 0 ? `${d}d ${clock}` : clock;
  }

  function showToast(message) {
    if (toastTimeout !== null) clearTimeout(toastTimeout);
    els.toastRegion.replaceChildren();
    const el = document.createElement('div');
    el.className = 'toast toast--plain';
    const txt = document.createElement('span');
    txt.className = 'toast__text';
    txt.textContent = message;
    el.append(txt);
    els.toastRegion.append(el);
    toastTimeout = setTimeout(() => {
      el.remove();
      toastTimeout = null;
    }, 4500);
  }

  function setError(el, message) {
    if (!message) {
      el.hidden = true;
      el.textContent = '';
      return;
    }
    el.hidden = false;
    el.textContent = message;
  }

  function updateStorageBadge(mode) {
    els.storageBadge.dataset.mode = mode || 'file';
    if (mode === 'kv') {
      els.storageText.textContent = 'Permanent cloud storage (KV)';
      els.storageWarning.hidden = true;
    } else if (mode === 'readonly-seed') {
      els.storageText.textContent = 'Cloud storage not configured';
      els.storageWarning.hidden = false;
    } else {
      els.storageText.textContent = 'Local file (data/timers.json)';
      els.storageWarning.hidden = true;
    }
  }

  function showView(name) {
    els.loadingView.hidden = name !== 'loading';
    els.loginView.hidden = name !== 'login';
    els.dashboardView.hidden = name !== 'dashboard';
    els.logoutBtn.hidden = name !== 'dashboard';
  }

  function resetEditorDefaults() {
    const now = Date.now();
    const end = now + 60 * 60 * 1000;
    els.editId.value = '';
    els.editTitle.value = '';
    els.editStartDate.value = toDateValue(now);
    els.editStartTime.value = toTimeValue(now);
    els.editEndDate.value = toDateValue(end);
    els.editEndTime.value = toTimeValue(end);
    els.editActive.checked = true;
    els.editorTitle.textContent = 'Add new timer';
    els.editorSubmitLabel.textContent = 'Save timer permanently';
    els.cancelEditBtn.hidden = true;
    setError(els.editorError, '');
  }

  function loadTimerIntoEditor(timer) {
    els.editId.value = timer.id;
    els.editTitle.value = timer.title;
    els.editStartDate.value = toDateValue(timer.start);
    els.editStartTime.value = toTimeValue(timer.start);
    els.editEndDate.value = toDateValue(timer.target);
    els.editEndTime.value = toTimeValue(timer.target);
    els.editActive.checked = state.activeId === timer.id;
    els.editorTitle.textContent = 'Edit timer';
    els.editorSubmitLabel.textContent = 'Update timer';
    els.cancelEditBtn.hidden = false;
    setError(els.editorError, '');
    els.editTitle.focus();
  }

  function renderDashboard() {
    updateStorageBadge(state.storageMode);
    els.settingSound.checked = Boolean(state.sound);

    const now = Date.now();
    const count = state.timers.length;
    const activeCount = state.timers.filter((t) => t.target > now).length;
    const finishedCount = count - activeCount;

    els.timersSummary.textContent =
      count === 0
        ? 'No published timers'
        : `${count} total · ${activeCount} active · ${finishedCount} finished`;

    els.clearFinishedBtn.disabled = finishedCount === 0;
    els.empty.hidden = count > 0;
    els.list.replaceChildren();

    const sorted = [...state.timers].sort((a, b) => {
      const aFin = a.target <= now;
      const bFin = b.target <= now;
      if (aFin !== bFin) return aFin ? 1 : -1;
      return aFin ? b.target - a.target : a.target - b.target;
    });

    for (const timer of sorted) {
      const isActive = timer.id === state.activeId;
      const isFinished = timer.target <= now;

      const item = document.createElement('article');
      item.className = 'admin-item' + (isActive ? ' is-active' : '');

      const top = document.createElement('div');
      top.className = 'admin-item__top';

      const title = document.createElement('h3');
      title.className = 'admin-item__title';
      title.textContent = timer.title;

      const badge = document.createElement('span');
      badge.className = 'admin-badge';
      if (isActive) {
        badge.classList.add('admin-badge--active');
        badge.textContent = 'Active hero';
      } else if (isFinished) {
        badge.classList.add('admin-badge--finished');
        badge.textContent = 'Finished';
      } else {
        badge.textContent = 'Upcoming';
      }

      top.append(title, badge);

      const range = document.createElement('p');
      range.className = 'admin-item__range';
      range.textContent = `${fmtMoment.format(new Date(timer.start))} → ${fmtMoment.format(new Date(timer.target))}`;

      const clock = document.createElement('p');
      clock.className = 'admin-item__clock';
      clock.dataset.target = String(timer.target);
      clock.textContent = formatRemaining(timer.target, now);

      const actions = document.createElement('div');
      actions.className = 'admin-item__actions';

      if (!isActive) {
        const setBtn = document.createElement('button');
        setBtn.type = 'button';
        setBtn.className = 'admin-btn admin-btn--primary';
        setBtn.textContent = 'Set active';
        setBtn.addEventListener('click', () => setActiveTimer(timer.id));
        actions.append(setBtn);
      }

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'admin-btn';
      editBtn.textContent = 'Edit';
      editBtn.addEventListener('click', () => loadTimerIntoEditor(timer));

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'admin-btn admin-btn--danger';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', () => deleteTimer(timer.id, timer.title));

      actions.append(editBtn, delBtn);
      item.append(top, range, clock, actions);
      els.list.append(item);
    }
  }

  async function apiJson(url, options = {}) {
    const res = await fetch(url, {
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  async function loadTimers() {
    const data = await apiJson('/api/timers', { method: 'GET' });
    state = data;
    renderDashboard();
  }

  async function saveFullState(next, message) {
    const data = await apiJson('/api/timers', {
      method: 'PUT',
      body: JSON.stringify(next),
    });
    state = data;
    renderDashboard();
    if (message) showToast(message);
  }

  async function setActiveTimer(id) {
    try {
      await saveFullState(
        { timers: state.timers, activeId: id, sound: state.sound },
        'Active hero countdown updated.'
      );
    } catch (err) {
      showToast(err.message);
    }
  }

  async function deleteTimer(id, title) {
    try {
      const data = await apiJson(`/api/timers?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      state = data;
      if (els.editId.value === id) resetEditorDefaults();
      renderDashboard();
      showToast(`Deleted "${title}".`);
    } catch (err) {
      showToast(err.message);
    }
  }

  async function handleLogin(event) {
    event.preventDefault();
    setError(els.loginError, '');
    const email = els.loginEmail.value.trim();
    const password = els.loginPassword.value;
    if (!email || !password) {
      setError(els.loginError, 'Enter both email and password.');
      return;
    }

    els.loginSubmit.disabled = true;
    try {
      const res = await apiJson('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      els.adminEmailLabel.textContent = `Signed in as ${res.email}`;
      els.loginPassword.value = '';
      showView('dashboard');
      resetEditorDefaults();
      await loadTimers();
      showToast('Signed in to admin panel.');
    } catch (err) {
      setError(els.loginError, err.message);
    } finally {
      els.loginSubmit.disabled = false;
    }
  }

  async function handleLogout() {
    try {
      await apiJson('/api/admin/logout', { method: 'POST' });
    } catch (err) {
      // Ignore network errors on logout.
    }
    showView('login');
    showToast('Signed out.');
  }

  async function handleEditorSubmit(event) {
    event.preventDefault();
    setError(els.editorError, '');

    const title = els.editTitle.value.trim();
    const start = parseDateTime(els.editStartDate.value, els.editStartTime.value);
    const target = parseDateTime(els.editEndDate.value, els.editEndTime.value);

    if (!title) {
      setError(els.editorError, 'Please enter a timer title.');
      return;
    }
    if (start === null || target === null) {
      setError(els.editorError, 'Please enter valid start and end dates/times.');
      return;
    }
    if (start >= target) {
      setError(els.editorError, 'Start time must be before end time.');
      return;
    }

    const editId = els.editId.value.trim();
    const payload = {
      id: editId || undefined,
      title,
      start,
      target,
      setActive: els.editActive.checked,
    };

    try {
      const data = await apiJson('/api/timers', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      state = data;
      renderDashboard();
      resetEditorDefaults();
      showToast(editId ? 'Timer updated permanently.' : 'Timer saved permanently.');
    } catch (err) {
      setError(els.editorError, err.message);
    }
  }

  async function handleSoundChange() {
    try {
      await saveFullState(
        { timers: state.timers, activeId: state.activeId, sound: els.settingSound.checked },
        els.settingSound.checked ? 'Default chime turned on.' : 'Default chime turned off.'
      );
    } catch (err) {
      showToast(err.message);
      els.settingSound.checked = Boolean(state.sound);
    }
  }

  async function handleImportLocal() {
    let raw;
    try {
      raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    } catch (err) {
      showToast('Could not read local browser storage.');
      return;
    }
    if (!raw) {
      showToast('No saved timers found in this browser.');
      return;
    }
    let local;
    try {
      local = JSON.parse(raw);
    } catch (err) {
      showToast('Local timer data is invalid.');
      return;
    }
    if (!local || !Array.isArray(local.timers) || !local.timers.length) {
      showToast('No saved timers found in this browser.');
      return;
    }

    const merged = new Map(state.timers.map((t) => [t.id, t]));
    for (const item of local.timers) {
      if (item && item.id) merged.set(item.id, item);
    }

    try {
      await saveFullState(
        {
          timers: Array.from(merged.values()),
          activeId: local.activeId || state.activeId,
          sound: typeof local.sound === 'boolean' ? local.sound : state.sound,
        },
        `Imported ${local.timers.length} timer(s) permanently.`
      );
    } catch (err) {
      showToast(err.message);
    }
  }

  async function handleClearFinished() {
    try {
      const data = await apiJson('/api/timers?clearFinished=1', { method: 'DELETE' });
      state = data;
      renderDashboard();
      showToast('Cleared finished timers.');
    } catch (err) {
      showToast(err.message);
    }
  }

  function tickClocks() {
    const now = Date.now();
    for (const el of els.list.querySelectorAll('.admin-item__clock')) {
      const target = Number(el.dataset.target);
      if (Number.isFinite(target)) {
        el.textContent = formatRemaining(target, now);
      }
    }
  }

  async function init() {
    els.loginForm.addEventListener('submit', handleLogin);
    els.logoutBtn.addEventListener('click', handleLogout);
    els.editorForm.addEventListener('submit', handleEditorSubmit);
    els.cancelEditBtn.addEventListener('click', resetEditorDefaults);
    els.settingSound.addEventListener('change', handleSoundChange);
    els.importLocalBtn.addEventListener('click', handleImportLocal);
    els.clearFinishedBtn.addEventListener('click', handleClearFinished);
    els.refreshBtn.addEventListener('click', () => loadTimers().catch((e) => showToast(e.message)));

    setInterval(tickClocks, 1000);

    try {
      const session = await apiJson('/api/admin/session', { method: 'GET' });
      if (session.authenticated) {
        els.adminEmailLabel.textContent = `Signed in as ${session.email}`;
        showView('dashboard');
        resetEditorDefaults();
        await loadTimers();
      } else {
        showView('login');
      }
    } catch (err) {
      showView('login');
      setError(els.loginError, 'Could not reach the admin API. Run the server with `npm start` or deploy to Vercel.');
    }
  }

  init();
})();
