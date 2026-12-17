import {
  appState,
  SESSION_KEY,
  WEB_UID_KEY,
  getEffectiveUid,
  notifyStateChange,
} from './config.js';
import { fetchLiveProfile, registerWebSession } from './api.js';

function readStoredSession() {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && (parsed.user_id || parsed.web_uid) && parsed.auth_token) {
      return parsed;
    }
  } catch {
    // Corrupted session ignored
  }
  return null;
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
    is_admin: Boolean(sessionObj.is_connected && sessionObj.is_admin === true),
  };

  appState.webUid = uid;
  appState.authToken = token;
  appState.session = normalized;

  try {
    if (uid) window.localStorage.setItem(WEB_UID_KEY, uid);
    window.localStorage.setItem(SESSION_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage error
  }
  notifyStateChange();
}

export function clearTelegramConnection() {
  try {
    window.localStorage.removeItem(SESSION_KEY);
    window.localStorage.removeItem(WEB_UID_KEY);
  } catch {
    // Ignore storage error
  }
  appState.webUid = '';
  appState.authToken = '';
  appState.session = null;
  notifyStateChange();
}

export async function ensureWebSessionRegistered() {
  const existing = readStoredSession();
  if (existing) {
    saveSession(existing);
    return existing;
  }

  appState.isRegistering = true;
  appState.registrationError = '';
  notifyStateChange();

  try {
    const res = await registerWebSession();
    const u = res.user || {};
    const uid = String(res.user_id || u.user_id || '');
    const token = String(res.auth_token || '');
    if (!uid || !token) {
      throw new Error('Registration did not return a valid user_id and auth_token.');
    }

    const sessionPayload = {
      user_id: uid,
      web_uid: uid,
      auth_token: token,
      name: u.name || 'Mesgly User',
      username: u.username || '',
      coins: typeof res.coins === 'number' ? res.coins : typeof u.coins === 'number' ? u.coins : 10,
      message_count: Number(u.total_received ?? u.messages_received ?? 0),
      is_vip: Boolean(u.is_vip),
      vip_tier: u.vip_tier || '',
      last_spin_at: Number(u.last_spin ?? 0),
      is_connected: Boolean(u.is_connected),
      telegram_uid: u.telegram_id ? String(u.telegram_id) : null,
      is_admin: Boolean(res.is_admin === true || u.is_admin === true),
    };

    appState.isRegistering = false;
    appState.profileData = u;
    saveSession(sessionPayload);
    return sessionPayload;
  } catch (err) {
    appState.isRegistering = false;
    appState.registrationError = err.message || 'Unable to register web session.';
    notifyStateChange();
    return null;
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
      const merged = {
        ...appState.session,
        name: p.name || p.first_name || appState.session.name,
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
        is_admin: Boolean(appState.session.is_connected && (p.is_admin === true || appState.session.is_admin === true)),
        last_spin_at: Number(p.last_spin ?? p.last_spin_at ?? appState.session.last_spin_at ?? 0),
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
