/**
 * Burner Line dashboard.
 *
 * Talks to the Express API at /api/burner (same origin). Every mutating call
 * returns the fresh profile, which is re-rendered immediately so credits and
 * the active line always match the backend.
 */
(() => {
  'use strict';

  /* ============================ Config ============================ */

  const API_BASE = '/api/burner';
  const USER_KEY = 'burner.userId';

  const state = {
    userId: localStorage.getItem(USER_KEY) || 'demo-user',
    profile: null,
    countries: [],
    tab: 'phone',
    busy: false,
  };

  /* ========================== DOM helpers ========================= */

  const $ = (id) => document.getElementById(id);

  const esc = (value) =>
    String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  /** +14165550123 -> +1 (416) 555-0123, +447700900123 -> +44 7700 900123 */
  function formatNumber(e164) {
    const n = String(e164 || '');
    let m = n.match(/^\+1(\d{3})(\d{3})(\d{4})$/);
    if (m) return `+1 (${m[1]}) ${m[2]}-${m[3]}`;
    m = n.match(/^\+44(\d{4})(\d{6})$/);
    if (m) return `+44 ${m[1]} ${m[2]}`;
    return n;
  }

  const timeAgo = (iso) => {
    const s = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
    if (s < 60) return `${s}s ago`;
    if (s < 3600) return `${Math.round(s / 60)}m ago`;
    if (s < 86400) return `${Math.round(s / 3600)}h ago`;
    return new Date(iso).toLocaleDateString();
  };

  function toast(message, tone = 'info') {
    const colors = { info: 'border-violet-500/40', success: 'border-emerald-500/50', error: 'border-rose-500/60' };
    const el = document.createElement('div');
    el.className = `max-w-sm rounded-xl border ${colors[tone]} bg-ink-900/95 px-4 py-3 text-sm text-white shadow-xl transition-opacity duration-300`;
    el.textContent = message;
    $('toasts').appendChild(el);
    setTimeout(() => (el.style.opacity = '0'), 3500);
    setTimeout(() => el.remove(), 3900);
  }

  /* ========================== API client ========================== */

  class ApiError extends Error {
    constructor(message, status, body) {
      super(message);
      this.status = status;
      this.body = body;
    }
  }

  async function api(path, options = {}) {
    const res = await fetch(`${API_BASE}${path}`, {
      method: options.method || 'GET',
      headers: { 'Content-Type': 'application/json', 'X-Burner-User-Id': state.userId },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(body.message || `Request failed (${res.status})`, res.status, body);
    return body;
  }

  const Api = {
    profile: () => api('/user/profile'),
    numbers: () => api('/numbers/available'),
    selectNumber: (payload) => api('/user/select-number', { method: 'POST', body: payload }),
    sendSms: (to, text) => api('/send-sms', { method: 'POST', body: { to, text } }),
    call: (to) => api('/call', { method: 'POST', body: { to } }),
    upgrade: () => api('/user/upgrade', { method: 'POST' }),
    reset: () => api('/dev/reset', { method: 'POST' }),
    contacts: () => api('/chat/contacts'),
    conversation: (peerId) => api(`/chat/${encodeURIComponent(peerId)}`),
    sendChat: (toUserId, text) => api('/chat/send', { method: 'POST', body: { toUserId, text } }),
  };

  /* =========================== Renderers ========================== */

  function renderMode(mode) {
    const badge = $('modeBadge');
    const live = mode === 'live';
    badge.textContent = live ? '● Live: Telnyx' : '● Simulation mode';
    badge.className = `rounded-full px-3 py-1 text-xs font-semibold ${
      live ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'
    }`;
    badge.title = live ? 'Real SMS and calls are sent via Telnyx' : 'Set TELNYX_API_KEY in .env to send real messages';
  }

  function renderActiveLine(line) {
    $('activeFlag').textContent = line ? line.flag : '🏳️';
    $('activeNumber').textContent = line ? formatNumber(line.phoneNumber) : 'No line selected';
    $('activeMeta').textContent = line
      ? `${line.city}, ${line.countryName}${line.isReal ? ' · Telnyx number' : ' · Demo number'}`
      : 'Pick a country below';
    $('fromHint').textContent = line ? `Sending from ${line.flag} ${formatNumber(line.phoneNumber)}` : '';
  }

  function renderCredits({ remaining, total, isPremium, exhausted }) {
    const label = $('creditLabel');
    const bar = $('creditBar');
    const hint = $('creditHint');

    if (isPremium) {
      label.textContent = 'Premium · Unlimited';
      bar.style.width = '100%';
      bar.className = 'bar-fill h-full rounded-full bg-gradient-to-r from-amber-400 to-pink-500';
      hint.textContent = 'Real calls and texts are unlimited on Premium.';
    } else {
      const pct = Math.max(0, Math.min(100, (remaining / total) * 100));
      const color = pct > 50 ? 'bg-emerald-400' : pct > 20 ? 'bg-amber-400' : 'bg-rose-500';
      label.textContent = `${remaining}/${total} Credits Left`;
      bar.style.width = `${pct}%`;
      bar.className = `bar-fill h-full rounded-full ${color}`;
      hint.textContent = exhausted
        ? 'Trial finished. Upgrade for real calls and texts, or keep chatting free in the app.'
        : 'Each real SMS or call uses 1 credit. App-to-app chat is always free.';
    }

    $('upgradeCta').classList.toggle('hidden', isPremium);
    $('paywall').classList.toggle('hidden', !exhausted);
    $('paywall').classList.toggle('flex', exhausted);
    $('sendBtn').textContent = isPremium ? 'Send SMS' : 'Send SMS · 1 credit';
    $('callBtn').textContent = isPremium ? '📞 Call' : '📞 Call · 1 credit';
  }

  function renderActivity(items) {
    const list = $('activityList');
    if (!items.length) {
      list.innerHTML = '<li class="text-slate-500">Nothing yet. Send your first text.</li>';
      return;
    }
    list.innerHTML = items
      .map((a) => {
        const icon = a.kind === 'call' ? '📞' : '✉️';
        const tone = a.status === 'sent' ? 'text-emerald-300' : 'text-rose-300';
        const tag = a.simulated ? '<span class="ml-1 rounded bg-amber-500/15 px-1 text-[10px] text-amber-300">SIM</span>' : '';
        return `<li class="flex items-start justify-between gap-3 rounded-lg bg-ink-800/60 px-3 py-2">
          <div class="min-w-0">
            <p class="truncate text-white">${icon} ${esc(formatNumber(a.to))}${tag}</p>
            ${a.text ? `<p class="truncate text-xs text-slate-400">${esc(a.text)}</p>` : ''}
          </div>
          <div class="shrink-0 text-right text-xs">
            <p class="${tone}">${esc(a.status)}</p>
            <p class="text-slate-500">${esc(timeAgo(a.createdAt))}</p>
          </div>
        </li>`;
      })
      .join('');
  }

  function renderCountryGrid() {
    const activeId = state.profile?.activeLine?.id;
    const activeCountry = state.profile?.activeLine?.country;

    $('countryGrid').innerHTML = state.countries
      .map((c) => {
        const isActive = c.code === activeCountry;
        const freeCount = c.lines.filter((l) => l.available).length;
        const lines = c.lines
          .map((l) => {
            const current = l.id === activeId;
            const cls = current
              ? 'bg-violet-600 text-white'
              : l.available
                ? 'bg-ink-700 text-slate-300 hover:bg-ink-700/70 hover:text-white'
                : 'cursor-not-allowed bg-ink-800 text-slate-600 line-through';
            return `<button data-line="${esc(l.id)}" ${l.available && !current ? '' : 'disabled'}
              class="w-full rounded-lg px-2 py-1.5 text-left text-[11px] font-medium ${cls}">
              ${esc(formatNumber(l.phoneNumber))}<span class="block text-[10px] opacity-70">${esc(l.city)}</span>
            </button>`;
          })
          .join('');

        return `<div class="rounded-xl border p-3 transition ${isActive ? 'border-violet-500 bg-violet-500/10' : 'border-white/10 bg-ink-800/60'}">
          <button data-country="${esc(c.code)}" ${isActive ? 'disabled' : ''} class="flex w-full items-center gap-3 text-left">
            <span class="text-3xl">${c.flag}</span>
            <span>
              <span class="block font-bold text-white">${esc(c.name)}</span>
              <span class="block text-xs ${isActive ? 'text-violet-300' : 'text-slate-400'}">${isActive ? 'Active' : `${freeCount} line${freeCount === 1 ? '' : 's'} free`}</span>
            </span>
          </button>
          <div class="mt-3 space-y-1.5">${lines}</div>
        </div>`;
      })
      .join('');
  }

  function applyProfile(profile) {
    state.profile = profile;
    renderMode(profile.mode);
    renderActiveLine(profile.activeLine);
    renderCredits(profile.credits);
    renderActivity(profile.recentActivity || []);
    renderCountryGrid();
  }

  /* ============================ Loaders =========================== */

  async function refreshAll() {
    const [profile, numbers] = await Promise.all([Api.profile(), Api.numbers()]);
    state.countries = numbers.countries;
    applyProfile(profile);
  }

  async function refreshNumbers() {
    state.countries = (await Api.numbers()).countries;
    renderCountryGrid();
  }

  /* ============================ Actions =========================== */

  /** Runs an action with a busy lock and shared error handling. */
  async function run(action) {
    if (state.busy) return;
    state.busy = true;
    document.body.style.cursor = 'progress';
    try {
      await action();
    } catch (err) {
      if (err.body?.profile) applyProfile(err.body.profile);
      if (err.body?.code === 'TRIAL_EXHAUSTED') openUpgrade();
      toast(err.message, 'error');
    } finally {
      state.busy = false;
      document.body.style.cursor = '';
    }
  }

  const switchLine = (payload) =>
    run(async () => {
      const profile = await Api.selectNumber(payload);
      applyProfile(profile);
      await refreshNumbers();
      toast(`Switched to ${profile.activeLine.flag} ${formatNumber(profile.activeLine.phoneNumber)}`, 'success');
    });

  const sendSms = () =>
    run(async () => {
      const to = $('toInput').value.trim();
      const text = $('smsInput').value.trim();
      if (!text) throw new Error('Type a message first.');
      const res = await Api.sendSms(to, text);
      applyProfile(res.profile);
      $('smsInput').value = '';
      $('charCount').textContent = '0 / 1600';
      toast(res.simulated ? 'Simulated SMS sent (no Telnyx key set).' : 'Text sent via Telnyx.', 'success');
    });

  const placeCall = () =>
    run(async () => {
      const res = await Api.call($('toInput').value.trim());
      applyProfile(res.profile);
      toast(res.simulated ? 'Simulated call placed.' : 'Calling via Telnyx…', 'success');
    });

  function openUpgrade() {
    $('upgradeModal').classList.remove('hidden');
    $('upgradeModal').classList.add('grid');
  }
  function closeUpgrade() {
    $('upgradeModal').classList.add('hidden');
    $('upgradeModal').classList.remove('grid');
  }

  /* ========================= App-to-app chat ====================== */

  async function loadContacts() {
    const { contacts } = await Api.contacts();
    const select = $('contactSelect');
    const previous = select.value;
    select.innerHTML = contacts.map((c) => `<option value="${esc(c.id)}" class="bg-ink-900">${esc(c.name)}</option>`).join('');
    if (contacts.some((c) => c.id === previous)) select.value = previous;
    await loadConversation();
  }

  async function loadConversation() {
    const peerId = $('contactSelect').value;
    const log = $('chatLog');
    if (!peerId) {
      log.innerHTML = '<p class="text-slate-500">No other users yet.</p>';
      return;
    }
    const { messages } = await Api.conversation(peerId);
    renderChat(messages);
  }

  function renderChat(messages) {
    const log = $('chatLog');
    log.innerHTML = messages.length
      ? messages
          .map((m) => {
            const mine = m.fromUserId === state.userId;
            return `<div class="flex ${mine ? 'justify-end' : 'justify-start'}">
              <div class="max-w-[75%] rounded-2xl px-3 py-2 ${mine ? 'bg-emerald-500 text-ink-950' : 'bg-ink-700 text-white'}">
                <p class="whitespace-pre-wrap break-words">${esc(m.text)}</p>
                <p class="mt-0.5 text-[10px] opacity-60">${esc(timeAgo(m.createdAt))}</p>
              </div>
            </div>`;
          })
          .join('')
      : '<p class="text-center text-slate-500">Say hi. App messages never use credits.</p>';
    log.scrollTop = log.scrollHeight;
  }

  function setTab(tab) {
    state.tab = tab;
    document.querySelectorAll('.tab').forEach((btn) => {
      const on = btn.dataset.tab === tab;
      btn.classList.toggle('bg-ink-700', on);
      btn.classList.toggle('text-white', on);
      btn.classList.toggle('text-slate-400', !on);
    });
    $('phonePanel').classList.toggle('hidden', tab !== 'phone');
    $('appPanel').classList.toggle('hidden', tab !== 'app');
    if (tab === 'app') run(loadContacts);
  }

  /* ============================ Wiring ============================ */

  function bindEvents() {
    $('countryGrid').addEventListener('click', (e) => {
      const lineBtn = e.target.closest('button[data-line]');
      const countryBtn = e.target.closest('button[data-country]');
      if (lineBtn && !lineBtn.disabled) switchLine({ numberId: lineBtn.dataset.line });
      else if (countryBtn && !countryBtn.disabled) switchLine({ country: countryBtn.dataset.country });
    });

    $('phonePanel').addEventListener('submit', (e) => {
      e.preventDefault();
      sendSms();
    });
    $('callBtn').addEventListener('click', () => {
      if (!$('toInput').reportValidity()) return;
      placeCall();
    });
    $('smsInput').addEventListener('input', (e) => {
      $('charCount').textContent = `${e.target.value.length} / 1600`;
    });

    document.querySelectorAll('.tab').forEach((btn) => btn.addEventListener('click', () => setTab(btn.dataset.tab)));
    $('paywall').addEventListener('click', (e) => {
      const action = e.target.closest('[data-action]')?.dataset.action;
      if (action === 'upgrade') openUpgrade();
      if (action === 'free-chat') setTab('app');
    });

    $('upgradeCta').addEventListener('click', openUpgrade);
    $('closeModal').addEventListener('click', closeUpgrade);
    $('confirmUpgrade').addEventListener('click', () =>
      run(async () => {
        applyProfile(await Api.upgrade());
        closeUpgrade();
        toast('Premium unlocked. Unlimited real calls and texts.', 'success');
      }),
    );

    $('contactSelect').addEventListener('change', () => run(loadConversation));
    $('chatRefresh').addEventListener('click', () => run(loadConversation));
    $('chatForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const input = $('chatInput');
      const text = input.value.trim();
      if (!text) return;
      run(async () => {
        const { messages } = await Api.sendChat($('contactSelect').value, text);
        input.value = '';
        renderChat(messages);
      });
    });

    $('userSelect').value = state.userId;
    $('userSelect').addEventListener('change', (e) => {
      state.userId = e.target.value;
      localStorage.setItem(USER_KEY, state.userId);
      run(async () => {
        await refreshAll();
        if (state.tab === 'app') await loadContacts();
      });
    });

    $('resetBtn').addEventListener('click', () =>
      run(async () => {
        if (!confirm('Reset all demo users, credits and lines?')) return;
        await Api.reset();
        await refreshAll();
        if (state.tab === 'app') await loadContacts();
        toast('Demo data reset. Everyone has 10 credits again.', 'success');
      }),
    );

    // Pick up changes made in another tab (e.g. the friend account) when returning.
    window.addEventListener('focus', () => {
      if (state.busy) return;
      refreshAll().catch(() => {});
      if (state.tab === 'app') loadConversation().catch(() => {});
    });
  }

  bindEvents();
  setTab('phone');
  run(refreshAll);
})();
