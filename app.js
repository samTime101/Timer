/* ==========================================================================
   Until — countdown timer
   Everything runs client-side. Timers are saved to localStorage, so they
   survive refreshes and closed tabs on the same browser.
   ========================================================================== */

(() => {
  'use strict';

  const STORAGE_KEY = 'until.v1';
  const DAY_MS = 86400000;
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const $ = (selector, root = document) => root.querySelector(selector);

  const els = {
    nowDate: $('#now-date'),
    nowTime: $('#now-time'),

    hero: $('.hero'),
    heroEyebrow: $('#hero-eyebrow'),
    heroTitle: $('#hero-title'),
    heroSub: $('#hero-sub'),
    heroMeta: $('#hero-meta'),
    heroActions: $('#hero-actions'),
    countdown: $('#countdown'),
    cdDays: $('#cd-days'),
    cdHours: $('#cd-hours'),
    cdMinutes: $('#cd-minutes'),
    cdSeconds: $('#cd-seconds'),
    progress: $('#progress'),
    progressFill: $('#progress-fill'),
    progressLabel: $('#progress-label'),
    startLabel: $('#start-label'),
    targetLabel: $('#target-label'),
    emptyCta: $('#empty-cta'),
    nextTimer: $('#next-timer'),
    removeActive: $('#remove-active'),
    fullscreenToggle: $('#fullscreen-toggle'),
    fullscreenLabel: $('#fullscreen-label'),

    composer: $('#composer'),
    form: $('#timer-form'),
    titleInput: $('#timer-title'),
    startDateInput: $('#timer-start-date'),
    startTimeInput: $('#timer-start-time'),
    dateInput: $('#timer-date'),
    timeInput: $('#timer-time'),
    formError: $('#form-error'),
    quickGrid: $('#quick-grid'),

    timersSection: $('#timers-section'),
    timersEyebrow: $('#timers-eyebrow'),
    timersGrid: $('#timers-grid'),
    clearFinished: $('#clear-finished'),
    cardTemplate: $('#timer-card-template'),

    soundToggle: $('#sound-toggle'),
    soundLabel: $('#sound-label'),

    toastRegion: $('#toast-region'),
    announcer: $('#sr-announcer'),
    confetti: $('#confetti'),
  };

  /* ------------------------------------------------------------------------
     State
     ------------------------------------------------------------------------ */

  const state = {
    timers: [], // { id, title, start, target, createdAt }
    activeId: null,
    sound: true,
  };

  const finishedSeen = new Set(); // ids that have already reached zero
  const cardRefs = new Map(); // id -> { clock, finished, focusBtn }
  let heroKey = null;
  let initialised = false;
  let focusMode = false; // full-screen timer stage
  let focusScrollY = 0; // page scroll saved across the full-screen stage
  let startDefaults = { date: '', time: '' };
  let toastTimeout = null;
  let announceTimeout = null;
  let audioCtx = null;
  let confettiFrame = null;

  /* ------------------------------------------------------------------------
     Formatters & small helpers
     ------------------------------------------------------------------------ */

  const fmtNowDate = new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  const fmtNowTime = new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const fmtRangeDate = new Intl.DateTimeFormat(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const fmtRangeTime = new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });

  const pad2 = (value) => String(value).padStart(2, '0');

  function setText(element, text) {
    if (element.textContent !== text) element.textContent = text;
  }

  function formatMoment(timestamp) {
    const date = new Date(timestamp);
    return `${fmtRangeDate.format(date)} · ${fmtRangeTime.format(date)}`;
  }

  function isSameLocalDay(a, b) {
    return (
      a.getFullYear() === b.getFullYear() &&
      a.getMonth() === b.getMonth() &&
      a.getDate() === b.getDate()
    );
  }

  /** Compact human range for cards; the hero splits start and end explicitly. */
  function formatRange(start, target) {
    const from = new Date(start);
    const to = new Date(target);
    if (isSameLocalDay(from, to)) {
      return `${fmtRangeDate.format(from)} · ${fmtRangeTime.format(from)} → ${fmtRangeTime.format(to)}`;
    }
    return `${formatMoment(start)} → ${formatMoment(target)}`;
  }

  /** Whole local calendar days since the epoch (immune to DST 23/25-hour days). */
  function localDayNumber(timestamp) {
    const date = new Date(timestamp);
    return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS);
  }

  function toDateValue(date) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  }

  function toTimeValue(date) {
    return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  }

  function nextHourDate(from = new Date()) {
    const date = new Date(from);
    date.setSeconds(0, 0);
    date.setMinutes(0);
    date.setHours(date.getHours() + 1);
    return date;
  }

  /** Split the remaining time into whole units, rounding up to the next second
   *  so a running timer reads 00:00:00:01 right up until the target moment. */
  function remainingParts(target, now) {
    const totalSeconds = Math.max(0, Math.ceil((target - now) / 1000));
    return {
      totalSeconds,
      days: Math.floor(totalSeconds / 86400),
      hours: Math.floor((totalSeconds % 86400) / 3600),
      minutes: Math.floor((totalSeconds % 3600) / 60),
      seconds: totalSeconds % 60,
    };
  }

  function formatMini(parts) {
    const clock = `${pad2(parts.hours)}h ${pad2(parts.minutes)}m ${pad2(parts.seconds)}s`;
    return parts.days > 0 ? `${parts.days}d ${clock}` : clock;
  }

  function makeId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
  }

  /* ------------------------------------------------------------------------
     Persistence
     ------------------------------------------------------------------------ */

  function normalizeTimerList(list) {
    const out = [];
    if (!Array.isArray(list)) return out;
    const seen = new Set();
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const id = typeof item.id === 'string' && item.id ? item.id : null;
      const target = Number(item.target);
      if (!id || seen.has(id) || !Number.isFinite(target)) continue;
      seen.add(id);

      const title =
        typeof item.title === 'string' && item.title.trim()
          ? item.title.trim().slice(0, 60)
          : 'Untitled countdown';
      const createdRaw = Number(item.createdAt);
      const createdAt =
        Number.isFinite(createdRaw) && createdRaw > 0
          ? createdRaw
          : Math.min(Date.now(), target);
      const startRaw = Number(item.start);
      let start =
        Number.isFinite(startRaw) && startRaw > 0 ? startRaw : createdAt;
      if (!(start < target)) start = Math.min(createdAt, target - 1);
      if (!(start < target)) start = target - 1;
      out.push({ id, title, start, target, createdAt });
    }
    return out;
  }

  function loadState() {
    let raw;
    try {
      raw = window.localStorage.getItem(STORAGE_KEY);
    } catch (error) {
      return; // storage unavailable (private mode, file restrictions…)
    }
    if (!raw) return;

    try {
      const saved = JSON.parse(raw);
      if (!saved || typeof saved !== 'object') return;

      state.timers = normalizeTimerList(saved.timers);
      if (typeof saved.activeId === 'string') state.activeId = saved.activeId;
      if (typeof saved.sound === 'boolean') state.sound = saved.sound;
    } catch (error) {
      // Corrupt saved data: start fresh rather than breaking the page.
    }
  }

  let remoteSyncing = false;
  let lastRemoteUpdatedAt = 0;

  async function syncFromServer({ force = false } = {}) {
    if (remoteSyncing || !window.fetch) return;
    if (window.location.protocol === 'file:') return;
    remoteSyncing = true;
    try {
      const res = await window.fetch('/api/timers', { cache: 'no-store' });
      if (!res.ok) return;
      const remote = await res.json();
      if (!remote || typeof remote !== 'object') return;

      const remoteUpdatedAt = Number(remote.updatedAt) || 0;
      if (!force && remoteUpdatedAt && remoteUpdatedAt === lastRemoteUpdatedAt) {
        return;
      }

      const remoteTimers = normalizeTimerList(remote.timers);
      // Only overwrite local browser timers if the server has published timers
      // or has explicitly been saved from the admin panel (updatedAt > 0).
      if (remoteTimers.length > 0 || remoteUpdatedAt > 0) {
        const now = Date.now();
        state.timers = remoteTimers;
        state.activeId =
          typeof remote.activeId === 'string' ? remote.activeId : null;
        if (!state.timers.some((t) => t.id === state.activeId)) {
          state.activeId = pickDefaultActive(now);
        }
        if (typeof remote.sound === 'boolean') state.sound = remote.sound;

        finishedSeen.clear();
        for (const timer of state.timers) {
          if (timer.target <= now) finishedSeen.add(timer.id);
        }

        lastRemoteUpdatedAt = remoteUpdatedAt;
        saveState();
        renderAll({ now, animateHero: false });
      }
    } catch (error) {
      // Offline or static-only host: keep using localStorage seamlessly.
    } finally {
      remoteSyncing = false;
    }
  }

  function saveState() {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          timers: state.timers,
          activeId: state.activeId,
          sound: state.sound,
        })
      );
    } catch (error) {
      // Storage unavailable or full: the app still works for this visit.
    }
  }

  /* ------------------------------------------------------------------------
     Selecting timers
     ------------------------------------------------------------------------ */

  function getActiveTimer() {
    return state.timers.find((timer) => timer.id === state.activeId) || null;
  }

  function pickDefaultActive(now = Date.now()) {
    const upcoming = state.timers
      .filter((timer) => timer.target > now)
      .sort((a, b) => a.target - b.target);
    if (upcoming.length) return upcoming[0].id;

    const finished = state.timers
      .filter((timer) => timer.target <= now)
      .sort((a, b) => b.target - a.target);
    return finished.length ? finished[0].id : null;
  }

  function sortTimers(a, b, now) {
    const aFinished = a.target <= now;
    const bFinished = b.target <= now;
    if (aFinished !== bFinished) return aFinished ? 1 : -1;
    return aFinished ? b.target - a.target : a.target - b.target;
  }

  /* ------------------------------------------------------------------------
     Live clock
     ------------------------------------------------------------------------ */

  function updateNow(now) {
    const date = new Date(now);
    setText(els.nowDate, fmtNowDate.format(date));
    setText(els.nowTime, fmtNowTime.format(date));
    els.nowTime.dateTime = date.toISOString();

    const today = toDateValue(date);
    if (els.dateInput.min !== today) els.dateInput.min = today;
  }

  /* ------------------------------------------------------------------------
     Hero
     ------------------------------------------------------------------------ */

  function renderHero({ now = Date.now(), animate = false } = {}) {
    const active = getActiveTimer();
    let nextKey;

    if (!active) {
      if (focusMode) leaveFocusMode({ restoreFocus: false });
      nextKey = 'empty';
      els.hero.dataset.state = 'empty';
      setText(els.heroEyebrow, 'No timers yet');
      els.heroTitle.innerHTML = 'What are you <em>counting down to?</em>';
      els.heroSub.hidden = false;
      setText(
        els.heroSub,
        'Pick a start and an end. We’ll keep watch and let you know the moment it arrives.'
      );

      els.countdown.hidden = false;
      els.countdown.classList.add('is-placeholder');
      els.countdown.setAttribute('aria-hidden', 'true');
      els.cdDays.parentElement.style.setProperty('--day-scale', '1');
      setText(els.cdDays, '00');
      setText(els.cdHours, '00');
      setText(els.cdMinutes, '00');
      setText(els.cdSeconds, '00');

      els.heroMeta.hidden = true;
      els.emptyCta.hidden = false;
      els.nextTimer.hidden = true;
      els.removeActive.hidden = true;
      els.heroActions.hidden = false;
    } else if (active.target <= now) {
      nextKey = `${active.id}:finished`;
      els.hero.dataset.state = 'finished';
      setText(els.heroEyebrow, 'Time’s up');
      els.heroTitle.innerHTML = 'It’s <em>time.</em>';
      els.heroSub.hidden = false;
      setText(
        els.heroSub,
        `“${active.title}” is here. Whatever you were waiting for — go do the thing.`
      );

      els.countdown.hidden = true;
      els.countdown.classList.remove('is-placeholder');
      els.countdown.removeAttribute('aria-hidden');

      els.heroMeta.hidden = true;
      els.emptyCta.hidden = true;
      els.removeActive.hidden = false;
      els.nextTimer.hidden = !state.timers.some(
        (timer) => timer.id !== active.id && timer.target > now
      );
      els.heroActions.hidden = false;
    } else {
      nextKey = `${active.id}:active`;
      els.hero.dataset.state = 'active';
      setText(els.heroEyebrow, 'Counting down to');
      els.heroTitle.textContent = active.title;
      els.heroSub.hidden = true;

      els.countdown.hidden = false;
      els.countdown.classList.remove('is-placeholder');
      els.countdown.removeAttribute('aria-hidden');

      els.heroMeta.hidden = false;
      els.emptyCta.hidden = true;
      els.nextTimer.hidden = true;
      els.removeActive.hidden = true;
      els.heroActions.hidden = true;

      updateCountdown(now);
    }

    renderFullscreenButton();

    if (animate && heroKey !== null && nextKey !== heroKey && !prefersReducedMotion.matches) {
      animateHeroIn();
    }
    heroKey = nextKey;
  }

  function animateHeroIn() {
    if (typeof Element.prototype.animate !== 'function') return;
    const pieces = [els.heroTitle, els.heroSub, els.countdown, els.heroMeta, els.heroActions].filter(
      (element) => !element.hidden
    );
    pieces.forEach((element, index) => {
      element.animate(
        [
          { opacity: 0, transform: 'translateY(12px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ],
        {
          duration: 460,
          delay: index * 55,
          easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
          fill: 'backwards',
        }
      );
    });
  }

  function updateCountdown(now = Date.now()) {
    if (els.hero.dataset.state !== 'active') return;
    const active = getActiveTimer();
    if (!active) return;

    const parts = remainingParts(active.target, now);
    const daysText = parts.days < 100 ? pad2(parts.days) : String(parts.days);
    setText(els.cdDays, daysText);
    setText(els.cdHours, pad2(parts.hours));
    setText(els.cdMinutes, pad2(parts.minutes));
    setText(els.cdSeconds, pad2(parts.seconds));

    // Keep the days column inside its cell when a countdown runs 1,000+ days long.
    const dayScale = String(daysText.length <= 3 ? 1 : Math.min(1, 3.8 / daysText.length));
    if (els.cdDays.parentElement.style.getPropertyValue('--day-scale') !== dayScale) {
      els.cdDays.parentElement.style.setProperty('--day-scale', dayScale);
    }

    const ariaLabel = `Time remaining: ${daysText} days, ${pad2(parts.hours)} hours, ${pad2(
      parts.minutes
    )} minutes, ${pad2(parts.seconds)} seconds`;
    if (els.countdown.getAttribute('aria-label') !== ariaLabel) {
      els.countdown.setAttribute('aria-label', ariaLabel);
    }

    const elapsed = now - active.start;
    const total = active.target - active.start;
    let ratio;
    if (total > 0) {
      ratio = Math.min(1, Math.max(0, elapsed / total));
    } else {
      ratio = active.target <= now ? 1 : 0;
    }

    const percentage = ratio * 100;

    // "Day X of Y" counts calendar days from the start date through the end
    // date (inclusive), while the bar and percentage track actual time elapsed.
    const startDay = localDayNumber(active.start);
    const endDay = localDayNumber(active.target);
    const totalDays = Math.max(1, endDay - startDay + 1);
    const dayNumber = Math.min(
      totalDays,
      Math.max(1, localDayNumber(now) - startDay + 1)
    );
    const progressText =
      elapsed < 0
        ? `Starts in ${formatMini(remainingParts(active.start, now))}`
        : `Day ${dayNumber} of ${totalDays} · ${Math.floor(percentage + 1e-6)}% elapsed`;

    els.progressFill.style.width = `${percentage.toFixed(2)}%`;
    els.progress.setAttribute('aria-valuenow', String(Math.round(percentage)));
    els.progress.setAttribute('aria-valuetext', progressText);
    setText(els.progressLabel, progressText);
    setText(els.startLabel, formatMoment(active.start));
    setText(els.targetLabel, formatMoment(active.target));
  }

  /* ------------------------------------------------------------------------
     Saved timer cards
     ------------------------------------------------------------------------ */

  function renderTimers(now = Date.now()) {
    if (!state.timers.length) {
      els.timersSection.hidden = true;
      els.timersGrid.replaceChildren();
      cardRefs.clear();
      return;
    }

    els.timersSection.hidden = false;

    const count = state.timers.length;
    const finishedCount = state.timers.filter((timer) => timer.target <= now).length;
    setText(els.timersEyebrow, count === 1 ? '1 timer' : `${count} timers`);

    els.clearFinished.hidden = finishedCount === 0;
    els.clearFinished.textContent =
      finishedCount === 1 ? 'Clear finished (1)' : `Clear finished (${finishedCount})`;

    cardRefs.clear();
    const sorted = [...state.timers].sort((a, b) => sortTimers(a, b, now));
    const fragment = document.createDocumentFragment();
    for (const timer of sorted) {
      fragment.append(buildCard(timer, now));
    }
    els.timersGrid.replaceChildren(fragment);
  }

  function buildCard(timer, now) {
    const finished = timer.target <= now;
    const isActive = timer.id === state.activeId;

    const fragment = els.cardTemplate.content.cloneNode(true);
    const card = $('.timer-card', fragment);
    card.dataset.id = timer.id;
    card.classList.toggle('is-active', isActive);
    card.classList.toggle('is-finished', finished);

    const statusText = $('.timer-card__status-text', fragment);
    if (finished) {
      statusText.textContent = 'Finished';
    } else {
      statusText.textContent = isActive ? 'Counting down' : 'Upcoming';
    }

    const deleteButton = $('.timer-card__delete', fragment);
    deleteButton.setAttribute('aria-label', `Delete timer: ${timer.title}`);
    deleteButton.title = 'Delete timer';
    deleteButton.addEventListener('click', (event) => {
      deleteTimer(timer.id, { focusAfter: event.detail === 0 });
    });

    const focusButton = $('.timer-card__focus', fragment);
    focusButton.setAttribute(
      'aria-label',
      `${isActive ? 'Viewing countdown' : 'View countdown'}: ${timer.title}`
    );
    if (isActive) focusButton.setAttribute('aria-current', 'true');
    focusButton.addEventListener('click', (event) => {
      const changed = selectTimer(timer.id, { focusActiveCard: event.detail === 0 });
      if (changed && event.detail > 0) revealHero();
    });

    const titleText = $('.timer-card__title-text', fragment);
    titleText.textContent = timer.title;

    const when = $('.timer-card__when', fragment);
    when.textContent = formatRange(timer.start, timer.target);

    const clock = $('.timer-card__clock', fragment);
    clock.textContent = finished ? 'Time’s up' : formatMini(remainingParts(timer.target, now));

    cardRefs.set(timer.id, { clock, finished, focusBtn: focusButton });
    return card;
  }

  function updateCards(now) {
    for (const timer of state.timers) {
      const ref = cardRefs.get(timer.id);
      if (!ref || ref.finished) continue;
      setText(ref.clock, formatMini(remainingParts(timer.target, now)));
    }
  }

  /* ------------------------------------------------------------------------
     Render orchestration
     ------------------------------------------------------------------------ */

  function renderSound() {
    els.soundToggle.setAttribute('aria-pressed', String(state.sound));
    els.soundLabel.textContent = state.sound ? 'Chime on' : 'Chime off';
  }

  function renderAll({ now = Date.now(), animateHero = false } = {}) {
    renderHero({ now, animate: animateHero });
    renderTimers(now);
    renderSound();
  }

  /* ------------------------------------------------------------------------
     Adding, selecting, deleting
     ------------------------------------------------------------------------ */

  function createTimer(title, start, target, { reveal = false } = {}) {
    const now = Date.now();
    const timer = {
      id: makeId(),
      title: title || 'Untitled countdown',
      start,
      target,
      createdAt: now,
    };

    state.timers.push(timer);
    state.activeId = timer.id;
    saveState();
    renderAll({ now, animateHero: true });

    showToast(`Countdown started — ${timer.title}`);
    announce(`Countdown started for ${timer.title}.`);

    if (reveal) revealHero();
    return timer;
  }

  function selectTimer(id, { focusActiveCard = false } = {}) {
    if (state.activeId === id) return false;
    if (!state.timers.some((timer) => timer.id === id)) return false;

    state.activeId = id;
    saveState();
    renderAll({ animateHero: true });

    if (focusActiveCard) focusCard(id);
    return true;
  }

  function focusCard(id) {
    const ref = cardRefs.get(id);
    if (ref) ref.focusBtn.focus();
  }

  function focusAfterChange() {
    const activeRef = cardRefs.get(state.activeId);
    if (activeRef) {
      activeRef.focusBtn.focus();
    } else if (!els.emptyCta.hidden) {
      els.emptyCta.focus();
    } else {
      els.heroTitle.focus({ preventScroll: true });
    }
  }

  function revealHero() {
    if (window.innerWidth > 980) return;
    els.hero.scrollIntoView({
      behavior: prefersReducedMotion.matches ? 'auto' : 'smooth',
      block: 'start',
    });
  }

  function deleteTimer(id, { focusAfter = false } = {}) {
    const index = state.timers.findIndex((timer) => timer.id === id);
    if (index === -1) return;

    const [removed] = state.timers.splice(index, 1);
    const wasActive = state.activeId === id;
    finishedSeen.delete(removed.id);
    if (wasActive) state.activeId = pickDefaultActive();

    saveState();
    renderAll({ animateHero: wasActive });
    announce(`Timer removed: ${removed.title}. Undo available.`);

    showToast('Timer removed', {
      onUndo: ({ viaKeyboard } = {}) => {
        if (!state.timers.some((timer) => timer.id === removed.id)) {
          state.timers.push(removed);
        }
        if (removed.target <= Date.now()) finishedSeen.add(removed.id);
        if (wasActive) {
          state.activeId = removed.id;
        } else if (!state.timers.some((timer) => timer.id === state.activeId)) {
          state.activeId = pickDefaultActive();
        }
        saveState();
        renderAll({ animateHero: wasActive });
        announce(`Timer restored: ${removed.title}.`);
        if (viaKeyboard) focusAfterChange();
      },
    });

    if (focusAfter) focusAfterChange();
  }

  function clearFinished({ focusAfter = false } = {}) {
    const now = Date.now();
    const removed = state.timers.filter((timer) => timer.target <= now);
    if (!removed.length) return;

    const previousActive = state.activeId;
    state.timers = state.timers.filter((timer) => timer.target > now);
    removed.forEach((timer) => finishedSeen.delete(timer.id));

    if (!state.timers.some((timer) => timer.id === state.activeId)) {
      state.activeId = pickDefaultActive(now);
    }

    const activeChanged = previousActive !== state.activeId;
    saveState();
    renderAll({ now, animateHero: activeChanged });

    const noun = removed.length === 1 ? 'timer' : 'timers';
    announce(`${removed.length} finished ${noun} cleared. Undo available.`);
    showToast(`${removed.length} finished ${noun} cleared`, {
      onUndo: ({ viaKeyboard } = {}) => {
        const restoredNow = Date.now();
        const existing = new Set(state.timers.map((timer) => timer.id));
        for (const timer of removed) {
          if (!existing.has(timer.id)) {
            state.timers.push(timer);
            existing.add(timer.id);
          }
          if (timer.target <= restoredNow) finishedSeen.add(timer.id);
        }
        if (previousActive && state.timers.some((timer) => timer.id === previousActive)) {
          state.activeId = previousActive;
        }
        if (!state.timers.some((timer) => timer.id === state.activeId)) {
          state.activeId = pickDefaultActive(restoredNow);
        }
        saveState();
        renderAll({ now: restoredNow, animateHero: true });
        announce('Finished timers restored.');
        if (viaKeyboard) focusAfterChange();
      },
    });

    if (focusAfter) focusAfterChange();
  }

  /* ------------------------------------------------------------------------
     Form
     ------------------------------------------------------------------------ */

  const formFields = () => [
    els.startDateInput,
    els.startTimeInput,
    els.dateInput,
    els.timeInput,
  ];

  function setFormDefaults() {
    const now = new Date();
    const base = nextHourDate(now);
    startDefaults = { date: toDateValue(now), time: toTimeValue(now) };
    els.startDateInput.value = startDefaults.date;
    els.startTimeInput.value = startDefaults.time;
    els.dateInput.value = toDateValue(base);
    els.timeInput.value = toTimeValue(base);
  }

  function clearFormError() {
    if (els.formError.hidden) return;
    els.formError.hidden = true;
    els.formError.textContent = '';
    for (const field of formFields()) field.removeAttribute('aria-invalid');
  }

  function showFormError(message, fields) {
    els.formError.textContent = message;
    els.formError.hidden = false;
    for (const field of formFields()) {
      if (fields.includes(field)) field.setAttribute('aria-invalid', 'true');
      else field.removeAttribute('aria-invalid');
    }
  }

  /** Convert a date input (YYYY-MM-DD) and time input (HH:MM) to an epoch timestamp. */
  function parseDateTimeInput(dateValue, timeValue) {
    const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateValue);
    const timeMatch = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(timeValue);
    if (!dateMatch || !timeMatch) return null;

    const year = Number(dateMatch[1]);
    const month = Number(dateMatch[2]);
    const day = Number(dateMatch[3]);
    const hours = Number(timeMatch[1]);
    const minutes = Number(timeMatch[2]);
    const seconds = Number(timeMatch[3] || 0);

    const date = new Date(year, month - 1, day, hours, minutes, seconds, 0);
    const matches =
      date.getFullYear() === year &&
      date.getMonth() === month - 1 &&
      date.getDate() === day &&
      date.getHours() === hours &&
      date.getMinutes() === minutes &&
      date.getSeconds() === seconds;

    return matches && Number.isFinite(date.getTime()) ? date.getTime() : null;
  }

  /** Validate the start/end date + time inputs and return both timestamps. */
  function readRangeFromForm() {
    const now = Date.now();
    const endDateValue = els.dateInput.value;
    const endTimeValue = els.timeInput.value;

    if (!endDateValue || !endTimeValue) {
      return {
        error: 'Add both a date and a time to start the countdown.',
        fields: [!endDateValue ? els.dateInput : els.timeInput],
        focus: !endDateValue ? els.dateInput : els.timeInput,
      };
    }

    const startDateValue = els.startDateInput.value;
    const startTimeValue = els.startTimeInput.value;
    let start;

    if (!startDateValue && !startTimeValue) {
      start = now; // blank start fields mean “begin right now”
    } else if (!startDateValue || !startTimeValue) {
      return {
        error: 'Add both a start date and a time, or leave both blank to start now.',
        fields: [!startDateValue ? els.startDateInput : els.startTimeInput],
        focus: !startDateValue ? els.startDateInput : els.startTimeInput,
      };
    } else {
      start = parseDateTimeInput(startDateValue, startTimeValue);
      if (start === null) {
        return {
          error: 'That start date and time doesn’t look right. Try picking it again.',
          fields: [els.startDateInput, els.startTimeInput],
          focus: els.startDateInput,
        };
      }
      // An untouched prefilled start means "start now", even if this page has
      // been sitting open for a while since the defaults were filled in.
      if (startDateValue === startDefaults.date && startTimeValue === startDefaults.time) {
        start = now;
      }
    }

    const target = parseDateTimeInput(endDateValue, endTimeValue);
    if (target === null) {
      return {
        error: 'That date and time doesn’t look right. Try picking it again.',
        fields: [els.dateInput, els.timeInput],
        focus: els.dateInput,
      };
    }

    if (target <= now) {
      return {
        error: 'That moment has already passed — pick a time in the future.',
        fields: [els.dateInput, els.timeInput],
        focus: els.timeInput,
      };
    }

    if (start >= target) {
      return {
        error: 'The start must be before the end — pick an earlier start or a later end.',
        fields: [els.startDateInput, els.startTimeInput, els.dateInput, els.timeInput],
        focus: els.startDateInput,
      };
    }

    return { start, target };
  }

  function handleSubmit(event) {
    event.preventDefault();
    unlockAudio();

    const result = readRangeFromForm();
    if (result.error) {
      showFormError(result.error, result.fields);
      result.focus.focus();
      return;
    }

    clearFormError();
    const title =
      els.titleInput.value.trim().replace(/\s+/g, ' ').slice(0, 48) || 'Untitled countdown';

    createTimer(title, result.start, result.target);

    // Clear the name but leave a helpful fresh range in the date & time fields.
    els.titleInput.value = '';
    setFormDefaults();
  }

  /* ------------------------------------------------------------------------
     Quick-start presets
     ------------------------------------------------------------------------ */

  function presetFor(name, from = new Date()) {
    const start = from.getTime();
    switch (name) {
      case '5m':
        return { title: '5-minute timer', start, target: start + 5 * 60000 };
      case '25m':
        return { title: '25-minute timer', start, target: start + 25 * 60000 };
      case '1h':
        return { title: '1-hour timer', start, target: start + 60 * 60000 };
      case 'tomorrow-9': {
        const date = new Date(from);
        date.setDate(date.getDate() + 1);
        date.setHours(9, 0, 0, 0);
        return { title: 'Tomorrow morning', start, target: date.getTime() };
      }
      case 'week':
        return { title: 'One week from now', start, target: start + 7 * DAY_MS };
      case 'new-year': {
        const date = new Date(from.getFullYear() + 1, 0, 1, 0, 0, 0, 0);
        return { title: 'New Year', start, target: date.getTime() };
      }
      default:
        return null;
    }
  }

  function handleQuickStart(event) {
    const button = event.target.closest ? event.target.closest('button[data-preset]') : null;
    if (!button) return;

    const preset = presetFor(button.dataset.preset);
    if (!preset) return;

    unlockAudio();
    const reveal = event.detail > 0; // auto-scroll only for pointer/touch taps
    if (reveal) button.blur();
    createTimer(preset.title, preset.start, preset.target, { reveal });
  }

  /* ------------------------------------------------------------------------
     Completion: chime, confetti, toast
     ------------------------------------------------------------------------ */

  function handleCompletions(now) {
    const newlyFinished = [];
    for (const timer of state.timers) {
      if (timer.target <= now && !finishedSeen.has(timer.id)) {
        finishedSeen.add(timer.id);
        newlyFinished.push(timer);
      }
    }
    if (!newlyFinished.length) return;

    const activeDone = newlyFinished.some((timer) => timer.id === state.activeId);
    const recent = newlyFinished.some((timer) => now - timer.target < 5000);

    if (recent && state.sound) playChime();
    if (activeDone && recent && !document.hidden && !prefersReducedMotion.matches) {
      launchConfetti();
    }

    const first = newlyFinished[0];
    if (newlyFinished.length === 1) {
      showToast(`Time’s up — ${first.title}`);
      announce(`Time’s up: ${first.title}.`);
    } else {
      showToast(`${newlyFinished.length} timers are up`);
      announce(`Time’s up for ${newlyFinished.length} timers.`);
    }

    renderAll({ now, animateHero: activeDone });
  }

  function tick() {
    const now = Date.now();
    updateNow(now);
    if (initialised) handleCompletions(now);
    updateCountdown(now);
    updateCards(now);
  }

  /* ------------------------------------------------------------------------
     Toast notifications (with optional Undo)
     ------------------------------------------------------------------------ */

  function showToast(message, { onUndo } = {}) {
    if (toastTimeout !== null) {
      window.clearTimeout(toastTimeout);
      toastTimeout = null;
    }
    els.toastRegion.replaceChildren();

    const toast = document.createElement('div');
    toast.className = 'toast';
    if (typeof onUndo !== 'function') toast.classList.add('toast--plain');

    const text = document.createElement('span');
    text.className = 'toast__text';
    text.textContent = message;
    toast.append(text);

    if (typeof onUndo === 'function') {
      const undoButton = document.createElement('button');
      undoButton.type = 'button';
      undoButton.className = 'toast__action';
      undoButton.textContent = 'Undo';
      undoButton.addEventListener('click', (event) => {
        if (toastTimeout !== null) {
          window.clearTimeout(toastTimeout);
          toastTimeout = null;
        }
        toast.remove();
        onUndo({ viaKeyboard: event.detail === 0 });
      });
      toast.append(undoButton);
    }

    els.toastRegion.append(toast);

    toastTimeout = window.setTimeout(() => {
      toastTimeout = null;
      if (!toast.isConnected) return;
      toast.classList.add('is-leaving');
      window.setTimeout(() => {
        if (toast.isConnected) toast.remove();
      }, 230);
    }, 6000);
  }

  function announce(message) {
    if (announceTimeout !== null) window.clearTimeout(announceTimeout);
    els.announcer.textContent = '';
    announceTimeout = window.setTimeout(() => {
      els.announcer.textContent = message;
      announceTimeout = null;
    }, 60);
  }

  /* ------------------------------------------------------------------------
     Chime (Web Audio, no audio files needed)
     ------------------------------------------------------------------------ */

  function getAudioContext() {
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return null;
    if (!audioCtx) {
      try {
        audioCtx = new AudioCtor();
      } catch (error) {
        return null;
      }
    }
    return audioCtx;
  }

  function unlockAudio() {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function playChime(preview = false) {
    const ctx = audioCtx;
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});

      const notes = preview ? [783.99, 1046.5] : [523.25, 659.25, 783.99, 1046.5];
      const step = preview ? 0.12 : 0.16;
      const start = ctx.currentTime + 0.04;

      notes.forEach((frequency, index) => {
        const when = start + index * step;
        const oscillator = ctx.createOscillator();
        const gain = ctx.createGain();

        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(frequency, when);
        gain.gain.setValueAtTime(0.0001, when);
        gain.gain.exponentialRampToValueAtTime(preview ? 0.065 : 0.13, when + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0001, when + (preview ? 0.55 : 1.1));

        oscillator.connect(gain);
        gain.connect(ctx.destination);
        oscillator.start(when);
        oscillator.stop(when + (preview ? 0.6 : 1.15));
      });
    } catch (error) {
      // Sound is a nice-to-have; never let it interrupt the countdown.
    }
  }

  function handleSoundToggle() {
    state.sound = !state.sound;
    saveState();
    renderSound();

    if (state.sound) {
      unlockAudio();
      playChime(true);
    }
    announce(state.sound ? 'Completion chime on.' : 'Completion chime off.');
  }

  /* ------------------------------------------------------------------------
     Confetti
     ------------------------------------------------------------------------ */

  function launchConfetti() {
    if (prefersReducedMotion.matches) return;
    const canvas = els.confetti;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = window.innerWidth;
    const height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    canvas.hidden = false;

    const colors = ['#F2613A', '#F3C95B', '#BFD0B2', '#F6F1E6', '#FF9E80'];
    const count = width < 600 ? 80 : 140;
    const originX = width / 2;
    const originY = Math.min(height * 0.34, 320);
    const particles = Array.from({ length: count }, (_, index) => ({
      x: originX + (Math.random() - 0.5) * Math.min(width * 0.42, 460),
      y: originY + (Math.random() - 0.5) * 70,
      vx: (Math.random() - 0.5) * 12.5,
      vy: -(4 + Math.random() * 10.5),
      gravity: 0.26 + Math.random() * 0.12,
      drag: 0.991,
      w: 5 + Math.random() * 6,
      h: 8 + Math.random() * 8,
      rot: Math.random() * Math.PI * 2,
      vr: (Math.random() - 0.5) * 0.34,
      wobble: Math.random() * Math.PI * 2,
      color: colors[index % colors.length],
      round: Math.random() < 0.28,
    }));

    if (confettiFrame !== null) cancelAnimationFrame(confettiFrame);

    const duration = 3200;
    let start = null;
    let previous = null;

    const frame = (time) => {
      if (start === null) {
        start = time;
        previous = time;
      }
      const elapsed = time - start;
      const dt = Math.min((time - previous) / 16.667, 2.2);
      previous = time;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const fade = Math.max(0, Math.min(1, (duration - elapsed) / 900));
      for (const particle of particles) {
        particle.vy += particle.gravity * dt;
        particle.vx *= Math.pow(particle.drag, dt);
        particle.vy *= Math.pow(0.998, dt);
        particle.x += (particle.vx + Math.sin(elapsed / 190 + particle.wobble) * 0.8) * dt;
        particle.y += particle.vy * dt;
        particle.rot += particle.vr * dt;

        if (particle.y > height + 30) continue;

        ctx.save();
        ctx.globalAlpha = fade;
        ctx.translate(particle.x, particle.y);
        ctx.rotate(particle.rot);
        ctx.fillStyle = particle.color;
        if (particle.round) {
          ctx.beginPath();
          ctx.arc(0, 0, particle.w * 0.48, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillRect(-particle.w / 2, -particle.h / 2, particle.w, particle.h);
        }
        ctx.restore();
      }

      if (elapsed < duration) {
        confettiFrame = requestAnimationFrame(frame);
      } else {
        confettiFrame = null;
        ctx.clearRect(0, 0, width, height);
        canvas.hidden = true;
      }
    };

    confettiFrame = requestAnimationFrame(frame);
  }

  /* ------------------------------------------------------------------------
     Full-screen timer view
     ------------------------------------------------------------------------ */

  function getNativeFullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }

  function renderFullscreenButton() {
    const hasTimer = Boolean(getActiveTimer());
    els.fullscreenToggle.hidden = !hasTimer;
    els.fullscreenToggle.dataset.active = String(focusMode && hasTimer);
    setText(els.fullscreenLabel, focusMode ? 'Exit full screen' : 'Full screen');
    els.fullscreenToggle.title = focusMode
      ? 'Exit full-screen timer (Esc)'
      : 'View timer in full screen';
  }

  function exitNativeFullscreen() {
    const element = getNativeFullscreenElement();
    const exit = document.exitFullscreen || document.webkitExitFullscreen;
    if (!element || typeof exit !== 'function') return;
    try {
      const result = exit.call(document);
      if (result && typeof result.catch === 'function') result.catch(() => {});
    } catch (error) {
      // The browser already left full screen.
    }
  }

  function restorePageScroll() {
    const y = focusScrollY;
    focusScrollY = 0;
    if (!y) return;
    try {
      window.scrollTo({ top: y, left: 0, behavior: 'instant' });
    } catch (error) {
      window.scrollTo(0, y);
    }
  }

  function enterFocusMode() {
    if (focusMode || !getActiveTimer()) return;
    focusMode = true;
    focusScrollY = window.scrollY || 0;
    document.documentElement.classList.add('is-focus-mode');
    renderFullscreenButton();
    announce('Full-screen timer on. Press Escape to exit.');

    const root = document.documentElement;
    const request = root.requestFullscreen || root.webkitRequestFullscreen;
    if (typeof request !== 'function') return; // the fixed stage still fills the tab

    let result = null;
    try {
      result = request.call(root, { navigationUI: 'hide' });
    } catch (error) {
      try {
        result = request.call(root);
      } catch (fallbackError) {
        result = null;
      }
    }

    if (result && typeof result.then === 'function') {
      result
        .then(() => {
          // Closed before the browser finished entering full screen.
          if (!focusMode && getNativeFullscreenElement()) exitNativeFullscreen();
        })
        .catch(() => {
          // Fullscreen blocked or unavailable: the fixed stage remains as a fallback.
        });
    }
  }

  /** Tear down the fixed stage, put the page back where it was and reset the button. */
  function disableFocusStage({ restoreFocus = true } = {}) {
    if (!focusMode) return false;
    focusMode = false;
    document.documentElement.classList.remove('is-focus-mode');
    renderFullscreenButton();
    restorePageScroll();
    if (restoreFocus && !els.fullscreenToggle.hidden) {
      els.fullscreenToggle.focus({ preventScroll: true });
    }
    return true;
  }

  function leaveFocusMode({ restoreFocus = true } = {}) {
    if (!disableFocusStage({ restoreFocus })) return;
    exitNativeFullscreen();
    announce('Exited full-screen timer.');
  }

  function handleFullscreenChange() {
    // Only react when the browser drops full screen on its own (Esc, system
    // gesture); entering full screen still leaves a fullscreenElement.
    if (getNativeFullscreenElement() || !focusMode) return;
    disableFocusStage({ restoreFocus: true });
    announce('Exited full-screen timer.');
  }

  function handleFocusModeKeydown(event) {
    if (event.key === 'Escape' && focusMode && !event.defaultPrevented) leaveFocusMode();
  }

  /* ------------------------------------------------------------------------
     Event wiring
     ------------------------------------------------------------------------ */

  function wireEvents() {
    els.form.addEventListener('submit', handleSubmit);
    for (const field of formFields()) field.addEventListener('input', clearFormError);
    els.quickGrid.addEventListener('click', handleQuickStart);

    els.fullscreenToggle.addEventListener('click', () => {
      if (focusMode) leaveFocusMode();
      else enterFocusMode();
    });
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    document.addEventListener('keydown', handleFocusModeKeydown);

    els.emptyCta.addEventListener('click', () => {
      window.setTimeout(() => els.titleInput.focus({ preventScroll: true }), 360);
    });

    els.removeActive.addEventListener('click', (event) => {
      const active = getActiveTimer();
      if (active) deleteTimer(active.id, { focusAfter: event.detail === 0 });
    });

    els.nextTimer.addEventListener('click', (event) => {
      const now = Date.now();
      const next = state.timers
        .filter((timer) => timer.target > now)
        .sort((a, b) => a.target - b.target)[0];
      if (!next) return;

      const changed = selectTimer(next.id);
      if (!changed) return;
      if (event.detail === 0) els.heroTitle.focus({ preventScroll: true });
      else revealHero();
    });

    els.clearFinished.addEventListener('click', (event) => {
      clearFinished({ focusAfter: event.detail === 0 });
    });

    els.soundToggle.addEventListener('click', handleSoundToggle);

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        tick();
        syncFromServer();
      }
    });

    // Browsers only allow audio after a user gesture. Wake the audio context
    // quietly on the first interaction so the completion chime can play.
    const unlockOnce = () => {
      unlockAudio();
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
    };
    window.addEventListener('pointerdown', unlockOnce, { passive: true });
    window.addEventListener('keydown', unlockOnce);
  }

  /* ------------------------------------------------------------------------
     Boot
     ------------------------------------------------------------------------ */

  function init() {
    loadState();
    if (!state.timers.some((timer) => timer.id === state.activeId)) {
      state.activeId = pickDefaultActive();
    }

    const now = Date.now();
    for (const timer of state.timers) {
      if (timer.target <= now) finishedSeen.add(timer.id);
    }

    els.dateInput.min = toDateValue(new Date(now));
    setFormDefaults();

    updateNow(now);
    renderAll({ now, animateHero: false });
    saveState();
    wireEvents();
    syncFromServer({ force: true });

    initialised = true;
    window.setInterval(tick, 250);
  }

  init();
})();
