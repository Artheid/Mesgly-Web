// Internal Backend API Constant (Never expose in visual UI/DOM)
const API_BASE = 'https://mesgly-api.artheid.workers.dev';

export const PROD_ORIGIN = 'https://mesgly.artheid.workers.dev';
export const SESSION_KEY = 'mesgly_web_session';
export const REPLY_COST = 20;
export const CLUE_UNLOCK_COST = 15;
export const DAILY_SPIN_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export const FALLBACK_PROMPTS = [
  'তোর ক্রাশ কে রে? 🤫',
  'একটা সত্যি কথা বল যা কাউকে বলিসনি 🤐',
  'আমার কোন জিনিসটা তোর সবচেয়ে ভালো লাগে? ✨',
  'আমাকে নিয়ে তোর প্রথম ইম্প্রেশন কী ছিল? 👀',
  'যদি আমাকে একটা গোপন উপদেশ দিতে পারতি, কী দিতি? 💭',
];

export const COIN_PACKS = [
  { id: 'coin_pocket', type: 'coin', name: 'Pocket Trial', priceBdt: 25, coins: 150, desc: 'Starter confession boost' },
  { id: 'coin_student', type: 'coin', name: 'Student Favorite', priceBdt: 50, coins: 400, desc: 'Ideal for clues & replies' },
  { id: 'coin_pro', type: 'coin', name: 'Pro Package', priceBdt: 100, coins: 1000, desc: 'Unlock inbox hints & gift friends' },
  { id: 'coin_whale', type: 'coin', name: 'Mega Whale Pack', priceBdt: 200, coins: 2500, desc: 'High-volume wallet reserve' },
  { id: 'coin_ultimate', type: 'coin', name: 'Ultimate Balance Pack', priceBdt: 500, coins: 7000, desc: 'Maximum coin bundle' },
];

export const VIP_PASSES = [
  { id: 'vip_3d', type: 'vip', name: '3-Day Weekend Mini Pass', priceBdt: 25, days: 3, desc: 'Weekend VIP clue access' },
  { id: 'vip_7d', type: 'vip', name: '7-Day Weekly VIP Pass', priceBdt: 50, days: 7, desc: '7 days of VIP perks' },
  { id: 'vip_14d', type: 'vip', name: '14-Day Bi-Weekly Pass', priceBdt: 80, days: 14, desc: 'Bi-weekly priority clues' },
  { id: 'vip_30d', type: 'vip', name: '30-Day Monthly Supreme Pass', priceBdt: 140, days: 30, desc: 'All hints unlocked + VIP Gold Badge' },
  { id: 'vip_90d', type: 'vip', name: '90-Day Semester Pass', priceBdt: 350, days: 90, desc: 'Full semester supreme VIP access' },
];

