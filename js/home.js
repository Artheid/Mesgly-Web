import {
  appState,
  DAILY_SPIN_COOLDOWN_MS,
  getEffectiveUid,
  getSecretLink,
  isDefaultPlaceholderName,
  copyText,
  openModal,
  closeModal,
  showToast,
} from './config.js';
import { executeDailySpin } from './api.js';
import { completeOnboardingRegistration, saveSession } from './state.js';

const REEL_CARD_SAMPLES = [
  5, 10, 15, 20, 25, 45, 60, 85, 100, 120, 160, 210, 250, 290, 360, 420, 465, 500,
];
const REEL_TOTAL_CARDS = 45;
const REEL_WIN_INDEX = 36;

let spinCountdownTimer = null;
let onOnboardingCompleteCallback = null;

function getRarityForCoins(coins) {
  const val = Number(coins || 0);
  if (val <= 20) return { label: 'Common', cls: 'rarity-common' };
  if (val <= 100) return { label: 'Uncommon', cls: 'rarity-uncommon' };
  if (val <= 250) return { label: 'Rare', cls: 'rarity-rare' };
  if (val <= 450) return { label: 'Epic', cls: 'rarity-epic' };
  return { label: 'Legendary', cls: 'rarity-legendary' };
}

function createReelCard(coins, idx) {
  const rarity = getRarityForCoins(coins);
  const card = document.createElement('div');
  card.className = `reel-card ${rarity.cls}`;
  card.setAttribute('data-reel-idx', String(idx));

  const coinsEl = document.createElement('span');
  coinsEl.className = 'reel-card-coins tabular-nums';
  coinsEl.textContent = `🪙 ${coins}`;

  const rarityEl = document.createElement('span');
  rarityEl.className = 'reel-card-rarity';
  rarityEl.textContent = `(${rarity.label})`;

  card.append(coinsEl, rarityEl);
  return card;
}

function populateReelTrack(trackEl, winningCoins = null) {
  if (!trackEl) return;
  trackEl.style.transition = 'none';
  trackEl.style.transform = 'translateX(0px)';
  trackEl.innerHTML = '';

  for (let i = 0; i < REEL_TOTAL_CARDS; i += 1) {
    const val =
      winningCoins !== null && i === REEL_WIN_INDEX
        ? Number(winningCoins)
        : REEL_CARD_SAMPLES[Math.floor(Math.random() * REEL_CARD_SAMPLES.length)];
    trackEl.appendChild(createReelCard(val, i));
  }
}

function ensureReelsInitialized() {
  if (appState.spinLoading) return;
  ['home-reel-track', 'spin-reel-track'].forEach((id) => {
    const track = document.getElementById(id);
    if (track && track.children.length === 0) {
      populateReelTrack(track, null);
    }
  });
}

function getSpinCooldownInfo() {
  const now = Date.now();
  const nextSpinAt = Number(
    appState.session?.next_spin_at ?? appState.profileData?.next_spin_at ?? 0
  );
  if (nextSpinAt > now) {
    return {
      ready: false,
      remainingMs: nextSpinAt - now,
    };
  }

  const lastSpin = Number(
    appState.profileData?.last_spin ??
      appState.profileData?.last_spin_at ??
      appState.session?.last_spin_at ??
      0
  );
  if (!lastSpin) return { ready: true, remainingMs: 0 };
  const elapsed = now - lastSpin;
  if (elapsed < DAILY_SPIN_COOLDOWN_MS) {
    return {
      ready: false,
      remainingMs: DAILY_SPIN_COOLDOWN_MS - elapsed,
    };
  }
  return { ready: true, remainingMs: 0 };
}

function formatSpinCountdown(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = String(Math.floor(totalSec / 3600)).padStart(2, '0');
  const m = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
  const s = String(totalSec % 60).padStart(2, '0');
  return `${h}h : ${m}m : ${s}s`;
}

function stopSpinCountdownTicker() {
  if (spinCountdownTimer) {
    window.clearInterval(spinCountdownTimer);
    spinCountdownTimer = null;
  }
}

function applyCountdownUi(remainingMs) {
  const buttons = [
    document.getElementById('daily-spin-btn'),
    document.getElementById('home-spin-btn'),
  ].filter(Boolean);
  const statuses = [
    document.getElementById('spin-status-text'),
    document.getElementById('home-spin-status'),
  ].filter(Boolean);

  const label = `⏳ Next Spin in: ${formatSpinCountdown(remainingMs)}`;
  buttons.forEach((btn) => {
    btn.disabled = true;
    const span = btn.querySelector('span');
    if (span) span.textContent = label;
  });
  statuses.forEach((el) => {
    el.textContent = 'Daily spin unlocks automatically when the timer reaches 00h : 00m : 00s.';
  });
}

