export const API_BASE = 'https://mesgly-api.artheid.workers.dev';
export const PROD_ORIGIN = 'https://mesgly.artheid.workers.dev';

export const SESSION_KEY = 'mesgly_web_session';
export const WEB_UID_KEY = 'mesgly_web_uid';
export const PREF_COMPACT_KEY = 'mesgly_pref_compact_inbox';
export const PREF_TOAST_KEY = 'mesgly_pref_toasts';

export const DAILY_SPIN_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export const BOT_URL = 'https://t.me/MesglyBot';
export const MINI_APP_URL = 'https://t.me/MesglyBot/app';
export const DEFAULT_ADSGRAM_BLOCK_ID = '66582';
export const SUPPORT_URL = 'https://support.artheid.workers.dev/pages/app-home?app=mesgly';
export const PRIVACY_URL =
  'https://support.artheid.workers.dev/pages/doc-view?app=mesgly&id=doc_mesgly_privacy';
export const TERMS_URL =
  'https://support.artheid.workers.dev/pages/doc-view?app=mesgly&id=doc_mesgly_terms';
export const STUDIO_EMAIL = 'artheidstudio@gmail.com';

export const BOT_COMMANDS = [
  { command: '/start', description: 'Open main menu & welcome card' },
  { command: '/link', description: 'View and copy your secret confession link' },
  { command: '/messages', description: 'Browse recent anonymous messages' },
  { command: '/profile', description: 'Edit your display name and age' },
  { command: '/spin', description: 'Run your 24h daily lucky coin spin' },
  { command: '/coins', description: 'Check coin balance & VIP pass status' },
  { command: '/help', description: 'Show quick commands and support tips' },
];

export const CONFESSION_STARTER_PROMPTS = [
  "Tell me something honest you've never said out loud.",
  'What was your very first impression of me?',
  'If we had zero awkwardness, what would you ask me?',
  'What is one habit or vibe of mine you secretly admire?',
  'Drop an unpopular opinion or inside joke about us.',
  'What song reminds you of me and why?',
];

export const REPLY_STARTER_CHIPS = [
  'Whoa, thank you for telling me this!',
  'Wait... give me one more hint about who you are!',
  'This honestly made my day better.',
  'Haha I think I know who sent this!',
];

export const appState = {
  currentModule: 'home',
  session: null,
  needsOnboarding: false,
  messages: [],
  messageFilter: 'all',
  storePackages: [],
  storeTab: 'coins',
  selectedPackageId: null,
  paymentNumbers: {
    bkash: '',
    nagad: '',
  },
  orders: [],
  leaderboardTab: 'messages',
  leaderboards: {
    messages: [],
    rich: [],
  },
  adminSelectedUid: null,
  adminOverview: {
    settings: {
      maintenance_mode: false,
      global_ads_enabled: true,
    },
    orders: [],
    users: [],
    ads_config: null,
  },
  adsgram: {
    loaded: false,
    is_active: true,
    tma_reward_block_id: DEFAULT_ADSGRAM_BLOCK_ID,
    tma_post_block_id: '',
    reward_coins: 15,
    cooldown_minutes: 15,
    language: 'en',
    can_watch: true,
    remaining_ms: 0,
    cooldown_remaining_minutes: 0,
    next_ad_at: 0,
  },
};

const stateListeners = new Set();

export function onStateChange(listener) {
  if (typeof listener !== 'function') return () => {};
  stateListeners.add(listener);
  return () => stateListeners.delete(listener);
}

export function notifyStateChange() {
  stateListeners.forEach((listener) => {
    try {
      listener(appState);
    } catch {
      // keep subscriber loop resilient
    }
  });
}

let routerHandler = null;

export function registerRouter(fn) {
  routerHandler = fn;
}

export function navigateTo(moduleName) {
  if (typeof routerHandler === 'function') {
    routerHandler(moduleName);
  }
}

export function isAdminSession(session = appState.session) {
  return Boolean(session && session.is_admin === true);
}

