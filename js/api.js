import { API_BASE, appState } from './config.js';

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

export function registerWebSession(webUid) {
  return apiRequest('/api/web/register', {
    method: 'POST',
    body: JSON.stringify({ web_uid: webUid }),
  });
}

export function fetchLiveProfile(uid) {
  return apiRequest(`/api/profile?uid=${encodeURIComponent(uid)}`, {
    method: 'GET',
  });
}

export function fetchRecipientForm(target) {
  return apiRequest(`/api/form?u=${encodeURIComponent(target)}`, {
    method: 'GET',
  });
}

export function sendAnonymousConfession(payload) {
  return apiRequest('/api/send', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchLiveMessages(uid) {
  return apiRequest(`/api/messages?uid=${encodeURIComponent(uid)}`, {
    method: 'GET',
  });
}

export function unlockMessageClue(uid, messageId) {
  return apiRequest('/api/messages/unlock', {
    method: 'POST',
    body: JSON.stringify({ uid, message_id: messageId }),
  });
}

export function sendMessageReply(uid, messageId, replyText) {
  return apiRequest('/api/messages/reply', {
    method: 'POST',
    body: JSON.stringify({ uid, message_id: messageId, reply: replyText }),
  });
}

export async function fetchStoreData(uid) {
  let storeInfo = null;
  const infoPaths = ['/api/web/store-info', '/api/web/config', '/api/store/packages'];

  for (const path of infoPaths) {
    try {
      const res = await apiRequest(path, { method: 'GET' });
      storeInfo = res;
      break;
    } catch (err) {
      if (path === infoPaths[infoPaths.length - 1] && !err.isNotFound) {
        throw err;
      }
    }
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

  const cfg = storeInfo || {};
  const rawNums = cfg.payment_numbers || cfg.numbers || null;
  const bkash = rawNums?.bkash || cfg.bkash || '';
  const nagad = rawNums?.nagad || cfg.nagad || '';

  return {
    packages: Array.isArray(cfg.packages) ? cfg.packages : Array.isArray(cfg.items) ? cfg.items : [],
    payment_numbers: bkash || nagad ? { bkash, nagad } : null,
    orders: Array.isArray(ordersRes.orders) ? ordersRes.orders : Array.isArray(cfg.orders) ? cfg.orders : [],
  };
}

export function submitStoreOrder(orderPayload) {
  return apiRequest('/api/store/order', {
    method: 'POST',
    body: JSON.stringify(orderPayload),
  });
}

export function executeDailySpin(uid) {
  return apiRequest('/api/spin', {
    method: 'POST',
    body: JSON.stringify({ uid }),
  });
}

export function sendChatCommand(uid, message) {
  return apiRequest('/api/chat', {
    method: 'POST',
    body: JSON.stringify({
      uid: uid || null,
      web_uid: appState.webUid,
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
      telegram_id_or_username: telegramId,
      telegram_id: telegramId,
      web_uid: webUid,
    }),
  });
}

export function verifyOtpCode(code, webUid, identifier = '') {
  return apiRequest('/api/auth/verify-code', {
    method: 'POST',
    body: JSON.stringify({
      identifier,
      code,
      web_uid: webUid,
    }),
  });
}

export function fetchAdminOverview(adminUid) {
  return apiRequest(`/api/admin/overview?uid=${encodeURIComponent(adminUid)}`, {
    method: 'GET',
  });
}

export function resolveAdminOrder(adminUid, orderId, decision) {
  return apiRequest('/api/admin/order', {
    method: 'POST',
    body: JSON.stringify({ admin_uid: adminUid, order_id: orderId, decision }),
  });
}

export function adjustAdminUserCoins(adminUid, targetUid, delta) {
  return apiRequest('/api/admin/coins', {
    method: 'POST',
    body: JSON.stringify({ admin_uid: adminUid, uid: targetUid, delta }),
  });
}

export function toggleAdminUserBan(adminUid, targetUid, banned) {
  return apiRequest('/api/admin/ban', {
    method: 'POST',
    body: JSON.stringify({ admin_uid: adminUid, uid: targetUid, banned }),
  });
}

export function toggleAdminUserVip(adminUid, targetUid, vip) {
  return apiRequest('/api/admin/vip', {
    method: 'POST',
    body: JSON.stringify({ admin_uid: adminUid, uid: targetUid, is_vip: vip }),
  });
}

export function updateAdminSettings(adminUid, settings) {
  return apiRequest('/api/admin/settings', {
    method: 'POST',
    body: JSON.stringify({ admin_uid: adminUid, ...settings }),
  });
}
