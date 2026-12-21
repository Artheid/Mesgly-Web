import {
  appState,
  SESSION_KEY,
  WEB_UID_KEY,
  notifyStateChange,
  getEffectiveUid,
  isDefaultPlaceholderName,
  toMillis,
} from './config.js';
import {
  registerWebSession,
  fetchLiveProfile,
  syncTelegramMiniAppSession,
} from './api.js';

const IDB_NAME = 'mesgly_idb';
const IDB_STORE = 'kv';

function openIdb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbSet(key, value) {
  try {
    const db = await openIdb();
    if (!db) return;
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore IDB write errors
  }
}

async function idbGet(key) {
  try {
    const db = await openIdb();
    if (!db) return null;
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

async function idbDelete(key) {
  try {
    const db = await openIdb();
    if (!db) return;
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export function getTelegramWebAppContext() {
  if (typeof window === 'undefined') return null;
  const tg = window.Telegram?.WebApp;
  if (!tg) return null;
  const initData = String(tg.initData || '').trim();
  const unsafeUser = tg.initDataUnsafe?.user || null;
  if (!initData && !unsafeUser) return null;
  return { tg, initData, user: unsafeUser };
}

function normalizeSession(raw = {}) {
  const prev = appState.session || {};
  const merged = { ...prev, ...raw };

  const userId = String(
    merged.user_id || merged.telegram_id || merged.web_uid || ''
  ).trim();
  const telegramId = merged.telegram_id ? String(merged.telegram_id).trim() : '';

  const normalized = {
    ...merged,
    user_id: userId,
    web_uid: String(merged.web_uid || userId || '').trim(),
    telegram_id: telegramId,
    name: String(merged.name || merged.first_name || '').trim(),
    username: String(merged.username || '').replace(/^@/, '').trim(),
    age: merged.age !== undefined && merged.age !== null && merged.age !== ''
      ? Number(merged.age)
      : null,
    coins: Number(merged.coins ?? 0),
    total_received: Number(merged.total_received ?? 0),
    is_vip: Boolean(merged.is_vip),
    vip_tier: merged.vip_tier ? String(merged.vip_tier) : '',
    is_connected: Boolean(merged.is_connected || telegramId),
    is_admin: merged.is_admin === true,
    last_spin: toMillis(merged.last_spin),
    next_spin_at: toMillis(merged.next_spin_at ?? prev.next_spin_at),
    recovery_key: String(merged.recovery_key || prev.recovery_key || '').trim(),
    auth_token: merged.auth_token || merged.token || prev.auth_token || '',
  };

  return normalized;
}

export function saveSession(nextData = {}) {
  const normalized = normalizeSession(nextData);
  appState.session = normalized;
  appState.needsOnboarding =
    !normalized.user_id ||
    (!normalized.is_connected && isDefaultPlaceholderName(normalized.name));

  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(normalized));
    if (normalized.web_uid) {
      localStorage.setItem(WEB_UID_KEY, normalized.web_uid);
    }
  } catch {
    // ignore storage quota errors
  }
  void idbSet(SESSION_KEY, normalized);
  notifyStateChange();
  return normalized;
}

export function clearTelegramConnection() {
  const current = appState.session || {};
  const reset = normalizeSession({
    user_id: current.web_uid && current.web_uid !== current.telegram_id ? current.web_uid : '',
    web_uid: current.web_uid && current.web_uid !== current.telegram_id ? current.web_uid : '',
    telegram_id: '',
    username: '',
    is_connected: false,
    is_admin: false,
    auth_token: '',
    name: current.web_uid && current.web_uid !== current.telegram_id ? current.name : '',
  });

  appState.session = reset.user_id ? reset : null;
  appState.needsOnboarding = !appState.session || isDefaultPlaceholderName(appState.session.name);

  try {
    if (appState.session) {
      localStorage.setItem(SESSION_KEY, JSON.stringify(appState.session));
    } else {
      localStorage.removeItem(SESSION_KEY);
      localStorage.removeItem(WEB_UID_KEY);
      void idbDelete(SESSION_KEY);
    }
  } catch {
    // ignore
  }
  notifyStateChange();
}

export async function loadPersistedSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const norm = normalizeSession(parsed);
        appState.session = norm;
        appState.needsOnboarding =
          !norm.user_id || (!norm.is_connected && isDefaultPlaceholderName(norm.name));
        return norm;
      }
    }
  } catch {
    // fallback to IDB
  }

  const fromIdb = await idbGet(SESSION_KEY);
  if (fromIdb && typeof fromIdb === 'object') {
    const norm = normalizeSession(fromIdb);
    appState.session = norm;
    appState.needsOnboarding =
      !norm.user_id || (!norm.is_connected && isDefaultPlaceholderName(norm.name));
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify(norm));
    } catch {
      // ignore
    }
    return norm;
  }

  return null;
}

