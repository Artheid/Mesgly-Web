import {
  appState,
  DAILY_SPIN_COOLDOWN_MS,
  getEffectiveUid,
  getSecretLink,
  copyText,
  showToast,
} from './config.js';
import { executeDailySpin } from './api.js';
import { saveSession, syncLiveProfileFromBrain } from './state.js';

export function renderHome() {
  const s = appState.session;
  const p = appState.profileData;

  const coins = typeof p?.coins === 'number' ? p.coins : s?.coins;
  const msgTotal =
    appState.messages.length > 0
      ? appState.messages.length
      : typeof p?.message_count === 'number'
        ? p.message_count
        : s?.message_count;

  const statMsg = document.getElementById('stat-messages');
  const statCoins = document.getElementById('stat-coins');

  if (statMsg) {
    statMsg.textContent = typeof msgTotal === 'number' ? String(msgTotal) : '0';
  }
  if (statCoins) {
    statCoins.textContent = typeof coins === 'number' ? `${coins}` : '0';
  }

  const link = getSecretLink();
  const linkInput = document.getElementById('secret-link-input');
  const copyBtn = document.getElementById('copy-link-btn');
  const previewBtn = document.getElementById('open-test-link-btn');

  if (linkInput) linkInput.value = link;
  if (copyBtn) copyBtn.disabled = !link;
  if (previewBtn) previewBtn.disabled = !link;

  renderSpin();
}

export function renderSpin() {
  const btn = document.getElementById('daily-spin-btn');
  const statusEl = document.getElementById('spin-status-text');
  if (!btn || !statusEl) return;

  const uid = getEffectiveUid();
  if (!uid) {
    btn.disabled = true;
    statusEl.textContent = 'Preparing Lucky Spin...';
    return;
  }

  const lastSpin = Number(appState.profileData?.last_spin_at ?? appState.session?.last_spin_at ?? 0);
  const elapsed = Date.now() - lastSpin;
  const spinReady = !lastSpin || elapsed >= DAILY_SPIN_COOLDOWN_MS;
  const hrsLeft = Math.max(1, Math.ceil((DAILY_SPIN_COOLDOWN_MS - elapsed) / (60 * 60 * 1000)));

  if (!spinReady) {
    btn.disabled = true;
    btn.querySelector('span').textContent = `Cooldown (${hrsLeft}h)`;
    statusEl.textContent = `Next daily spin available in ~${hrsLeft}h.`;
    return;
  }

  btn.disabled = appState.spinLoading;
  btn.querySelector('span').textContent = appState.spinLoading ? 'Spinning...' : 'Spin Now';
  statusEl.textContent = 'Win 0–500 Coins every 24 hours.';
}

async function handleDailySpin() {
  const uid = getEffectiveUid();
  if (!uid || appState.spinLoading) return;

  appState.spinLoading = true;
  renderSpin();
  const wheel = document.getElementById('spin-wheel');

  try {
    const res = await executeDailySpin(uid);
    const reward = res.reward ?? res.coins_won ?? res.coins ?? 0;

    appState.spinAngle += 1440 + Math.floor(Math.random() * 360);
    if (wheel) wheel.style.transform = `rotate(${appState.spinAngle}deg)`;

    window.setTimeout(() => {
      if (appState.session) {
        const nextCoins =
          typeof res.balance === 'number'
            ? res.balance
            : typeof appState.session.coins === 'number'
              ? appState.session.coins + reward
              : reward;
        saveSession({
          ...appState.session,
          coins: nextCoins,
          last_spin_at: res.last_spin_at || Date.now(),
        });
      }
      appState.spinLoading = false;
      renderHome();
      showToast(`Lucky Spin won +${reward} Coins!`);
    }, 1500);
  } catch (err) {
    appState.spinLoading = false;
    renderSpin();
    showToast(err.message || 'Lucky Spin unavailable right now.', true);
  }
}

export function initHome() {
  document.getElementById('copy-link-btn')?.addEventListener('click', () => {
    const link = getSecretLink();
    if (link) copyText(link, 'Secret link copied!');
  });

  document.getElementById('open-test-link-btn')?.addEventListener('click', () => {
    const id = appState.session?.web_uid || appState.webUid;
    if (id) window.location.assign(`./?u=${encodeURIComponent(id)}`);
  });

  document.querySelectorAll('.quick-target-form-js').forEach((form) => {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = form.querySelector('input');
      const raw = input ? input.value.trim().replace(/^@+/, '') : '';
      if (!raw) {
        showToast('Enter a recipient ID or @username.', true);
        return;
      }
      window.location.assign(`./?u=${encodeURIComponent(raw)}`);
    });
  });

  document.getElementById('daily-spin-btn')?.addEventListener('click', handleDailySpin);
  syncLiveProfileFromBrain();
}
