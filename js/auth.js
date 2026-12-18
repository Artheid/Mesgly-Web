import {
  appState,
  getEffectiveUid,
  getSecretLink,
  isAdminSession,
  notifyStateChange,
  showToast,
} from './config.js';
import { requestOtpCode, verifyOtpCode } from './api.js';
import {
  saveSession,
  clearTelegramConnection,
  ensureWebSessionRegistered,
  syncLiveProfileFromBrain,
} from './state.js';

const authState = {
  phase: 'request', // 'request' | 'verify'
  pendingTelegramId: '',
  isSubmitting: false,
};

function getOtpBoxes() {
  return Array.from(document.querySelectorAll('#otp-boxes-grid .otp-box'));
}

function getOtpCodeValue() {
  return getOtpBoxes()
    .map((box) => box.value.trim())
    .join('');
}

function clearOtpBoxes() {
  getOtpBoxes().forEach((box) => {
    box.value = '';
  });
}

function setAuthError(elId, message) {
  const el = document.getElementById(elId);
  if (!el) return;
  if (!message) {
    el.textContent = '';
    el.hidden = true;
  } else {
    el.textContent = message;
    el.hidden = false;
  }
}

export function renderAuthView() {
  const s = appState.session;
  const connectedCard = document.getElementById('auth-connected-card');
  const requestCard = document.getElementById('auth-request-card');
  const verifyCard = document.getElementById('auth-verify-card');

  const webUidEl = document.getElementById('settings-web-uid');
  const linkCodeEl = document.getElementById('settings-secret-link');
  const displayNameEl = document.getElementById('settings-display-name');
  const userAgeEl = document.getElementById('settings-user-age');

  if (displayNameEl) displayNameEl.textContent = s?.name || 'Mesgly User';
  if (userAgeEl) userAgeEl.textContent = s?.age ? String(s.age) : '—';
  if (webUidEl) webUidEl.textContent = appState.webUid || s?.user_id || s?.web_uid || '—';
  if (linkCodeEl) linkCodeEl.textContent = getSecretLink() || '—';

  if (!connectedCard || !requestCard || !verifyCard) return;

  if (s?.is_connected && s?.telegram_uid) {
    connectedCard.hidden = false;
    requestCard.hidden = true;
    verifyCard.hidden = true;

    const nameEl = document.getElementById('auth-connected-name');
    const handleEl = document.getElementById('auth-connected-handle');
    const uidEl = document.getElementById('auth-connected-uid');
    const connWebUidEl = document.getElementById('auth-connected-webuid');

    if (nameEl) nameEl.textContent = s.name || 'Telegram Verified';
    if (handleEl) {
      handleEl.textContent = s.username
        ? `@${String(s.username).replace(/^@+/, '')}`
        : `UID ${s.telegram_uid}`;
    }
    if (uidEl) uidEl.textContent = String(s.telegram_uid);
    if (connWebUidEl) connWebUidEl.textContent = appState.webUid || s.user_id || s.web_uid || '—';
    return;
  }

  connectedCard.hidden = true;
  requestCard.hidden = authState.phase !== 'request';
  verifyCard.hidden = authState.phase !== 'verify';

  const targetLabel = document.getElementById('auth-otp-target');
  if (targetLabel) {
    targetLabel.textContent = authState.pendingTelegramId || 'your Telegram account';
  }
}

async function handleRequestOtpSubmit(e) {
  e.preventDefault();
  if (authState.isSubmitting) return;

  setAuthError('auth-request-error', '');
  const inputEl = document.getElementById('auth-telegram-input');
  const rawInput = inputEl ? inputEl.value.trim() : '';

  if (!rawInput || /\s/.test(rawInput)) {
    setAuthError('auth-request-error', 'Enter a valid Telegram @username or numeric UID.');
    return;
  }

  const submitBtn = document.getElementById('auth-request-btn');
  const spinner = document.getElementById('auth-request-spinner');
  authState.isSubmitting = true;
  if (submitBtn) submitBtn.disabled = true;
  if (spinner) spinner.hidden = false;

  try {
    await requestOtpCode(rawInput, appState.webUid || getEffectiveUid());
    authState.pendingTelegramId = rawInput;
    authState.phase = 'verify';
    clearOtpBoxes();
    setAuthError('auth-verify-error', '');
    renderAuthView();
    showToast('6-digit OTP sent to @MesglyBot on Telegram.');
    window.setTimeout(() => getOtpBoxes()[0]?.focus(), 80);
  } catch (err) {
    const msg = err.message || 'Could not request verification OTP.';
    setAuthError('auth-request-error', msg);
    showToast(msg, true);
  } finally {
    authState.isSubmitting = false;
    if (submitBtn) submitBtn.disabled = false;
    if (spinner) spinner.hidden = true;
  }
}

