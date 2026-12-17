import {
  appState,
  SESSION_KEY,
  WEB_UID_KEY,
  getEffectiveUid,
  notifyStateChange,
} from './config.js';
import { fetchLiveProfile, registerWebSession } from './api.js';

function generateEightDigitId() {
  return String(10000000 + Math.floor(Math.random() * 90000000));
}

function isValidEightDigitId(val) {
  return /^\d{8}$/.test(String(val || '').trim());
}

export function ensureWebUid() {
  let uid = '';
  try {
    uid = window.localStorage.getItem(WEB_UID_KEY) || '';
  } catch {
    uid = '';
  }

  if (!isValidEightDigitId(uid)) {
    uid = generateEightDigitId();
    try {
      window.localStorage.setItem(WEB_UID_KEY, uid);
    } catch {
      // Ignore storage error
    }
  }

  appState.webUid = uid;
  return uid;
}

export function loadStoredSession() {
  const uid = ensureWebUid();
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const cleanSession = {
          web_uid: isValidEightDigitId(parsed.web_uid) ? String(parsed.web_uid) : uid,
          telegram_uid: parsed.telegram_uid ? String(parsed.telegram_uid) : null,
          is_connected: Boolean(parsed.is_connected && parsed.telegram_uid),
          is_admin: Boolean(parsed.is_connected && parsed.is_admin === true),
          name: parsed.name || 'Mesgly User',
          username: parsed.username || '',
          coins: typeof parsed.coins === 'number' ? parsed.coins : null,
          message_count: typeof parsed.message_count === 'number' ? parsed.message_count : 0,
          is_vip: Boolean(parsed.is_vip),
          last_spin_at: Number(parsed.last_spin_at || 0),
        };
        appState.webUid = cleanSession.web_uid;
        appState.session = cleanSession;
        try {
          window.localStorage.setItem(WEB_UID_KEY, cleanSession.web_uid);
        } catch {
          // Ignore storage error
        }
        notifyStateChange();
        return cleanSession;
      }
    }
  } catch {
    // Corrupted cache ignored
  }

  const initialSession = {
    web_uid: uid,
    telegram_uid: null,
    is_connected: false,
    is_admin: false,
    name: 'Mesgly User',
    username: '',
    coins: null,
    message_count: 0,
    is_vip: false,
    last_spin_at: 0,
  };
  saveSession(initialSession);
  return initialSession;
}

export function saveSession(sessionObj) {
  if (!sessionObj) return;
  const uid = isValidEightDigitId(sessionObj.web_uid)
    ? String(sessionObj.web_uid)
    : ensureWebUid();

  const normalized = {
    ...sessionObj,
    web_uid: uid,
    is_connected: Boolean(sessionObj.is_connected && sessionObj.telegram_uid),
    is_admin: Boolean(sessionObj.is_connected && sessionObj.is_admin === true),
  };

  appState.webUid = uid;
  appState.session = normalized;

  try {
    window.localStorage.setItem(WEB_UID_KEY, uid);
    window.localStorage.setItem(SESSION_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage error
  }
  notifyStateChange();
}

export function clearTelegramConnection() {
  const uid = ensureWebUid();
  saveSession({
    web_uid: uid,
    telegram_uid: null,
    is_connected: false,
    is_admin: false,
    name: 'Mesgly User',
    username: '',
    coins: null,
    message_count: 0,
    is_vip: false,
    last_spin_at: 0,
  });
}

export async function syncLiveProfileFromBrain() {
  const uid = getEffectiveUid();
  if (!uid) return null;

  appState.profileLoading = true;
  notifyStateChange();

  try {
    let res = null;
    try {
      res = await fetchLiveProfile(uid);
    } catch (profileErr) {
      if (profileErr.isNotFound && !appState.session?.is_connected) {
        try {
          res = await registerWebSession(uid);
        } catch {
          res = null;
        }
      }
    }

    const p = res?.user || res?.profile || res;
    if (p && typeof p === 'object') {
      appState.profileData = p;
      const merged = {
        ...(appState.session || {}),
        web_uid: appState.webUid,
        name: p.name || p.first_name || appState.session?.name || 'Mesgly User',
        username: p.username ?? appState.session?.username ?? '',
        telegram_uid: p.telegram_uid ? String(p.telegram_uid) : appState.session?.telegram_uid || null,
        is_connected: Boolean(appState.session?.is_connected && (p.telegram_uid || appState.session?.telegram_uid)),
        is_admin: Boolean(appState.session?.is_connected && (p.is_admin === true || appState.session?.is_admin === true)),
        coins: typeof p.coins === 'number' ? p.coins : appState.session?.coins ?? null,
        message_count:
          typeof p.message_count === 'number'
            ? p.message_count
            : appState.session?.message_count ?? 0,
        is_vip: typeof p.is_vip === 'boolean' ? p.is_vip : Boolean(appState.session?.is_vip),
        last_spin_at: Number(p.last_spin_at ?? appState.session?.last_spin_at ?? 0),
      };
      appState.profileLoading = false;
      saveSession(merged);
      return merged;
    }

    appState.profileLoading = false;
    notifyStateChange();
    return appState.session;
  } catch {
    appState.profileLoading = false;
    notifyStateChange();
    return appState.session;
  }
}
