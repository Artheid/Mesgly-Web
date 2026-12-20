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
import { executeDailySpin, updateWebProfile } from './api.js';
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

  const greetingEl = document.getElementById('home-profile-greeting');
  const subEl = document.getElementById('home-profile-sub');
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
      : 'Add your Name & Age (takes 5s) so friends recognize your link.';
  }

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

export function openQuickProfileModal() {
  const s = appState.session;
  const nameInput = document.getElementById('quick-profile-name');
  const ageInput = document.getElementById('quick-profile-age');
  const errEl = document.getElementById('quick-profile-error');

  if (nameInput) {
    nameInput.value = s?.name && !isDefaultPlaceholderName(s.name) ? s.name : '';
  }
  if (ageInput) {
    ageInput.value = s?.age ? String(s.age) : '';
  }
  if (errEl) {
    errEl.textContent = '';
    errEl.hidden = true;
  }
  openModal('modal-quick-profile');
}

export function maybePromptQuickProfile() {
  const s = appState.session;
  if (!s || s.is_connected || s.profile_completed) return;
  if (!isDefaultPlaceholderName(s.name)) return;
  try {
    if (window.sessionStorage.getItem('mesgly_skip_profile') === '1') return;
  } catch {
    // Ignore storage restriction
  }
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
      errEl.textContent = 'Enter your real name or nickname (at least 2 characters).';
      errEl.hidden = false;
    }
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
      return;
    }
    age = parsedAge;
  }

  if (saveBtn) saveBtn.disabled = true;
  try {
    const uid = getEffectiveUid();
    let serverUser = null;
    if (uid && appState.authToken) {
      const res = await updateWebProfile(uid, { name, age: age || undefined });
      serverUser = res?.user || res || null;
    }
    if (appState.session) {
      saveSession({
        ...appState.session,
        name: serverUser?.name || name,
        age: typeof serverUser?.age === 'number' ? serverUser.age : age,
        profile_completed: true,
      });
    }
    closeModal('modal-quick-profile');
    showToast('Profile saved!');
  } catch (err) {
    if (appState.session) {
      saveSession({
        ...appState.session,
        name,
        age,
        profile_completed: true,
      });
    }
    closeModal('modal-quick-profile');
    showToast(err.message ? `Saved locally (${err.message})` : 'Profile saved!');
  } finally {
    if (saveBtn) saveBtn.disabled = false;
  }
}

export function initHome({ onRetryRegistration } = {}) {
  document.getElementById('open-quick-profile-btn')?.addEventListener('click', openQuickProfileModal);
  document.getElementById('settings-edit-profile-btn')?.addEventListener('click', openQuickProfileModal);
  document.getElementById('quick-profile-skip-btn')?.addEventListener('click', () => {
    try {
      window.sessionStorage.setItem('mesgly_skip_profile', '1');
    } catch {
      // Ignore storage restriction
    }
    closeModal('modal-quick-profile');
  });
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

  document.getElementById('retry-register-btn')?.addEventListener('click', async () => {
    const session = await ensureWebSessionRegistered();
    if (session && typeof onRetryRegistration === 'function') {
      onRetryRegistration();
    }
  });

  document.getElementById('daily-spin-btn')?.addEventListener('click', handleDailySpin);
  document.getElementById('home-spin-btn')?.addEventListener('click', handleDailySpin);
}