export const appState = {
  session: null,
  activeModule: 'home',
  brainOnline: false,
  brainMeta: null,
  msgFilter: 'all',
  shopTab: 'coins',
  selectedPackage: COIN_PACKS[0],
  lbTab: 'messages',
  leaderboardData: { messages: [], rich: [] },
  spinAngle: 0,
  isSpinning: false,
  otpContext: null,
  replyMessageId: null,
  adminCoinTarget: null,
  adminCoinMode: 'add',
  adminState: {
    maintenance: false,
    ads: true,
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
      // Ignore individual subscriber errors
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

let otpModalFn = null;
export function registerOtpModal(fn) {
  otpModalFn = fn;
}

export function triggerOtpModal(config) {
  if (otpModalFn) otpModalFn(config);
}

export function generateSessionId() {
  if (window.crypto && typeof window.crypto.randomUUID === 'function') {
    return `ms_${window.crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  return `ms_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function createDefaultSession() {
  return {
    sessionId: generateSessionId(),
    welcome_claimed: false,
    is_connected: false,
    telegram_uid: null,
    name: 'Guest User',
    username: '',
    coins: 0,
    is_vip: false,
    vip_tier: null,
    is_admin: false,
    last_spin_at: 0,
    messages: [],
    orders: [],
  };
}

export function loadSession() {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return { session: createDefaultSession(), isFirstVisit: true };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return { session: createDefaultSession(), isFirstVisit: true };
    }
    const merged = {
      ...createDefaultSession(),
      ...parsed,
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      orders: Array.isArray(parsed.orders) ? parsed.orders : [],
    };
    return { session: merged, isFirstVisit: !merged.welcome_claimed };
  } catch {
    return { session: createDefaultSession(), isFirstVisit: true };
  }
}

export function saveSession() {
  if (!appState.session) return;
  try {
    window.localStorage.setItem(SESSION_KEY, JSON.stringify(appState.session));
  } catch {
    // Storage quota unavailable
  }
}

export function getEffectiveUid() {
  const s = appState.session;
  if (!s) return 'guest';
  return s.is_connected && s.telegram_uid ? String(s.telegram_uid) : s.sessionId;
}

export function getSecretLink() {
  return `${PROD_ORIGIN}/?u=${encodeURIComponent(getEffectiveUid())}`;
}

export function getInitial(name) {
  const cleaned = String(name || 'M').trim();
  return cleaned ? Array.from(cleaned)[0].toUpperCase() : 'M';
}

export function formatDateTime(ts) {
  if (!ts) return 'Just now';
  try {
    return new Date(ts).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Recently';
  }
}

export function showToast(message) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const item = document.createElement('div');
  item.className = 'toast-item';
  item.textContent = message;
  container.appendChild(item);
  window.setTimeout(() => item.remove(), 3200);
}

export async function copyText(text, successMsg = 'Copied to clipboard!') {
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
    showToast('Unable to copy automatically. Select and copy manually.');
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

/* ============================================================
   BRAIN API CLIENT (CORS-SAFE) & TELEGRAM WEBHOOK BRIDGE
   ============================================================ */
async function executeBrainFetch(url, options, headers) {
  const response = await fetch(url, {
    ...options,
    mode: 'cors',
    headers,
  });

  const contentType = response.headers.get('content-type') || '';
  let data = null;
  if (contentType.includes('application/json')) {
    try {
      data = await response.json();
    } catch {
      data = null;
    }
  } else {
    try {
      const text = await response.text();
      data = text ? { raw: text } : null;
    } catch {
      data = null;
    }
  }

  return { response, data, contentType };
}

function canUsePreviewProxy() {
  const host = window.location.hostname || '';
  return host === 'localhost' || host === '127.0.0.1' || host.endsWith('.run.app');
}

export async function apiRequest(path, options = {}) {
  const headers = {
    ...(options.headers || {}),
  };
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  let result;
  try {
    result = await executeBrainFetch(`${API_BASE}${path}`, options, headers);
  } catch (networkErr) {
    if (canUsePreviewProxy()) {
      try {
        const proxyResult = await executeBrainFetch(`/_brain${path}`, options, headers);
        if (!proxyResult.contentType.includes('text/html')) {
          result = proxyResult;
        }
      } catch {
        // Handled below
      }
    }
    if (!result) {
      const err = new Error(
        'ব্রেন সার্ভারের সাথে সংযোগ পাওয়া যাচ্ছে না। আপনার ইন্টারনেট বা নেটওয়ার্ক চেক করে আবার চেষ্টা করুন।'
      );
      err.isNetworkError = true;
      err.cause = networkErr;
      throw err;
    }
  }

  const { response, data } = result;
  if (!response.ok || (data && (data.ok === false || data.success === false))) {
    const err = new Error(
      (data && (data.error || data.message)) || `Request failed (${response.status})`
    );
    err.status = response.status;
    err.data = data;
    throw err;
  }

  return data || {};
}

export async function checkBrainWebhook() {
  try {
    const res = await apiRequest('/webhook', { method: 'GET' });
    appState.brainOnline = res.status === 'ready';
    appState.brainMeta = res;
  } catch {
    appState.brainOnline = false;
  }
  notifyStateChange();
  return appState.brainMeta;
}

export async function sendWebhookEvent(text, meta = {}) {
  const s = appState.session;
  const uid = s?.telegram_uid || s?.sessionId || 'web_guest';
  const numericId = /^\d+$/.test(String(uid)) ? Number(uid) : 0;

  const updatePayload = {
    update_id: Date.now(),
    source: 'mesgly-web',
    ...meta,
    ...(numericId
      ? {
          message: {
            message_id: Math.floor(Date.now() / 1000),
            date: Math.floor(Date.now() / 1000),
            chat: { id: numericId, type: 'private' },
            from: {
              id: numericId,
              is_bot: false,
              first_name: s?.name || 'Mesgly User',
              username: s?.username || undefined,
            },
            text: String(text || ''),
          },
        }
      : {}),
  };

  return apiRequest('/webhook', {
    method: 'POST',
    body: JSON.stringify(updatePayload),
  });
}
