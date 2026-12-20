import {
  API_BASE,
  ADMIN_TELEGRAM_UIDS,
  ADMIN_USERNAMES,
  CONFESSION_STARTER_PROMPTS,
  SESSION_KEY,
  appState,
} from './config.js';
import { fetchStoreCatalogFromFirestore } from './firebase.js';

async function executeFetch(url, options, headers) {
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

  if (appState.authToken && !headers.Authorization) {
    headers.Authorization = `Bearer ${appState.authToken}`;
  }

  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  let result;
  try {
    result = await executeFetch(`${API_BASE}${path}`, options, headers);
  } catch (networkErr) {
    if (canUsePreviewProxy()) {
      try {
        const proxyResult = await executeFetch(`/_brain${path}`, options, headers);
        if (!proxyResult.contentType.includes('text/html')) {
          result = proxyResult;
        }
      } catch {
        // Handled below
      }
    }

    if (!result) {
      const err = new Error('Unable to reach server.');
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
    err.isNotFound = response.status === 404;
    err.data = data;
    throw err;
  }

  return data || {};
}

export function registerWebSession({ name, age } = {}) {
  const payload = {};
  if (name) payload.name = String(name).trim();
  if (age !== undefined && age !== null && age !== '') payload.age = Number(age);
  return apiRequest('/api/web/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchLiveProfile(uid) {
  try {
    return await apiRequest(`/api/web/profile?u=${encodeURIComponent(uid)}`, { method: 'GET' });
  } catch (err) {
    if (err.isNotFound && err.data?.error !== 'API endpoint not found') {
      throw err;
    }
    return apiRequest(`/api/profile?uid=${encodeURIComponent(uid)}`, { method: 'GET' });
  }
}

function normalizeRecipientTarget(rawTarget) {
  let cleaned = String(rawTarget || '').trim();
  if (/^https?:\/\//i.test(cleaned)) {
    try {
      const parsed = new URL(cleaned);
      const param =
        parsed.searchParams.get('u') ||
        parsed.searchParams.get('uid') ||
        parsed.searchParams.get('start') ||
        parsed.searchParams.get('startapp') ||
        '';
      if (param) cleaned = param;
    } catch {
      // Keep original string
    }
  }
  return cleaned.replace(/^ref_/i, '').replace(/^@+/, '').trim();
}

function buildFormFromProfile(profile, fallbackId) {
  const u = profile?.user || profile?.profile || profile || {};
  const resolvedId = String(u.user_id || u.uid || u.telegram_id || fallbackId || '').trim();
  if (!resolvedId) return null;
  return {
    success: true,
    target_id: resolvedId,
    name: u.name || u.first_name || u.username || `User ${resolvedId.slice(-4)}`,
    vip_tier: u.vip_tier || '',
    prompts: CONFESSION_STARTER_PROMPTS,
    user: u,
  };
}

async function resolveUsernameOrNameToUid(cleanTarget) {
  const needle = cleanTarget.replace(/^@+/, '').trim().toLowerCase();
  if (!needle) return '';

  const adminIdx = ADMIN_USERNAMES.findIndex((u) => u.toLowerCase() === needle);
  if (adminIdx !== -1 && ADMIN_TELEGRAM_UIDS[0]) {
    return ADMIN_TELEGRAM_UIDS[0];
  }

  const session = appState.session || (() => {
    try {
      const raw = window.localStorage.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  })();

  if (session) {
    const sUser = String(session.username || '').replace(/^@+/, '').trim().toLowerCase();
    const sName = String(session.name || '').trim().toLowerCase();
    if ((sUser && sUser === needle) || (sName && sName === needle)) {
      const sid = String(session.user_id || session.telegram_uid || session.web_uid || '').trim();
      if (sid) return sid;
    }
  }

  try {
    const lb = await apiRequest('/api/web/leaderboards', { method: 'GET' });
    const lists = [
      ...(Array.isArray(lb.most_messages) ? lb.most_messages : []),
      ...(Array.isArray(lb.rich_list) ? lb.rich_list : []),
    ];
    const match = lists.find((entry) => {
      const uname = String(entry?.username || '').replace(/^@+/, '').trim().toLowerCase();
      const name = String(entry?.name || '').trim().toLowerCase();
      return (uname && uname === needle) || (name && name === needle);
    });
    if (match?.user_id || match?.uid) {
      return String(match.user_id || match.uid);
    }
  } catch {
    // Leaderboard lookup unavailable
  }

  return '';
}

export async function fetchRecipientForm(target) {
  const cleanTarget = normalizeRecipientTarget(target);
  if (!cleanTarget) {
    const err = new Error('User does not exist or their link is inactive.');
    err.isNotFound = true;
    throw err;
  }

  let lastErr = null;
  const formPaths = [
    `/api/web/form?u=${encodeURIComponent(cleanTarget)}`,
    `/api/form?u=${encodeURIComponent(cleanTarget)}`,
  ];

  for (const path of formPaths) {
    try {
      const res = await apiRequest(path, { method: 'GET' });
      if (res && (res.target_id || res.name || res.user || res.recipient)) {
        return res;
      }
    } catch (err) {
      lastErr = err;
    }
  }

  try {
    const profile = await apiRequest(`/api/web/profile?u=${encodeURIComponent(cleanTarget)}`, {
      method: 'GET',
    });
    const synthetic = buildFormFromProfile(profile, cleanTarget);
    if (synthetic) return synthetic;
  } catch (err) {
    lastErr = lastErr || err;
  }

  if (!/^\d+$/.test(cleanTarget)) {
    const resolvedUid = await resolveUsernameOrNameToUid(cleanTarget);
    if (resolvedUid && resolvedUid !== cleanTarget) {
      try {
        return await apiRequest(`/api/web/form?u=${encodeURIComponent(resolvedUid)}`, {
          method: 'GET',
        });
      } catch {
        const profile = await apiRequest(`/api/web/profile?u=${encodeURIComponent(resolvedUid)}`, {
          method: 'GET',
        });
        const synthetic = buildFormFromProfile(profile, resolvedUid);
        if (synthetic) return synthetic;
      }
    }
  } else if (
    appState.session?.web_uid === cleanTarget &&
    appState.session?.user_id &&
    appState.session.user_id !== cleanTarget
  ) {
    try {
      return await apiRequest(`/api/web/form?u=${encodeURIComponent(appState.session.user_id)}`, {
        method: 'GET',
      });
    } catch {
      // Fall through to original error
    }
  }

  throw lastErr || Object.assign(new Error('User not found'), { isNotFound: true });
}

export function sendAnonymousConfession(payload) {
  return apiRequest('/api/send', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchLiveMessages(uid) {
  try {
    return await apiRequest(`/api/web/inbox?u=${encodeURIComponent(uid)}`, {
      method: 'GET',
    });
  } catch (err) {
    if (!err.isNotFound) throw err;
    return apiRequest(`/api/messages?uid=${encodeURIComponent(uid)}`, {
      method: 'GET',
    });
  }
}

export async function unlockMessageClue(uid, messageId) {
  const body = JSON.stringify({
    user_id: uid,
    uid,
    auth_token: appState.authToken || undefined,
    msg_id: messageId,
    message_id: messageId,
  });
  try {
    return await apiRequest('/api/web/unlock', { method: 'POST', body });
  } catch (err) {
    if (!err.isNotFound) throw err;
    return apiRequest('/api/messages/unlock', { method: 'POST', body });
  }
}

export async function sendMessageReply(uid, messageId, replyText) {
  const body = JSON.stringify({
    user_id: uid,
    uid,
    auth_token: appState.authToken || undefined,
    msg_id: messageId,
    message_id: messageId,
    reply: replyText,
  });
  try {
    return await apiRequest('/api/web/reply', { method: 'POST', body });
  } catch (err) {
    if (!err.isNotFound) throw err;
    return apiRequest('/api/messages/reply', { method: 'POST', body });
  }
}

function normalizeStorePackage(pkg) {
  if (!pkg || typeof pkg !== 'object') return pkg;
  const days = Number(pkg.vip_days ?? pkg.days ?? pkg.duration_days ?? 0);
  const type =
    String(pkg.type || pkg.category || '').toLowerCase() === 'vip' || days > 0 ? 'vip' : 'coins';
  const priceBdt = Number(pkg.price ?? pkg.price_bdt ?? pkg.amount ?? 0);
  const title = pkg.label || pkg.name || pkg.title || 'Package';
  const desc = pkg.desc || pkg.description || '';
  return {
    ...pkg,
    id: String(pkg.id || ''),
    name: title,
    label: title,
    type,
    coins: Number(pkg.coins || 0),
    days,
    vip_days: days,
    price_bdt: priceBdt,
    price: priceBdt,
    description: desc,
    desc,
  };
}

export async function fetchStoreData() {
  let cfg = {};
  let usedFirestoreFallback = false;

  try {
    cfg = await apiRequest('/api/web/packages', { method: 'GET' });
  } catch (err) {
    if (!err.isNotFound) throw err;
    usedFirestoreFallback = true;
    cfg = await fetchStoreCatalogFromFirestore();
  }

  const ordersRes = { orders: [] };

  let rawPackages = [];
  if (Array.isArray(cfg.packages)) {
    rawPackages = cfg.packages;
  } else if (Array.isArray(cfg.items)) {
    rawPackages = cfg.items;
  } else {
    const coinsList = Array.isArray(cfg.coin_packs)
      ? cfg.coin_packs.map((p) => ({ ...p, type: 'coins' }))
      : [];
    const vipList = Array.isArray(cfg.vip_passes)
      ? cfg.vip_passes.map((p) => ({ ...p, type: 'vip' }))
      : [];
    rawPackages = [...coinsList, ...vipList];
  }
  const packages = rawPackages.map(normalizeStorePackage);

  const rawNums = cfg.payment || cfg.payment_numbers || cfg.numbers || cfg.payments || null;
  const bkash = rawNums?.bkash || cfg.bkash || cfg.bkash_number || cfg.BKASH_NUMBER || '';
  const nagad = rawNums?.nagad || cfg.nagad || cfg.nagad_number || cfg.NAGAD_NUMBER || '';

  return {
    packages,
    payment_numbers: bkash || nagad ? { bkash, nagad } : null,
    orders: Array.isArray(ordersRes.orders)
      ? ordersRes.orders
      : Array.isArray(cfg.orders)
        ? cfg.orders
        : [],
    source: usedFirestoreFallback ? 'firestore' : 'api',
  };
}

export async function submitStoreOrder(orderPayload) {
  const body = JSON.stringify({
    ...orderPayload,
    user_id: orderPayload.user_id || orderPayload.uid,
    auth_token: appState.authToken || undefined,
  });
  try {
    return await apiRequest('/api/web/order', { method: 'POST', body });
  } catch (err) {
    if (!err.isNotFound) throw err;
    return apiRequest('/api/store/order', { method: 'POST', body });
  }
}

export async function executeDailySpin(uid) {
  const body = JSON.stringify({
    user_id: uid,
    uid,
    auth_token: appState.authToken || undefined,
  });
  try {
    return await apiRequest('/api/web/spin', { method: 'POST', body });
  } catch (err) {
    if (!err.isNotFound) throw err;
    return apiRequest('/api/spin', { method: 'POST', body });
  }
}

export async function fetchLeaderboards() {
  try {
    return await apiRequest('/api/web/leaderboards', { method: 'GET' });
  } catch (err) {
    if (!err.isNotFound) throw err;
    return apiRequest('/api/leaderboard', { method: 'GET' });
  }
}

export function sendChatCommand(uid, message) {
  return apiRequest('/api/chat', {
    method: 'POST',
    body: JSON.stringify({
      user_id: uid || null,
      uid: uid || null,
      web_uid: appState.webUid,
      auth_token: appState.authToken || undefined,
      message,
    }),
  });
}

export function sendWebhookEvent(text, meta = {}) {
  const tgUid = appState.session?.telegram_uid || '';
  const numericId = /^\d+$/.test(String(tgUid)) ? Number(tgUid) : 0;

  const payload = {
    update_id: Date.now(),
    source: 'mesgly-web',
    web_uid: appState.webUid,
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
              first_name: appState.session?.name || 'Mesgly User',
              username: appState.session?.username || undefined,
            },
            text: String(text || ''),
          },
        }
      : {}),
  };

  return apiRequest('/webhook', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function requestOtpCode(telegramId, webUid) {
  return apiRequest('/api/auth/request-code', {
    method: 'POST',
    body: JSON.stringify({
      identifier: telegramId,
      telegram_id_or_username: telegramId,
      telegram_id: telegramId,
      web_uid: webUid,
      user_id: webUid,
      auth_token: appState.authToken || undefined,
    }),
  });
}

export function verifyOtpCode(code, webUid, identifier = '') {
  return apiRequest('/api/auth/verify-code', {
    method: 'POST',
    body: JSON.stringify({
      identifier,
      telegram_id: identifier,
      telegram_id_or_username: identifier,
      code,
      otp: code,
      web_uid: webUid,
      user_id: webUid,
      auth_token: appState.authToken || undefined,
    }),
  });
}

export function fetchAdminOverview(adminUid) {
  return apiRequest(`/api/admin/overview?uid=${encodeURIComponent(adminUid)}`, {
    method: 'GET',
  });
}

export async function resolveAdminOrder(adminUid, orderId, decision) {
  const action = decision === 'approve' ? 'approve' : 'reject';
  const body = JSON.stringify({
    admin_uid: adminUid,
    order_id: orderId,
    orderId,
    decision,
    auth_token: appState.authToken || undefined,
  });
  try {
    return await apiRequest(`/api/admin/order/${action}`, { method: 'POST', body });
  } catch (err) {
    if (!err.isNotFound) throw err;
    return apiRequest('/api/admin/order', { method: 'POST', body });
  }
}

export async function adjustAdminUserCoins(adminUid, targetUid, delta) {
  const action = delta >= 0 ? 'give' : 'take';
  const body = JSON.stringify({
    admin_uid: adminUid,
    uid: targetUid,
    user_id: targetUid,
    amount: Math.abs(delta),
    delta,
    auth_token: appState.authToken || undefined,
  });
  try {
    return await apiRequest(`/api/admin/coins/${action}`, { method: 'POST', body });
  } catch (err) {
    if (!err.isNotFound) throw err;
    return apiRequest('/api/admin/coins', { method: 'POST', body });
  }
}

export function toggleAdminUserBan(adminUid, targetUid, banned) {
  return apiRequest('/api/admin/ban', {
    method: 'POST',
    body: JSON.stringify({
      admin_uid: adminUid,
      uid: targetUid,
      user_id: targetUid,
      banned,
      auth_token: appState.authToken || undefined,
    }),
  });
}

export function toggleAdminUserVip(adminUid, targetUid, vip) {
  return apiRequest('/api/admin/vip', {
    method: 'POST',
    body: JSON.stringify({
      admin_uid: adminUid,
      uid: targetUid,
      user_id: targetUid,
      is_vip: vip,
      auth_token: appState.authToken || undefined,
    }),
  });
}

export function updateAdminSettings(adminUid, settings) {
  return apiRequest('/api/admin/settings', {
    method: 'POST',
    body: JSON.stringify({
      admin_uid: adminUid,
      auth_token: appState.authToken || undefined,
      ...settings,
    }),
  });
}

export function syncTelegramMiniAppSession(initData, tgUser) {
  return apiRequest('/api/auth/telegram-webapp', {
    method: 'POST',
    body: JSON.stringify({
      init_data: initData || '',
      initData: initData || '',
      telegram_id: tgUser?.id ? String(tgUser.id) : '',
      username: tgUser?.username || '',
      first_name: tgUser?.first_name || '',
      last_name: tgUser?.last_name || '',
    }),
  });
}

export function updateWebProfile(uid, { name, age } = {}) {
  return apiRequest('/api/web/profile', {
    method: 'POST',
    body: JSON.stringify({
      user_id: uid,
      uid,
      auth_token: appState.authToken || undefined,
      name,
      age: age || undefined,
    }),
  });
}

export function saveAdminPackage(adminUid, pkg) {
  const days = Number(pkg.vip_days ?? pkg.days ?? 0);
  const priceBdt = Number(pkg.price ?? pkg.price_bdt ?? 0);
  const title = pkg.label || pkg.name || '';
  const desc = pkg.desc || pkg.description || '';
  return apiRequest('/api/admin/packages', {
    method: 'POST',
    body: JSON.stringify({
      admin_uid: adminUid,
      auth_token: appState.authToken || undefined,
      package: {
        ...pkg,
        name: title,
        label: title,
        type: pkg.type === 'vip' ? 'vip' : 'coin',
        days,
        vip_days: days,
        price_bdt: priceBdt,
        price: priceBdt,
        amount: priceBdt,
        description: desc,
        desc,
      },
    }),
  });
}

export function saveAdminStoreNumbers(adminUid, { bkash, nagad }) {
  return apiRequest('/api/admin/store-config', {
    method: 'POST',
    body: JSON.stringify({
      admin_uid: adminUid,
      auth_token: appState.authToken || undefined,
      bkash,
      nagad,
    }),
  });
}

export async function cleanupUnnamedUsers(adminUid) {
  const body = JSON.stringify({
    admin_uid: adminUid,
    auth_token: appState.authToken || undefined,
  });
  try {
    return await apiRequest('/api/admin/clean-fakes', { method: 'POST', body });
  } catch (err) {
    if (!err.isNotFound) throw err;
    return apiRequest('/api/admin/cleanup-unnamed', { method: 'POST', body });
  }
}

export async function deleteAdminUser(adminUid, targetUid) {
  const body = JSON.stringify({
    admin_uid: adminUid,
    uid: targetUid,
    user_id: targetUid,
    auth_token: appState.authToken || undefined,
  });
  try {
    return await apiRequest('/api/admin/delete', { method: 'POST', body });
  } catch (err) {
    if (!err.isNotFound) throw err;
    try {
      return await apiRequest('/api/admin/user/delete', { method: 'POST', body });
    } catch (fallbackErr) {
      if (fallbackErr.isNotFound) {
        throw new Error('User delete endpoint (/api/admin/delete) is not enabled on the server yet.');
      }
      throw fallbackErr;
    }
  }
}

export function fetchAdConfig(uid) {
  return apiRequest(`/api/web/ad-config?u=${encodeURIComponent(uid)}`, {
    method: 'GET',
  });
}

export function startRewardedAd(uid) {
  return apiRequest('/api/web/ad-start', {
    method: 'POST',
    body: JSON.stringify({ user_id: uid }),
  });
}

export function claimRewardedAd(uid) {
  return apiRequest('/api/web/ad-claim', {
    method: 'POST',
    body: JSON.stringify({ user_id: uid }),
  });
}

export function fetchWebUserData(uid) {
  return apiRequest(`/api/web/user-data?u=${encodeURIComponent(uid)}`, {
    method: 'GET',
  });
}

export function saveAdminAdsConfig(adminUid, adsConfig) {
  return apiRequest('/api/admin/ads-config', {
    method: 'POST',
    body: JSON.stringify({
      admin_uid: adminUid,
      auth_token: appState.authToken || undefined,
      ...adsConfig,
    }),
  });
}
