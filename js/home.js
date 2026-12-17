import {
  appState,
  DAILY_SPIN_COOLDOWN_MS,
  getEffectiveUid,
  getSecretLink,
  copyText,
  showToast,
} from './config.js';
import { executeDailySpin } from './api.js';
import { ensureWebSessionRegistered, saveSession } from './state.js';

function getSpinCooldownInfo() {
  const nextSpinAt = Number(appState.session?.next_spin_at ?? appState.profileData?.next_spin_at ?? 0);
  if (nextSpinAt > Date.now()) {
    const remaining = nextSpinAt - Date.now();
    return {
      ready: false,
      hrsLeft: Math.max(1, Math.ceil(remaining / (60 * 60 * 1000))),
    };
  }

  const lastSpin = Number(
    appState.profileData?.last_spin ??
      appState.profileData?.last_spin_at ??
      appState.session?.last_spin_at ??
      0
  );
  if (!lastSpin) return { ready: true, hrsLeft: 0 };
  const elapsed = Date.now() - lastSpin;
  if (elapsed < DAILY_SPIN_COOLDOWN_MS) {
    return {
      ready: false,
      hrsLeft: Math.max(1, Math.ceil((DAILY_SPIN_COOLDOWN_MS - elapsed) / (60 * 60 * 1000))),
    };
  }
  return { ready: true, hrsLeft: 0 };
}

export function renderHome() {
  const s = appState.session;
  const p = appState.profileData;

  const coins = typeof s?.coins === 'number' ? s.coins : typeof p?.coins === 'number' ? p.coins : null;
  const msgTotal =
    appState.messages.length > 0
      ? appState.messages.length
      : typeof s?.message_count === 'number'
        ? s.message_count
        : typeof p?.total_received === 'number'
          ? p.total_received
          : 0;

  const statMsg = document.getElementById('stat-messages');
  const statCoins = document.getElementById('stat-coins');

  if (statMsg) {
    statMsg.textContent = appState.isRegistering ? '—' : String(msgTotal);
  }
  if (statCoins) {
    statCoins.textContent =
      appState.isRegistering ? '—' : typeof coins === 'number' ? String(coins) : '0';
  }

  const link = getSecretLink();
  const linkInput = document.getElementById('secret-link-input');
  const copyBtn = document.getElementById('copy-link-btn');
  const previewBtn = document.getElementById('open-test-link-btn');

  if (linkInput) {
    linkInput.value = link;
    if (!link && appState.isRegistering) {
      linkInput.placeholder = 'Registering your 8-digit link...';
    }
  }
  if (copyBtn) copyBtn.disabled = !link;
  if (previewBtn) previewBtn.disabled = !link;

  renderSpin();
}

export function renderSpin() {
  const buttons = [
    document.getElementById('daily-spin-btn'),
    document.getElementById('home-spin-btn'),
  ].filter(Boolean);
  const statuses = [
    document.getElementById('spin-status-text'),
    document.getElementById('home-spin-status'),
  ].filter(Boolean);

  if (buttons.length === 0) return;

  const uid = getEffectiveUid();
  if (!uid) {
    buttons.forEach((btn) => {
      btn.disabled = true;
    });
    statuses.forEach((el) => {
      el.textContent = 'Preparing Lucky Spin...';
    });
    return;
  }

  const { ready, hrsLeft } = getSpinCooldownInfo();

  if (!ready) {
    buttons.forEach((btn) => {
      btn.disabled = true;
      const span = btn.querySelector('span');
      if (span) span.textContent = `Cooldown (${hrsLeft}h)`;
    });
    statuses.forEach((el) => {
      el.textContent = `Next daily spin available in ~${hrsLeft}h.`;
    });
    return;
  }

  buttons.forEach((btn) => {
    btn.disabled = appState.spinLoading;
    const span = btn.querySelector('span');
    if (span) span.textContent = appState.spinLoading ? 'Spinning...' : 'Spin Now';
  });
  statuses.forEach((el) => {
    el.textContent = 'Win 0–500 Coins every 24 hours.';
  });
}

async function handleDailySpin() {
  const uid = getEffectiveUid();
  if (!uid || appState.spinLoading) return;

  appState.spinLoading = true;
  renderSpin();

  const wheels = [
    document.getElementById('spin-wheel'),
    document.getElementById('home-spin-wheel'),
  ].filter(Boolean);

  try {
    const res = await executeDailySpin(uid);
    const reward = res.reward ?? res.coins_won ?? 0;

    appState.spinAngle += 1440 + Math.floor(Math.random() * 360);
    wheels.forEach((w) => {
      w.style.transform = `rotate(${appState.spinAngle}deg)`;
    });

    window.setTimeout(() => {
      if (appState.session) {
        const nextCoins =
          typeof res.coins === 'number'
            ? res.coins
            : typeof res.balance === 'number'
              ? res.balance
              : (appState.session.coins || 0) + reward;
        saveSession({
          ...appState.session,
          coins: nextCoins,
          last_spin_at: Date.now(),
          next_spin_at: Number(res.next_spin_at || Date.now() + DAILY_SPIN_COOLDOWN_MS),
        });
      }
      appState.spinLoading = false;
      renderHome();
      const tierText = res.tier ? ` (${res.tier})` : '';
      showToast(`Lucky Spin won +${reward} Coins${tierText}!`);
    }, 1500);
  } catch (err) {
    appState.spinLoading = false;
    renderSpin();
    showToast(err.message || 'Lucky Spin unavailable right now.', true);
  }
}

export function initHome({ onRetryRegistration } = {}) {
  document.getElementById('copy-link-btn')?.addEventListener('click', () => {
    const link = getSecretLink();
    if (link) copyText(link, 'Secret link copied!');
  });

  document.getElementById('open-test-link-btn')?.addEventListener('click', () => {
    const id = getEffectiveUid();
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

  document.getElementById('retry-register-btn')?.addEventListener('click', async () => {
    const session = await ensureWebSessionRegistered();
    if (session && typeof onRetryRegistration === 'function') {
      onRetryRegistration();
    }
  });

  document.getElementById('daily-spin-btn')?.addEventListener('click', handleDailySpin);
  document.getElementById('home-spin-btn')?.addEventListener('click', handleDailySpin);
}