function startSpinCountdownTicker() {
  stopSpinCountdownTicker();
  spinCountdownTimer = window.setInterval(() => {
    if (appState.spinLoading) return;
    const { ready, remainingMs } = getSpinCooldownInfo();
    if (ready || remainingMs <= 0) {
      stopSpinCountdownTicker();
      renderSpin();
      return;
    }
    applyCountdownUi(remainingMs);
  }, 1000);
}

export function renderHome() {
  const s = appState.session;
  const p = appState.profileData;
  const uid = getEffectiveUid();

  const greetingEl = document.getElementById('home-profile-greeting');
  const subEl = document.getElementById('home-profile-sub');
  const createBtn = document.getElementById('home-create-account-btn');
  const lockNote = document.getElementById('home-profile-lock-note');

  const hasRealName = Boolean(s?.name && !isDefaultPlaceholderName(s.name));
  if (greetingEl) {
    greetingEl.textContent = hasRealName
      ? s.age
        ? `${s.name} · Age ${s.age}`
        : s.name
      : 'Welcome to Mesgly';
  }
  if (subEl) {
    subEl.textContent = hasRealName
      ? 'Friends see this name when opening your confession link.'
      : 'Enter your Name to activate your personal 8-digit secret link.';
  }

  if (createBtn) createBtn.hidden = Boolean(uid);
  if (lockNote) lockNote.hidden = !Boolean(uid);

  const coins =
    typeof s?.coins === 'number' ? s.coins : typeof p?.coins === 'number' ? p.coins : null;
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
    if (!link) {
      linkInput.placeholder = appState.isRegistering
        ? 'Creating your 8-digit link...'
        : 'Enter your Name above to create your 8-digit link...';
    }
  }
  if (copyBtn) copyBtn.disabled = !link;
  if (previewBtn) previewBtn.disabled = !link;

  renderSpin();
}

export function renderSpin() {
  ensureReelsInitialized();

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
    stopSpinCountdownTicker();
    buttons.forEach((btn) => {
      btn.disabled = true;
      const span = btn.querySelector('span');
      if (span) span.textContent = '🎡 SPIN NOW';
    });
    statuses.forEach((el) => {
      el.textContent = 'Set your Name first to unlock Daily Lucky Spin.';
    });
    return;
  }

  if (appState.spinLoading) {
    stopSpinCountdownTicker();
    buttons.forEach((btn) => {
      btn.disabled = true;
      const span = btn.querySelector('span');
      if (span) span.textContent = '🎡 Spinning Reel...';
    });
    statuses.forEach((el) => {
      el.textContent = 'Rolling the Lucky Card Reel...';
    });
    return;
  }

  const { ready, remainingMs } = getSpinCooldownInfo();
  if (!ready && remainingMs > 0) {
    applyCountdownUi(remainingMs);
    startSpinCountdownTicker();
    return;
  }

  stopSpinCountdownTicker();
  buttons.forEach((btn) => {
    btn.disabled = false;
    const span = btn.querySelector('span');
    if (span) span.textContent = '🎡 SPIN NOW';
  });
  statuses.forEach((el) => {
    el.textContent = 'Win 0–500 Coins every 24 hours.';
  });
}

async function handleDailySpin() {
  const uid = getEffectiveUid();
  if (!uid || appState.spinLoading) return;

  const { ready } = getSpinCooldownInfo();
  if (!ready) {
    renderSpin();
    return;
  }

  appState.spinLoading = true;
  renderSpin();

  const reelPairs = [
    {
      viewport: document.getElementById('home-reel-viewport'),
      track: document.getElementById('home-reel-track'),
    },
    {
      viewport: document.getElementById('spin-reel-viewport'),
      track: document.getElementById('spin-reel-track'),
    },
  ].filter((pair) => pair.track && pair.viewport);

  try {
    const res = await executeDailySpin(uid);
    const reward = Number(res.reward ?? res.coins_won ?? 0);
    const rarity = getRarityForCoins(reward);

    reelPairs.forEach(({ viewport, track }) => {
      populateReelTrack(track, reward);
      void track.offsetWidth;

      const targetCard = track.querySelector(`[data-reel-idx="${REEL_WIN_INDEX}"]`);
      const viewportW = viewport.clientWidth || 320;
      const cardOffsetLeft = targetCard ? targetCard.offsetLeft : REEL_WIN_INDEX * 122 + 14;
      const cardW = targetCard?.offsetWidth || 112;
      const centerTranslate = viewportW / 2 - (cardOffsetLeft + cardW / 2);

      track.style.transition = 'transform 5s cubic-bezier(0.15, 0.9, 0.2, 1)';
      track.style.transform = `translateX(${centerTranslate}px)`;
    });

    window.setTimeout(() => {
      reelPairs.forEach(({ track }) => {
        track.querySelector(`[data-reel-idx="${REEL_WIN_INDEX}"]`)?.classList.add('is-winner');
      });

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
      showToast(`Lucky Spin won +${reward} Coins (${rarity.label})!`);
    }, 5050);
  } catch (err) {
    appState.spinLoading = false;
    renderSpin();
    showToast(err.message || 'Lucky Spin unavailable right now.', true);
  }
}

