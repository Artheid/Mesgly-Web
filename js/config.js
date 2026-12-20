// Silent Internal Backend API Constant — NEVER display or expose in UI/DOM
export const API_BASE = 'https://mesgly-api.artheid.workers.dev';

export const PROD_ORIGIN = 'https://mesgly.artheid.workers.dev';
export const SESSION_KEY = 'mesgly_web_session';
export const WEB_UID_KEY = 'mesgly_web_uid';

export const ADMIN_TELEGRAM_UIDS = ['31135214'];
export const ADMIN_USERNAMES = ['artheidstudioo'];

export const DAILY_SPIN_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export const BOT_URL = 'https://t.me/MesglyBot';
export const MINI_APP_URL = 'https://t.me/MesglyBot/app';
export const DEFAULT_ADSGRAM_BLOCK_ID = '66582';
export const SUPPORT_URL = 'https://support.artheid.workers.dev/pages/app-home?app=mesgly';
export const PRIVACY_URL = 'https://support.artheid.workers.dev/pages/docs?id=doc_mesgly_privacy';
export const TERMS_URL = 'https://support.artheid.workers.dev/pages/docs?id=doc_mesgly_terms';
export const STUDIO_EMAIL = 'artheidstudio@gmail.com';

export const BOT_COMMANDS = [
  { command: '/start', description: 'Start bot & get link' },
  { command: '/link', description: 'Get your secret link' },
  { command: '/profile', description: 'Update your display name & age' },
  { command: '/wallet', description: 'Check coins & recharge' },
  { command: '/spin', description: 'Daily 0-500 Lucky Spin' },
  { command: '/help', description: 'Rules & Official Support' },
];

export const CONFESSION_STARTER_PROMPTS = [
  'তোর ক্রাশ কে রে? সত্যি করে বল 🤫',
  'একটা গোপন কথা বল যা আমাকে কখনো বলিসনি 🤐',
  'আমার কোন জিনিসটা তোর সবচেয়ে ভালো লাগে? ✨',
  'আমাকে নিয়ে তোর প্রথম ইম্প্রেশন কী ছিল? 👀',
  'যদি আমাকে একটা গোপন উপদেশ দিতে পারতি, কী দিতি? 💭',
];

export const appState = {
  webUid: '',
  authToken: '',
  session: null,
  needsOnboarding: false,
  isRegistering: false,
  registrationError: '',
  activeModule: 'home',
  profileData: null,
  profileLoading: false,
  messages: [],
  messagesLoading: false,
  msgFilter: 'all',
  replyMessageId: null,
  storeTab: 'coins',
  storePackages: [],
  paymentNumbers: null,
  storeOrders: [],
  storeLoading: false,
  selectedPackage: null,
  lbTab: 'messages',
  leaderboardData: { messages: [], rich: [] },
  leaderboardLoading: false,
  spinLoading: false,
  spinAngle: 0,
  adsgram: {
    is_active: true,
    tma_reward_block_id: '66582',
    reward_coins: 15,
    cooldown_minutes: 20,
    can_watch: true,
    remaining_ms: 0,
    cooldown_remaining_minutes: 0,
    next_ad_at: 0,
    loading: false,
    watching: false,
  },
  adminSelectedUid: '',
  adminCoinTarget: null,
  adminCoinMode: 'add',
  adminLoading: false,
  adminState: {
    maintenance: false,
    ads: true,
    adsConfig: null,
    users: [],
    orders: [],
  },
};

const listeners = new Set();

export function onStateChange(callback) {
  listeners.add(callback);
}

export function notifyStateChange() {
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore subscriber error
    }
  });
}

let routerFn = null;
export function registerRouter(fn) {
  routerFn = fn;
}

export function navigateTo(moduleId, subOption) {
  if (routerFn) routerFn(moduleId, subOption);
}

export function isAdminSession(session) {
  if (!session || !session.is_connected) return false;
  if (session.is_admin === true) return true;
  const tgUid = String(session.telegram_uid || session.telegram_id || '').trim();
  if (tgUid && ADMIN_TELEGRAM_UIDS.includes(tgUid)) return true;
  const uname = String(session.username || '')
    .replace(/^@+/, '')
    .trim()
    .toLowerCase();
  return Boolean(uname && ADMIN_USERNAMES.includes(uname));
}

export function isDefaultPlaceholderName(name) {
  const cleaned = String(name || '')
    .trim()
    .toLowerCase();
  return (
    !cleaned ||
    cleaned === 'mesgly user' ||
    cleaned === 'mesgly web' ||
    cleaned === 'megly websi' ||
    cleaned === 'web user'
  );
}