async function handleVerifyOtpSubmit(e, onMergedCallback) {
  e.preventDefault();
  if (authState.isSubmitting) return;

  setAuthError('auth-verify-error', '');
  const code = getOtpCodeValue();

  if (!/^\d{6}$/.test(code)) {
    setAuthError('auth-verify-error', 'Enter all 6 digits of the OTP from @MesglyBot.');
    return;
  }

  const verifyBtn = document.getElementById('auth-verify-btn');
  const spinner = document.getElementById('auth-verify-spinner');
  authState.isSubmitting = true;
  if (verifyBtn) verifyBtn.disabled = true;
  if (spinner) spinner.hidden = false;

  try {
    const res = await verifyOtpCode(
      code,
      appState.webUid || getEffectiveUid(),
      authState.pendingTelegramId
    );
    if (!res || (res.success !== true && res.ok !== true)) {
      throw new Error(res?.error || 'OTP verification failed.');
    }

    const user = res.user || res.profile || res;
    const resolvedUid = String(
      user.telegram_id ||
        user.telegram_uid ||
        res.telegram_id ||
        res.user_id ||
        user.uid ||
        user.id ||
        authState.pendingTelegramId
    );
    const resolvedUsername = String(
      user.username || (authState.pendingTelegramId.startsWith('@') ? authState.pendingTelegramId.slice(1) : '')
    );
    const serverAdmin = Boolean(res.is_admin === true || user.is_admin === true);
    const resolvedUserId = String(res.user_id || user.user_id || appState.webUid || resolvedUid);

    const verifiedSession = {
      ...(appState.session || {}),
      user_id: resolvedUserId,
      web_uid: appState.webUid || resolvedUserId,
      auth_token: res.auth_token || appState.authToken || appState.session?.auth_token || '',
      is_connected: true,
      is_admin: serverAdmin,
      telegram_uid: resolvedUid,
      username: resolvedUsername,
      name: user.name || user.first_name || appState.session?.name || 'Telegram User',
      coins:
        typeof res.coins === 'number'
          ? res.coins
          : typeof user.coins === 'number'
            ? user.coins
            : appState.session?.coins ?? 0,
      message_count:
        typeof user.total_received === 'number'
          ? user.total_received
          : typeof user.message_count === 'number'
            ? user.message_count
            : appState.session?.message_count ?? 0,
      is_vip: typeof user.is_vip === 'boolean' ? user.is_vip : Boolean(appState.session?.is_vip),
      last_spin_at: Number(user.last_spin ?? user.last_spin_at ?? appState.session?.last_spin_at ?? 0),
    };
    const isAdmin = isAdminSession(verifiedSession);
    verifiedSession.is_admin = isAdmin;

    saveSession(verifiedSession);
    authState.phase = 'request';
    authState.pendingTelegramId = '';
    clearOtpBoxes();
    renderAuthView();
    showToast(isAdmin ? 'Telegram & Master Admin verified!' : 'Telegram verified and linked!');

    if (typeof onMergedCallback === 'function') {
      onMergedCallback();
    } else {
      syncLiveProfileFromBrain();
    }
  } catch (err) {
    const msg = err.message || 'Invalid or expired 6-digit OTP.';
    setAuthError('auth-verify-error', msg);
    showToast(msg, true);
  } finally {
    authState.isSubmitting = false;
    if (verifyBtn) verifyBtn.disabled = false;
    if (spinner) spinner.hidden = true;
  }
}

function bindOtpBoxes() {
  const boxes = getOtpBoxes();
  boxes.forEach((box, idx) => {
    box.addEventListener('input', () => {
      box.value = box.value.replace(/\D/g, '').slice(-1);
      setAuthError('auth-verify-error', '');
      if (box.value && idx < boxes.length - 1) {
        boxes[idx + 1].focus();
      }
    });

    box.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !box.value && idx > 0) {
        boxes[idx - 1].focus();
        boxes[idx - 1].value = '';
      }
    });

    box.addEventListener('paste', (e) => {
      const pasted = (e.clipboardData?.getData('text') || '').replace(/\D/g, '').slice(0, 6);
      if (!pasted) return;
      e.preventDefault();
      boxes.forEach((b, i) => {
        b.value = pasted[i] || '';
      });
      boxes[Math.min(pasted.length, boxes.length - 1)]?.focus();
    });
  });
}

export function initAuth({ onAuthenticatedSync } = {}) {
  document.getElementById('auth-request-form')?.addEventListener('submit', handleRequestOtpSubmit);
  document.getElementById('auth-verify-form')?.addEventListener('submit', (e) =>
    handleVerifyOtpSubmit(e, onAuthenticatedSync)
  );

  document.getElementById('auth-back-btn')?.addEventListener('click', () => {
    authState.phase = 'request';
    setAuthError('auth-verify-error', '');
    clearOtpBoxes();
    renderAuthView();
  });

  document.getElementById('auth-resend-btn')?.addEventListener('click', async () => {
    if (!authState.pendingTelegramId || authState.isSubmitting) return;
    authState.isSubmitting = true;
    setAuthError('auth-verify-error', '');
    try {
      await requestOtpCode(authState.pendingTelegramId, appState.webUid || getEffectiveUid());
      clearOtpBoxes();
      showToast('New 6-digit OTP sent to @MesglyBot.');
      getOtpBoxes()[0]?.focus();
    } catch (err) {
      const msg = err.message || 'Failed to resend OTP.';
      setAuthError('auth-verify-error', msg);
      showToast(msg, true);
    } finally {
      authState.isSubmitting = false;
    }
  });

  document.getElementById('auth-logout-btn')?.addEventListener('click', async () => {
    clearTelegramConnection();
    authState.phase = 'request';
    authState.pendingTelegramId = '';
    await ensureWebSessionRegistered();
    notifyStateChange();
    renderAuthView();
    showToast('Telegram unlinked.');
    if (typeof onAuthenticatedSync === 'function') {
      onAuthenticatedSync();
    }
  });

  bindOtpBoxes();
  renderAuthView();
}
