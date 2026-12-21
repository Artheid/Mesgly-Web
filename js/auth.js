import {
  appState,
  PREF_COMPACT_KEY,
  PREF_TOAST_KEY,
  getEffectiveUid,
  getSecretLink,
  copyText,
  showToast,
} from './config.js';
import { requestOtpCode, verifyOtpCode } from './api.js';
import { saveSession, clearTelegramConnection } from './state.js';

let pendingTelegramTarget = '';
let authPhase = 'request'; // 'request' | 'verify'
let onAuthSyncCallback = null;

function getOtpBoxes() {
  return Array.from(document.querySelectorAll('#otp-boxes-grid .otp-box'));
}

function getOtpValue() {
  return getOtpBoxes()
    .map((input) => input.value.trim())
    .join('');
}

function clearOtpBoxes() {
  getOtpBoxes().forEach((box) => {
    box.value = '';
  });
}

function wireOtpBoxes() {
  const boxes = getOtpBoxes();
  boxes.forEach((box, idx) => {
    box.addEventListener('input', () => {
      const digits = box.value.replace(/\D/g, '');
      box.value = digits.slice(-1);
      if (box.value && idx < boxes.length - 1) {
        boxes[idx + 1].focus();
      }
    });

    box.addEventListener('keydown', (event) => {
      if (event.key === 'Backspace' && !box.value && idx > 0) {
        boxes[idx - 1].focus();
      }
    });

    box.addEventListener('paste', (event) => {
      const pasted = (event.clipboardData?.getData('text') || '').replace(/\D/g, '');
      if (!pasted) return;
      event.preventDefault();
      for (let i = 0; i < boxes.length; i++) {
        boxes[i].value = pasted[i] || '';
      }
      const nextFocus = Math.min(pasted.length, boxes.length - 1);
      boxes[nextFocus]?.focus();
    });
  });
}

export function renderAuthView() {
  const session = appState.session;
  const uid = getEffectiveUid(session);
  const connected = Boolean(session?.is_connected);

  const displayNameEl = document.getElementById('settings-display-name');
  const ageEl = document.getElementById('settings-user-age');
  const webUidEl = document.getElementById('settings-web-uid');
  const secretLinkEl = document.getElementById('settings-secret-link');

  if (displayNameEl) displayNameEl.textContent = session?.name || 'Not set';
  if (ageEl) ageEl.textContent = session?.age ? String(session.age) : 'Hidden';
  if (webUidEl) webUidEl.textContent = uid || 'Not registered';
  if (secretLinkEl) secretLinkEl.textContent = uid ? getSecretLink(session) : '—';

  const connectedCard = document.getElementById('auth-connected-card');
  const requestCard = document.getElementById('auth-request-card');
  const verifyCard = document.getElementById('auth-verify-card');

  if (connectedCard) connectedCard.hidden = !connected;
  if (requestCard) requestCard.hidden = connected || authPhase !== 'request';
  if (verifyCard) verifyCard.hidden = connected || authPhase !== 'verify';

  if (connected) {
    const connName = document.getElementById('auth-connected-name');
    const connHandle = document.getElementById('auth-connected-handle');
    const connUid = document.getElementById('auth-connected-uid');
    const connWebUid = document.getElementById('auth-connected-webuid');

    if (connName) connName.textContent = session?.name || 'Telegram User';
    if (connHandle) {
      connHandle.textContent = session?.username
        ? `@${String(session.username).replace(/^@/, '')}`
        : '—';
    }
    if (connUid) connUid.textContent = session?.telegram_id || uid || '—';
    if (connWebUid) connWebUid.textContent = session?.web_uid || uid || '—';
  }
}

async function handleRequestOtpSubmit(event) {
  event.preventDefault();
  const input = document.getElementById('auth-telegram-input');
  const errEl = document.getElementById('auth-request-error');
  const btn = document.getElementById('auth-request-btn');
  const spinner = document.getElementById('auth-request-spinner');
  const target = input?.value.trim() || '';

  if (!target) return;
  if (errEl) {
    errEl.hidden = true;
    errEl.textContent = '';
  }
  if (btn) btn.disabled = true;
  if (spinner) spinner.hidden = false;

  try {
    await requestOtpCode(target, getEffectiveUid());
    pendingTelegramTarget = target;
    authPhase = 'verify';

    const otpTargetEl = document.getElementById('auth-otp-target');
    if (otpTargetEl) otpTargetEl.textContent = target;

    clearOtpBoxes();
    renderAuthView();
    getOtpBoxes()[0]?.focus();
    showToast('6-digit OTP sent via @MesglyBot in Telegram!');
  } catch (err) {
    if (errEl) {
      errEl.textContent = err?.message || 'Could not send OTP. Start @MesglyBot first.';
      errEl.hidden = false;
    }
  } finally {
    if (btn) btn.disabled = false;
    if (spinner) spinner.hidden = true;
  }
}