export function openQuickProfileModal() {
  // Strictly lock editing out of Home/Settings once registered; post-onboarding edits happen only via /profile
  if (appState.session && !appState.needsOnboarding) {
    return;
  }
  const nameInput = document.getElementById('quick-profile-name');
  const ageInput = document.getElementById('quick-profile-age');
  const errEl = document.getElementById('quick-profile-error');

  if (nameInput) nameInput.value = '';
  if (ageInput) ageInput.value = '';
  if (errEl) {
    errEl.textContent = '';
    errEl.hidden = true;
  }
  openModal('modal-quick-profile');
  window.setTimeout(() => nameInput?.focus(), 60);
}

export function maybePromptQuickProfile() {
  if (!appState.needsOnboarding || getEffectiveUid()) return;
  openQuickProfileModal();
}

async function handleQuickProfileSubmit(e) {
  e.preventDefault();
  const nameInput = document.getElementById('quick-profile-name');
  const ageInput = document.getElementById('quick-profile-age');
  const errEl = document.getElementById('quick-profile-error');
  const saveBtn = document.getElementById('quick-profile-save-btn');

  const name = (nameInput?.value || '').trim();
  const rawAge = (ageInput?.value || '').trim();

  if (errEl) errEl.hidden = true;
  if (name.length < 2 || isDefaultPlaceholderName(name)) {
    if (errEl) {
      errEl.textContent = 'Enter your name or nickname (at least 2 characters).';
      errEl.hidden = false;
    }
    nameInput?.focus();
    return;
  }

  let age = null;
  if (rawAge) {
    const parsedAge = Number(rawAge);
    if (!Number.isInteger(parsedAge) || parsedAge < 10 || parsedAge > 120) {
      if (errEl) {
        errEl.textContent = 'Age must be between 10 and 120 (or leave blank).';
        errEl.hidden = false;
      }
      ageInput?.focus();
      return;
    }
    age = parsedAge;
  }

  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.textContent = 'Creating Link...';
  }
  try {
    await completeOnboardingRegistration({ name, age });
    closeModal('modal-quick-profile');
    showToast('Welcome! Your personal 8-digit secret link is ready.');
    if (typeof onOnboardingCompleteCallback === 'function') {
      onOnboardingCompleteCallback();
    }
  } catch (err) {
    if (errEl) {
      errEl.textContent = err.message || 'Could not create your profile right now.';
      errEl.hidden = false;
    }
  } finally {
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Create My Secret Link';
    }
  }
}

export function initHome({ onRetryRegistration, onOnboardingComplete } = {}) {
  onOnboardingCompleteCallback = onOnboardingComplete || onRetryRegistration || null;

  document.getElementById('home-create-account-btn')?.addEventListener('click', openQuickProfileModal);
  document.getElementById('quick-profile-form')?.addEventListener('submit', handleQuickProfileSubmit);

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
      let raw = input ? input.value.trim() : '';
      if (/^https?:\/\//i.test(raw)) {
        try {
          const parsed = new URL(raw);
          const param =
            parsed.searchParams.get('u') ||
            parsed.searchParams.get('uid') ||
            parsed.searchParams.get('start') ||
            parsed.searchParams.get('startapp') ||
            '';
          if (param) raw = param;
        } catch {
          // Keep raw string
        }
      }
      raw = raw.replace(/^ref_/i, '').replace(/^@+/, '').trim();
      if (!raw) {
        showToast('Enter a recipient ID or @username.', true);
        return;
      }
      window.location.assign(`./?u=${encodeURIComponent(raw)}`);
    });
  });

  document.getElementById('daily-spin-btn')?.addEventListener('click', handleDailySpin);
  document.getElementById('home-spin-btn')?.addEventListener('click', handleDailySpin);

  ensureReelsInitialized();
}