export async function resolveTelegramMiniAppSession() {
  const ctx = getTelegramWebAppContext();
  if (!ctx) return null;

  try {
    ctx.tg.ready?.();
    ctx.tg.expand?.();
  } catch {
    // ignore WebApp SDK UI calls
  }

  if (ctx.initData) {
    try {
      const data = await syncTelegramMiniAppSession(ctx.initData);
      const userObj = data?.user || data;
      if (userObj && (userObj.user_id || userObj.telegram_id)) {
        const resolvedName =
          String(
            userObj.name || userObj.first_name || ctx.user?.first_name || ''
          ).trim() || 'Telegram User';
        const saved = saveSession({
          ...userObj,
          name: resolvedName,
          auth_token: data?.auth_token || userObj.auth_token || '',
          is_admin: userObj.is_admin === true || data?.is_admin === true,
          is_connected: true,
          platform: 'telegram',
        });
        return saved;
      }
    } catch {
      // signature exchange failed; fall back to stored web session if any
    }
  }

  return null;
}

export async function ensureWebSessionRegistered() {
  // 1. Try Telegram Mini App auto-login first
  const tmaSession = await resolveTelegramMiniAppSession();
  if (tmaSession) {
    appState.needsOnboarding = false;
    notifyStateChange();
    return tmaSession;
  }

  // 2. Load stored web session & sync live profile name from backend if UID exists
  const stored = await loadPersistedSession();
  if (stored && stored.user_id) {
    const synced = await syncLiveProfileFromBrain();
    const active = synced || stored;
    if (active.user_id && (active.is_connected || !isDefaultPlaceholderName(active.name))) {
      appState.needsOnboarding = false;
      notifyStateChange();
      return active;
    }
  }

  appState.needsOnboarding = true;
  notifyStateChange();
  return appState.session;
}

export async function completeOnboardingRegistration({ name, age }) {
  const cleanName = String(name || '').trim();
  if (!cleanName || isDefaultPlaceholderName(cleanName)) {
    throw new Error('Please enter a valid display name.');
  }

  const data = await registerWebSession({ name: cleanName, age });
  const userObj = data?.user || data;
  const saved = saveSession({
    ...userObj,
    user_id: String(userObj?.user_id || data?.user_id || '').trim(),
    web_uid: String(userObj?.user_id || data?.user_id || '').trim(),
    name: userObj?.name || cleanName,
    age: userObj?.age ?? (age ? Number(age) : null),
    coins: Number(userObj?.coins ?? data?.coins ?? 0),
    recovery_key: String(data?.recovery_key || userObj?.recovery_key || '').trim(),
    auth_token: data?.auth_token || userObj?.auth_token || '',
    is_admin: userObj?.is_admin === true || data?.is_admin === true,
    platform: 'web',
  });
  appState.needsOnboarding = false;
  notifyStateChange();
  return saved;
}

export async function syncLiveProfileFromBrain() {
  const uid = getEffectiveUid();
  if (!uid) return null;

  try {
    const res = await fetchLiveProfile(uid);
    const userObj = res?.user || res;
    if (userObj && (userObj.user_id || userObj.telegram_id || userObj.coins !== undefined)) {
      return saveSession(userObj);
    }
  } catch {
    // preserve local session if profile temporarily unreachable
  }
  return appState.session;
}