export function getEffectiveUid() {
  const s = appState.session;
  if (s?.user_id) return String(s.user_id);
  if (s?.is_connected && s?.telegram_uid) return String(s.telegram_uid);
  if (s?.web_uid) return String(s.web_uid);
  return appState.webUid || '';
}

export function getSecretLink() {
  const id = appState.session?.user_id || appState.session?.web_uid || appState.webUid || '';
  return id ? `${PROD_ORIGIN}/?u=${encodeURIComponent(id)}` : '';
}

export function getInitial(name) {
  const cleaned = String(name || 'M').trim();
  return cleaned ? Array.from(cleaned)[0].toUpperCase() : 'M';
}

export function toMillis(ts) {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  const parsed = Date.parse(String(ts));
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function formatChatTimestamp(ts = Date.now()) {
  try {
    return new Date(toMillis(ts) || Date.now()).toLocaleTimeString([], {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return '';
  }
}

export function formatDateTime(ts) {
  const ms = toMillis(ts);
  if (!ms) return '';
  try {
    return new Date(ms).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return '';
  }
}

export function showToast(message, isError = false) {
  const container = document.getElementById('toast-container');
  if (!container || !message) return;
  const item = document.createElement('div');
  item.className = `toast-item${isError ? ' is-error' : ''}`;

  if (isError) {
    const textSpan = document.createElement('span');
    textSpan.className = 'error-copy-text allow-copy';
    textSpan.textContent = message;

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'error-copy-btn';
    copyBtn.textContent = 'Copy';
    copyBtn.addEventListener('click', () => copyText(String(message), 'Error copied!'));

    item.append(textSpan, copyBtn);
  } else {
    item.textContent = message;
  }

  container.appendChild(item);
  window.setTimeout(() => item.remove(), isError ? 7000 : 3600);
}

export function createErrorCopyButton(getErrorText) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'error-copy-inline-btn';
  btn.textContent = 'Copy Error';
  btn.addEventListener('click', () => {
    const txt = typeof getErrorText === 'function' ? getErrorText() : String(getErrorText || '');
    if (txt) copyText(txt, 'Error copied!');
  });
  return btn;
}

function syncAlertErrorCopyButton(el) {
  if (!el) return;
  const text = (el.textContent || '').trim();
  const isVisible = !el.hidden && Boolean(text);
  const next = el.nextElementSibling;
  const hasBtn = Boolean(next && next.classList.contains('error-copy-inline-btn'));

  if (isVisible) {
    if (!hasBtn) {
      const btn = createErrorCopyButton(() => (el.textContent || '').trim());
      el.insertAdjacentElement('afterend', btn);
    } else {
      next.hidden = false;
    }
  } else if (hasBtn) {
    next.hidden = true;
  }
}

export function initErrorCopySystem() {
  const syncAll = () => {
    document.querySelectorAll('.alert-error').forEach(syncAlertErrorCopyButton);
    const confErrText = document.getElementById('conf-error-text');
    const confErrWrap = document.getElementById('conf-error');
    if (confErrText && confErrWrap) {
      const next = confErrText.nextElementSibling;
      const hasBtn = Boolean(next && next.classList.contains('error-copy-inline-btn'));
      const txt = (confErrText.textContent || '').trim();
      if (!confErrWrap.hidden && txt) {
        if (!hasBtn) {
          confErrText.insertAdjacentElement(
            'afterend',
            createErrorCopyButton(() => (confErrText.textContent || '').trim())
          );
        } else {
          next.hidden = false;
        }
      } else if (hasBtn) {
        next.hidden = true;
      }
    }
  };

  syncAll();
  const observer = new MutationObserver(syncAll);
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['hidden'],
  });
}

export async function copyText(text, successMsg = 'Copied to clipboard!') {
  if (!text) return;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const temp = document.createElement('textarea');
      temp.value = text;
      temp.style.position = 'fixed';
      temp.style.opacity = '0';
      document.body.appendChild(temp);
      temp.select();
      document.execCommand('copy');
      temp.remove();
    }
    showToast(successMsg);
  } catch {
    showToast('Unable to copy automatically.', true);
  }
}

export function openModal(id) {
  const el = document.getElementById(id);
  if (el) el.hidden = false;
}

export function closeModal(id) {
  const el = document.getElementById(id);
  if (el) el.hidden = true;
}
