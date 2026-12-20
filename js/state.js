import {
  appState,
  SESSION_KEY,
  WEB_UID_KEY,
  isAdminSession,
  getEffectiveUid,
  notifyStateChange,
} from './config.js';
import {
  fetchLiveProfile,
  registerWebSession,
  syncTelegramMiniAppSession,
  updateWebProfile,
} from './api.js';

const IDB_NAME = 'mesgly_session_db';
const IDB_STORE = 'sessions';
const IDB_KEY = 'active_session';

function openSessionDb() {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = window.indexedDB.open(IDB_NAME, 1);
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

async function readIdbSession() {
  try {
    const db = await openSessionDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => {
        const val = req.result;
        resolve(val && (val.user_id || val.web_uid) ? val : null);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function writeIdbSession(sessionObj) {
  try {
    const db = await openSessionDb();
    await new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      if (sessionObj) {
        tx.objectStore(IDB_STORE).put(sessionObj, IDB_KEY);
      } else {
        tx.objectStore(IDB_STORE).delete(IDB_KEY);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore IDB errors
  }
}

function readStoredSession() {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && (parsed.user_id || parsed.web_uid) && (parsed.auth_token || parsed.is_connected)) {
      return parsed;
    }
  } catch {
    // Corrupted session ignored
  }
  return null;
}

export function getTelegramWebAppContext() {
  const tg = window.Telegram?.WebApp;
  const tgUser = tg?.initDataUnsafe?.user || null;
  if (!tg || (!tg.initData && !tgUser?.id)) return null;
  return {
    tg,
    initData: tg.initData || '',
    user: tgUser,
  };
}

export function saveSession(sessionObj) {
  if (!sessionObj) return;
  const uid = String(sessionObj.user_id || sessionObj.web_uid || appState.webUid || '');
  const token = String(sessionObj.auth_token || appState.authToken || '');

  const normalized = {
    ...sessionObj,
    user_id: uid,
    web_uid: uid,
    auth_token: token,
    is_connected: Boolean(sessionObj.is_connected && (sessionObj.telegram_uid || sessionObj.telegram_id)),
    telegram_uid: sessionObj.telegram_uid
      ? String(sessionObj.telegram_uid)
      : sessionObj.telegram_id
        ? String(sessionObj.telegram_id)
        : null,
    is_admin: false,
  };
  normalized.is_admin = isAdminSession(normalized);

  appState.webUid = uid;
  appState.authToken = token;
  appState.session = normalized;

  try {
    if (uid) window.localStorage.setItem(WEB_UID_KEY, uid);
    window.localStorage.setItem(SESSION_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage error
  }
  writeIdbSession(normalized);
  notifyStateChange();
}

export function clearTelegramConnection() {
  try {
    window.localStorage.removeItem(SESSION_KEY);
    window.localStorage.removeItem(WEB_UID_KEY);
  } catch {
    // Ignore storage error
  }
  writeIdbSession(null);
  appState.webUid = '';
  appState.authToken = '';
  appState.session = null;
  notifyStateChange();
}

async function resolveTelegramMiniAppSession(miniCtx) {
  const { tg, initData, user: tgUser } = miniCtx;
  try {
    tg.ready?.();
    tg.expand?.();
  } catch {
    // Ignore WebApp ready errors
  }

  const tgId = tgUser?.id ? String(tgUser.id) : '';
  const fullName = tgUser
    ? [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ').trim()
    : '';

  try {
    const res = await syncTelegramMiniAppSession(initData, tgUser);
    const u = res.user || res.profile || res;
    const resolvedUid = String(res.user_id || u.user_id || tgId || '');
    const resolvedTgId = String(u.telegram_id || res.telegram_id || tgId || resolvedUid);
    const sessionPayload = {
      user_id: resolvedUid,
      web_uid: resolvedUid,
      auth_token: res.auth_token || '',
      name:
        u.name ||
        fullName ||
        tgUser?.username ||
        (resolvedTgId ? `User ${resolvedTgId.slice(-4)}` : 'Mesgly User'),
      age: typeof u.age === 'number' ? u.age : null,
      username: u.username || tgUser?.username || '',
      coins: typeof res.coins === 'number' ? res.coins : typeof u.coins === 'number' ? u.coins : 0,
      message_count: Number(u.total_received ?? u.message_count ?? 0),
      is_vip: Boolean(u.is_vip),
      vip_tier: u.vip_tier || '',
      last_spin_at: Number(u.last_spin ?? u.last_spin_at ?? 0),
      is_connected: true,
      telegram_uid: resolvedTgId,
      is_admin: Boolean(res.is_admin === true || u.is_admin === true),
      profile_completed: true,
    };
    saveSession(sessionPayload);
    return sessionPayload;
  } catch {
    if (!tgId) return null;
    const existing = readStoredSession() || (await readIdbSession());
    const fallbackSession = {
      ...(existing && String(existing.telegram_uid) === tgId ? existing : {}),
      user_id: existing && String(existing.telegram_uid) === tgId ? existing.user_id : tgId,
      web_uid: existing && String(existing.telegram_uid) === tgId ? existing.web_uid : tgId,
      auth_token:
        existing && String(existing.telegram_uid) === tgId ? existing.auth_token || '' : '',
      name:
        (existing && String(existing.telegram_uid) === tgId ? existing.name : '') ||
        fullName ||
        tgUser?.username ||
        `User ${tgId.slice(-4)}`,
      username: tgUser?.username || '',
      coins:
        existing && String(existing.telegram_uid) === tgId && typeof existing.coins === 'number'
          ? existing.coins
          : 0,
      message_count:
        existing && String(existing.telegram_uid) === tgId
          ? Number(existing.message_count || 0)
          : 0,
      is_vip: Boolean(existing?.is_vip),
      vip_tier: existing?.vip_tier || '',
      is_connected: true,
      telegram_uid: tgId,
      profile_completed: true,
    };
    saveSession(fallbackSession);
    return fallbackSession;
  }
}

export async function ensureWebSessionRegistered() {
  // Priority 1: Telegram Mini App always binds to Telegram user directly
  const miniCtx = getTelegramWebAppContext();
  if (miniCtx) {
    appState.needsOnboarding = false;
    return resolveTelegramMiniAppSession(miniCtx);
  }

  // Priority 2: Recover existing persistent session from localStorage or IndexedDB
  const existing = readStoredSession() || (await readIdbSession());
  if (existing) {
    appState.needsOnboarding = false;
    saveSession(existing);
    return existing;
  }

  // Priority 3: Do NOT register phantom accounts on bare page loads; wait for Name onboarding
  appState.isRegistering = false;
  appState.needsOnboarding = true;
  notifyStateChange();
  return null;
}

export async function completeOnboardingRegistration({ name, age } = {}) {
  const cleanName = String(name || '').trim();
  const numericAge = age !== undefined && age !== null && age !== '' ? Number(age) : null;

  appState.isRegistering = true;
  appState.registrationError = '';
  notifyStateChange();

  try {
    const res = await registerWebSession({ name: cleanName, age: numericAge });
    const u = res.user || {};
    const uid = String(res.user_id || u.user_id || '');
    const token = String(res.auth_token || '');
    if (!uid || !token) {
      throw new Error('Registration did not return a valid user_id and auth_token.');
    }

    let finalName = cleanName;
    let finalAge = numericAge;

    // Ensure backend profile reflects submitted Name & Age even if /register uses defaults
    appState.authToken = token;
    try {
      const profRes = await updateWebProfile(uid, {
        name: cleanName,
        age: numericAge || undefined,
      });
      const updatedUser = profRes?.user || profRes || {};
      if (updatedUser.name) finalName = String(updatedUser.name);
      if (typeof updatedUser.age === 'number') finalAge = updatedUser.age;
    } catch {
      // Keep user-supplied name & age locally if profile endpoint temporarily fails
    }

    const sessionPayload = {
      user_id: uid,
      web_uid: uid,
      auth_token: token,
      name: finalName || u.name || 'Mesgly User',
      age: finalAge ?? (typeof u.age === 'number' ? u.age : null),
      username: u.username || '',
      coins: typeof res.coins === 'number' ? res.coins : typeof u.coins === 'number' ? u.coins : 10,
      message_count: Number(u.total_received ?? u.messages_received ?? 0),
      is_vip: Boolean(u.is_vip),
      vip_tier: u.vip_tier || '',
      last_spin_at: Number(u.last_spin ?? 0),
      is_connected: Boolean(u.is_connected),
      telegram_uid: u.telegram_id ? String(u.telegram_id) : null,
      is_admin: Boolean(res.is_admin === true || u.is_admin === true),
      profile_completed: true,
    };

    appState.isRegistering = false;
    appState.needsOnboarding = false;
    appState.profileData = u;
    saveSession(sessionPayload);
    return sessionPayload;
  } catch (err) {
    appState.isRegistering = false;
    appState.registrationError = err.message || 'Unable to register web session.';
    notifyStateChange();
    throw err;
  }
}

export async function syncLiveProfileFromBrain() {
  const uid = getEffectiveUid();
  if (!uid || !appState.session) return null;

  appState.profileLoading = true;
  notifyStateChange();

  try {
    const res = await fetchLiveProfile(uid);
    const p = res?.user || res?.profile || res;
    if (p && typeof p === 'object') {
      appState.profileData = p;
      const incomingName = String(p.name || p.first_name || '').trim();
      const shouldKeepCustomName =
        appState.session.profile_completed &&
        appState.session.name &&
        (!incomingName || incomingName === 'Mesgly User' || incomingName === 'Mesgly Web');

      const merged = {
        ...appState.session,
        name: shouldKeepCustomName ? appState.session.name : incomingName || appState.session.name,
        age: typeof p.age === 'number' ? p.age : appState.session.age ?? null,
        username: p.username ?? appState.session.username,
        vip_tier: p.vip_tier ?? appState.session.vip_tier,
        coins: typeof p.coins === 'number' ? p.coins : appState.session.coins,
        message_count:
          typeof p.total_received === 'number'
            ? p.total_received
            : typeof p.message_count === 'number'
              ? p.message_count
              : appState.session.message_count,
        is_vip: typeof p.is_vip === 'boolean' ? p.is_vip : appState.session.is_vip,
        last_spin_at: Number(p.last_spin ?? p.last_spin_at ?? appState.session.last_spin_at ?? 0),
      };
      merged.is_admin = isAdminSession({
        ...merged,
        is_admin: p.is_admin === true || appState.session.is_admin === true,
      });
      appState.profileLoading = false;
      saveSession(merged);
      return merged;
    }

    appState.profileLoading = false;
    notifyStateChange();
    return appState.session;
  } catch (err) {
    appState.profileLoading = false;
    if (err?.isNotFound && appState.session && !appState.session.is_connected) {
      clearTelegramConnection();
      return ensureWebSessionRegistered();
    }
    notifyStateChange();
    return appState.session;
  }
}
