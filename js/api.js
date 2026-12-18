import { API_BASE, appState } from './config.js';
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

export function registerWebSession() {
  return apiRequest('/api/web/register', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function fetchLiveProfile(uid) {
  const paths = [
    `/api/web/profile?u=${encodeURIComponent(uid)}`,
    `/api/profile?uid=${encodeURIComponent(uid)}`,
    `/api/web/form?u=${encodeURIComponent(uid)}`,
  ];
  for (let i = 0; i < paths.length; i += 1) {
    try {
      return await apiRequest(paths[i], { method: 'GET' });
    } catch (err) {
      if (i === paths.length - 1) throw err;
    }
  }
  return {};
}

export async function fetchRecipientForm(target) {
  try {
    return await apiRequest(`/api/web/form?u=${encodeURIComponent(target)}`, {
      method: 'GET',
    });
  } catch (err) {
    if (err.isNotFound) throw err;
    return apiRequest(`/api/form?u=${encodeURIComponent(target)}`, {
      method: 'GET',
    });
  }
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

export async function fetchStoreData(uid) {
  let cfg = {};
  let usedFirestoreFallback = false;

  try {
    cfg = await apiRequest('/api/web/packages', { method: 'GET' });
  } catch (err) {
    if (!err.isNotFound) throw err;
    usedFirestoreFallback = true;
    cfg = await fetchStoreCatalogFromFirestore();
  }

  let ordersRes = { orders: [] };
  if (uid) {
    try {
      ordersRes = await apiRequest(`/api/store/orders?uid=${encodeURIComponent(uid)}`, {
        method: 'GET',
      });
    } catch {
      ordersRes = { orders: [] };
    }
  }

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

export function cleanupUnnamedUsers(adminUid) {
  return apiRequest('/api/admin/cleanup-unnamed', {
    method: 'POST',
    body: JSON.stringify({
      admin_uid: adminUid,
      auth_token: appState.authToken || undefined,
    }),
  });
}