async function handleVerifyOtpSubmit(event) {
  event.preventDefault();
  const otp = getOtpValue();
  const errEl = document.getElementById('auth-verify-error');
  const btn = document.getElementById('auth-verify-btn');
  const spinner = document.getElementById('auth-verify-spinner');

  if (otp.length !== 6) {
    if (errEl) {
      errEl.textContent = 'Enter all 6 digits of your Telegram OTP code.';
      errEl.hidden = false;
    }
    return;
  }

  if (errEl) {
    errEl.hidden = true;
    errEl.textContent = '';
  }
  if (btn) btn.disabled = true;
  if (spinner) spinner.hidden = false;

  try {
    const res = await verifyOtpCode(pendingTelegramTarget, otp, getEffectiveUid());
    const userObj = res?.user || res;
    saveSession({
      ...userObj,
      auth_token: res?.auth_token || userObj?.auth_token || '',
      is_admin: userObj?.is_admin === true || res?.is_admin === true,
      is_connected: true,
      platform: 'telegram',
    });
    authPhase = 'request';
    renderAuthView();
    showToast('Telegram account verified & linked!');
    if (typeof onAuthSyncCallback === 'function') {
      await onAuthSyncCallback();
    }
  } catch (err) {
    if (errEl) {
      errEl.textContent = err?.message || 'Invalid or expired OTP code.';
      errEl.hidden = false;
    }
  } finally {
    if (btn) btn.disabled = false;
    if (spinner) spinner.hidden = true;
  }
}

export function initAuth({ onAuthenticatedSync } = {}) {
  onAuthSyncCallback = onAuthenticatedSync || null;

  wireOtpBoxes();

  document
    .getElementById('auth-request-form')
    ?.addEventListener('submit', handleRequestOtpSubmit);

  document
    .getElementById('auth-verify-form')
    ?.addEventListener('submit', handleVerifyOtpSubmit);

  document.getElementById('auth-back-btn')?.addEventListener('click', () => {
    authPhase = 'request';
    clearOtpBoxes();
    renderAuthView();
  });

  document.getElementById('auth-resend-btn')?.addEventListener('click', async () => {
    if (!pendingTelegramTarget) return;
    const resendBtn = document.getElementById('auth-resend-btn');
    if (resendBtn) resendBtn.disabled = true;
    try {
      await requestOtpCode(pendingTelegramTarget, getEffectiveUid());
      clearOtpBoxes();
      getOtpBoxes()[0]?.focus();
      showToast('A fresh OTP was sent via @MesglyBot.');
    } catch (err) {
      showToast(err?.message || 'Failed to resend OTP.', true);
    } finally {
      if (resendBtn) resendBtn.disabled = false;
    }
  });

  document.getElementById('auth-logout-btn')?.addEventListener('click', () => {
    clearTelegramConnection();
    authPhase = 'request';
    renderAuthView();
    showToast('Telegram account unlinked.');
  });

  document.getElementById('settings-copy-link-btn')?.addEventListener('click', async () => {
    const link = getSecretLink();
    if (!link) return;
    const ok = await copyText(link);
    showToast(ok ? 'Link copied!' : 'Failed to copy link.', !ok);
  });

  const compactToggle = document.getElementById('pref-compact-inbox');
  if (compactToggle) {
    compactToggle.checked = localStorage.getItem(PREF_COMPACT_KEY) === 'true';
    compactToggle.addEventListener('change', () => {
      const next = compactToggle.checked;
      localStorage.setItem(PREF_COMPACT_KEY, String(next));
      document.getElementById('messages-list')?.classList.toggle('is-compact-inbox', next);
      showToast(next ? 'Compact inbox enabled' : 'Standard inbox spacing');
    });
  }

  const toastToggle = document.getElementById('pref-toast-alerts');
  if (toastToggle) {
    toastToggle.checked = localStorage.getItem(PREF_TOAST_KEY) !== 'false';
    toastToggle.addEventListener('change', () => {
      localStorage.setItem(PREF_TOAST_KEY, String(toastToggle.checked));
      if (toastToggle.checked) showToast('Toast alerts enabled');
    });
  }

  renderAuthView();
}