export function isDefaultPlaceholderName(name) {
  const clean = String(name || '').trim().toLowerCase();
  return (
    !clean ||
    clean === 'guest' ||
    clean === 'anonymous' ||
    clean === 'mesgly user' ||
    clean === 'web user' ||
    clean.startsWith('user_') ||
    clean.startsWith('web_')
  );
}

export function getEffectiveUid(session = appState.session) {
  if (!session) return '';
  return String(session.user_id || session.telegram_id || session.web_uid || '').trim();
}

export function getSecretLink(session = appState.session) {
  const uid = getEffectiveUid(session);
  if (!uid) return '';
  const origin =
    typeof window !== 'undefined' &&
    window.location?.origin &&
    !window.location.origin.includes('localhost') &&
    !window.location.origin.includes('127.0.0.1')
      ? window.location.origin
      : PROD_ORIGIN;
  return `${origin}/?u=${encodeURIComponent(uid)}`;
}

export function getInitial(name) {
  const clean = String(name || '').trim();
  return clean ? clean.charAt(0).toUpperCase() : 'M';
}

export function toMillis(value) {
  if (!value) return 0;
  if (typeof value === 'number') {
    return value < 1e12 ? value * 1000 : value;
  }
  if (typeof value === 'object' && typeof value._seconds === 'number') {
    return value._seconds * 1000;
  }
  if (typeof value === 'object' && typeof value.seconds === 'number') {
    return value.seconds * 1000;
  }
  const parsed = Date.parse(String(value));
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function formatChatTimestamp(value) {
  const ms = toMillis(value) || Date.now();
  try {
    return new Date(ms).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function formatDateTime(value) {
  const ms = toMillis(value);
  if (!ms) return '—';
  try {
    return new Date(ms).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

export function copyText(text) {
  const str = String(text || '');
  if (!str) return Promise.resolve(false);
  if (navigator?.clipboard?.writeText) {
    return navigator.clipboard
      .writeText(str)
      .then(() => true)
      .catch(() => fallbackCopy(str));
  }
  return Promise.resolve(fallbackCopy(str));
}

function fallbackCopy(str) {
  try {
    const area = document.createElement('textarea');
    area.value = str;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-9999px';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

export function createErrorCopyButton(text) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'error-copy-btn';
  btn.textContent = 'Copy';
  btn.addEventListener('click', async () => {
    const ok = await copyText(text);
    btn.textContent = ok ? 'Copied' : 'Failed';
    setTimeout(() => {
      btn.textContent = 'Copy';
    }, 1500);
  });
  return btn;
}

export function showToast(message, isError = false) {
  if (!isError && localStorage.getItem(PREF_TOAST_KEY) === 'false') {
    return;
  }

  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = isError ? 'toast-item is-error' : 'toast-item';

  if (isError) {
    const span = document.createElement('span');
    span.className = 'error-copy-text';
    span.textContent = String(message || 'Something went wrong');
    toast.appendChild(span);
    toast.appendChild(createErrorCopyButton(span.textContent));
  } else {
    toast.innerHTML = `
      <svg class="toast-check-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <polyline points="20 6 9 17 4 12" />
      </svg>
      <span></span>
    `;
    const textEl = toast.querySelector('span');
    if (textEl) textEl.textContent = String(message || '');
  }

  container.appendChild(toast);
  const ttl = isError ? 5000 : 2000;
  setTimeout(() => {
    toast.classList.add('is-leaving');
    setTimeout(() => toast.remove(), 180);
  }, ttl);
}

export function initErrorCopySystem() {
  document.addEventListener('click', (event) => {
    const el = event.target?.closest?.('.alert-error');
    if (!el || el.hidden || event.target.closest('.error-copy-inline-btn')) return;
    const text = el.textContent?.trim();
    if (text) {
      copyText(text).then((ok) => {
        if (ok) showToast('Error details copied.');
      });
    }
  });
}

export function openModal(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) modal.hidden = false;
}

export function closeModal(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) modal.hidden = true;
}
