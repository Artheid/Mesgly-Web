import { API_BASE, appState, getEffectiveUid, isAdminSession } from './config.js';

function shouldPreferDevProxy() {
  if (typeof window === 'undefined') return false;
  const host = String(window.location?.hostname || '').toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host.endsWith('.run.app');
}

function buildUrls(path) {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const direct = `${API_BASE}${cleanPath}`;
  if (shouldPreferDevProxy()) {
    return [`/_brain${cleanPath}`, direct];
  }
  return [direct];
}

function getAuthHeaders(extraHeaders = {}) {
  const headers = { ...extraHeaders };
  const token = appState.session?.auth_token || appState.session?.token || '';
  if (token && !headers.Authorization) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export async function apiRequest(path, options = {}) {
  const { method = 'GET', body, headers = {}, suppressErrorToast = false } = options;
  const urls = buildUrls(path);

  const reqHeaders = getAuthHeaders(headers);
  const fetchOpts = {
    method,
    headers: reqHeaders,
  };

  if (body !== undefined && method !== 'GET' && method !== 'HEAD') {
    if (!reqHeaders['Content-Type']) {
      reqHeaders['Content-Type'] = 'application/json';
    }
    fetchOpts.body = typeof body === 'string' ? body : JSON.stringify(body);
  }

  let lastError = null;

  for (let i = 0; i < urls.length; i++) {
    const url = urls[i];
    try {
      const res = await fetch(url, fetchOpts);
      const rawText = await res.text();
      let data = {};
      if (rawText) {
        try {
          data = JSON.parse(rawText);
        } catch {
          data = { raw: rawText };
        }
      }

      if (!res.ok) {
        const msg =
          data?.error ||
          data?.message ||
          `HTTP ${res.status} (${res.statusText || 'Error'})`;
        const err = new Error(msg);
        err.status = res.status;
        err.data = data;

        // Only fall back from Vite dev proxy /_brain to direct API if the proxy itself failed (502/504 or non-JSON)
        const hasUpstreamJson = Boolean(data && (data.error || data.message || data.success === false));
        if (i === 0 && urls.length > 1 && (res.status === 502 || res.status === 504 || !hasUpstreamJson)) {
          lastError = err;
          continue;
        }
        throw err;
      }

      return data;
    } catch (err) {
      lastError = err;
      if (suppressErrorToast && i === urls.length - 1) {
        throw err;
      }
    }
  }

  throw lastError || new Error('Network error reaching Mesgly Brain API');
}

export async function registerWebSession({ name, age } = {}) {
  const payload = {
    name: String(name || '').trim(),
  };
  if (age !== undefined && age !== null && String(age).trim() !== '') {
    const numAge = Number(age);
    if (!Number.isNaN(numAge) && numAge > 0) {
      payload.age = numAge;
    }
  }
  return apiRequest('/api/web/register', {
    method: 'POST',
    body: payload,
  });
}

export async function syncTelegramMiniAppSession(initData) {
  return apiRequest('/api/auth/telegram-webapp', {
    method: 'POST',
    body: { initData },
  });
}

export async function fetchLiveProfile(uid) {
  const id = String(uid || getEffectiveUid() || '').trim();
  if (!id) throw new Error('Missing user ID');
  try {
    return await apiRequest(`/api/web/profile?u=${encodeURIComponent(id)}`);
  } catch (err) {
    if (err.status === 404) {
      return apiRequest(`/api/web/user?u=${encodeURIComponent(id)}`);
    }
    throw err;
  }
}

export async function fetchWebUserData(uid) {
  const id = String(uid || getEffectiveUid() || '').trim();
  if (!id) return null;
  return apiRequest(`/api/web/user?u=${encodeURIComponent(id)}`);
}

export async function updateWebProfile(uid, { name, age }) {
  const id = String(uid || getEffectiveUid() || '').trim();
  const payload = { user_id: id, u: id };
  if (name !== undefined && String(name).trim()) {
    payload.name = String(name).trim();
  }
  if (age !== undefined && age !== null && String(age).trim() !== '') {
    const parsedAge = Number(age);
    if (!Number.isNaN(parsedAge) && parsedAge > 0) {
      payload.age = parsedAge;
    }
  } else if (age === null) {
    payload.age = null;
  }

  try {
    return await apiRequest('/api/web/update-profile', {
      method: 'POST',
      body: payload,
    });
  } catch (err) {
    if (err.status === 404) {
      try {
        return await apiRequest('/api/web/profile', {
          method: 'POST',
          body: payload,
        });
      } catch (innerErr) {
        if (innerErr.status === 404) {
          return apiRequest('/api/user/profile', {
            method: 'POST',
            body: payload,
          });
        }
        throw innerErr;
      }
    }
    throw err;
  }
}

function cleanTargetIdentifier(raw) {
  let value = String(raw || '').trim();
  if (!value) return '';

  // Handle pasted full URL like https://mesgly.artheid.workers.dev/?u=31135214
  if (/^https?:\/\//i.test(value) || value.includes('?u=')) {
    try {
      const url = new URL(value.startsWith('http') ? value : `https://mesgly.artheid.workers.dev/${value.replace(/^\/+/, '')}`);
      const uParam = url.searchParams.get('u');
      if (uParam) value = uParam.trim();
    } catch {
      const match = value.match(/[?&]u=([^&#]+)/i);
      if (match?.[1]) value = decodeURIComponent(match[1]).trim();
    }
  }
  return value.replace(/^@/, '').trim();
}

export async function fetchRecipientForm(rawTarget) {
  const target = cleanTargetIdentifier(rawTarget);
  if (!target) {
    throw new Error('Recipient ID is empty.');
  }

  // Primary lookup
  try {
    const res = await apiRequest(`/api/web/form?u=${encodeURIComponent(target)}`);
    if (res && (res.user || res.recipient || res.target || res.name || res.user_id || res.target_id)) {
      return {
        ...res,
        resolved_uid:
          res.target_id ||
          res.user?.user_id ||
          res.recipient?.user_id ||
          res.user_id ||
          target,
      };
    }
  } catch (primaryErr) {
    // Fallback resolution via user endpoint, admin overview, or leaderboards
    const isNumeric = /^\d+$/.test(target);
    if (!isNumeric || primaryErr.status === 404) {
      // 1) Try /api/web/user
      try {
        const userRes = await apiRequest(`/api/web/user?u=${encodeURIComponent(target)}`, {
          suppressErrorToast: true,
        });
        const u = userRes?.user || userRes;
        if (u?.user_id || u?.name) {
          return {
            success: true,
            user: u,
            resolved_uid: String(u.user_id || target),
          };
        }
      } catch {
        // continue fallback chain
      }

      // 2) Try leaderboards match by username or user_id
      try {
        const lbRes = await fetchLeaderboards();
        const combined = [...(lbRes.messages || []), ...(lbRes.rich || [])];
        const lower = target.toLowerCase();
        const found = combined.find((item) => {
          const id = String(item.user_id || item.telegram_id || '').toLowerCase();
          const uname = String(item.username || '').replace(/^@/, '').toLowerCase();
          return id === lower || uname === lower;
        });
        if (found) {
          return {
            success: true,
            user: found,
            resolved_uid: String(found.user_id || found.telegram_id || target),
          };
        }
      } catch {
        // continue fallback
      }

      // 3) If current session is admin, check admin users list
      if (isAdminSession()) {
        try {
          const adminRes = await fetchAdminOverview();
          const lower = target.toLowerCase();
          const match = (adminRes.users || []).find((u) => {
            const id = String(u.user_id || u.telegram_id || '').toLowerCase();
            const uname = String(u.username || '').replace(/^@/, '').toLowerCase();
            return id === lower || uname === lower;
          });
          if (match) {
            return {
              success: true,
              user: match,
              resolved_uid: String(match.user_id || match.telegram_id || target),
            };
          }
        } catch {
          // ignore
        }
      }
    }

    throw primaryErr;
  }

  throw new Error('User does not exist or their link is inactive.');
}

export async function sendAnonymousConfession(payload) {
  const cleanMsg = String(payload?.message || payload?.text || '').trim();
  return apiRequest('/api/web/send', {
    method: 'POST',
    body: {
      ...payload,
      message: cleanMsg,
      text: cleanMsg,
    },
  });
}

export async function fetchLiveMessages(uid) {
  const id = String(uid || getEffectiveUid() || '').trim();
  if (!id) return [];
  try {
    const data = await apiRequest(`/api/web/inbox?u=${encodeURIComponent(id)}`);
    return Array.isArray(data) ? data : data.messages || data.inbox || data.items || [];
  } catch (err) {
    if (err.status === 404) {
      const data = await apiRequest(`/api/web/messages?u=${encodeURIComponent(id)}`);
      return Array.isArray(data) ? data : data.messages || [];
    }
    throw err;
  }
}

export async function unlockMessageClue(uid, messageId, hintLevel = 'gender') {
  const id = String(uid || getEffectiveUid() || '').trim();
  const msgId = String(messageId || '').trim();
  return apiRequest('/api/web/unlock-hint', {
    method: 'POST',
    body: {
      u: id,
      user_id: id,
      msg_id: msgId,
      message_id: msgId,
      hint_type: hintLevel,
      tier: hintLevel,
      level: hintLevel,
    },
  });
}

export async function sendMessageReply(uid, messageId, replyText) {
  const id = String(uid || getEffectiveUid() || '').trim();
  const msgId = String(messageId || '').trim();
  const cleanReply = String(replyText || '').trim();
  return apiRequest('/api/web/reply', {
    method: 'POST',
    body: {
      u: id,
      user_id: id,
      msg_id: msgId,
      message_id: msgId,
      reply_text: cleanReply,
      reply: cleanReply,
      text: cleanReply,
    },
  });
}

function normalizeStorePackage(p = {}) {
  const type = String(p.type || 'coin').toLowerCase();
  const isVip = type === 'vip';
  const days = Number(p.vip_days ?? p.days ?? 0);
  const coins = Number(p.coins ?? 0);
  const price = Number(p.price ?? p.amount ?? p.price_bdt ?? 0);
  const title =
    String(p.label || p.name || '').trim() ||
    (isVip ? `${days}-Day VIP Pass` : `${coins} Coins Pack`);
  const desc =
    String(p.desc || p.description || '').trim() ||
    (isVip ? 'VIP Badge & Perks' : 'Instant Coin Top-Up');
  return {
    ...p,
    id: String(p.id || ''),
    type,
    name: title,
    label: title,
    coins,
    days,
    vip_days: days,
    price_bdt: price,
    price,
    description: desc,
    desc,
  };
}

export async function fetchStoreData(uid) {
  const id = String(uid || getEffectiveUid() || '').trim();
  const queryStr = id ? `?u=${encodeURIComponent(id)}` : '';
  const data = await apiRequest(`/api/web/packages${queryStr}`);
  const payObj = data?.payment || data?.payment_numbers || data?.store_config || {};
  const payment = {
    bkash: String(payObj.bkash || data?.bkash || '').trim(),
    nagad: String(payObj.nagad || data?.nagad || '').trim(),
  };
  return {
    packages: Array.isArray(data?.packages)
      ? data.packages.map(normalizeStorePackage)
      : [],
    payment,
    orders: Array.isArray(data?.orders) ? data.orders : [],
  };
}

export async function submitStoreOrder(payload) {
  try {
    return await apiRequest('/api/web/order', {
      method: 'POST',
      body: payload,
    });
  } catch (err) {
    if (err.status === 404) {
      return apiRequest('/api/store/order', {
        method: 'POST',
        body: payload,
      });
    }
    throw err;
  }
}

export async function executeDailySpin(uid) {
  const id = String(uid || getEffectiveUid() || '').trim();
  return apiRequest('/api/web/spin', {
    method: 'POST',
    body: { user_id: id },
  });
}

export async function fetchLeaderboards() {
  let data;
  try {
    data = await apiRequest('/api/web/leaderboards');
  } catch (err) {
    if (err.status === 404) {
      data = await apiRequest('/api/web/leaderboard');
    } else {
      throw err;
    }
  }
  return {
    messages: data.most_messages || data.messages || data.top_messages || data.inbox || [],
    rich: data.rich_list || data.rich || data.top_coins || data.coins || [],
  };
}

export async function sendChatCommand(uid, text) {
  const id = String(uid || getEffectiveUid() || '').trim();
  return apiRequest('/api/web/chat', {
    method: 'POST',
    body: { user_id: id, message: String(text || '').trim() },
  });
}

export async function sendWebhookEvent(payload) {
  return apiRequest('/api/web/webhook', {
    method: 'POST',
    body: payload,
  });
}

export async function requestOtpCode(telegramInput, webUid) {
  const clean = String(telegramInput || '').trim();
  const payload = {
    telegram_id_or_username: clean,
    target: clean,
    telegram_id: clean,
    identifier: clean,
    web_uid: webUid || getEffectiveUid(),
  };
  try {
    return await apiRequest('/api/auth/request-code', {
      method: 'POST',
      body: payload,
    });
  } catch (err) {
    if (err.status === 404) {
      return apiRequest('/api/auth/request-otp', {
        method: 'POST',
        body: payload,
      });
    }
    throw err;
  }
}

export async function verifyOtpCode(telegramInput, otp, webUid) {
  const clean = String(telegramInput || '').trim();
  const code = String(otp || '').trim();
  const payload = {
    telegram_id_or_username: clean,
    target: clean,
    telegram_id: clean,
    identifier: clean,
    code,
    otp: code,
    web_uid: webUid || getEffectiveUid(),
  };
  try {
    return await apiRequest('/api/auth/verify-code', {
      method: 'POST',
      body: payload,
    });
  } catch (err) {
    if (err.status === 404) {
      return apiRequest('/api/auth/verify-otp', {
        method: 'POST',
        body: payload,
      });
    }
    throw err;
  }
}

export async function fetchAdminOverview() {
  const adminUid = getEffectiveUid();
  return apiRequest(`/api/admin/overview?u=${encodeURIComponent(adminUid)}`);
}

export async function resolveAdminOrder(orderId, action) {
  const cleanAction = action === 'reject' ? 'reject' : 'approve';
  const payload = {
    admin_id: getEffectiveUid(),
    order_id: orderId,
    id: orderId,
    action: cleanAction,
  };
  try {
    return await apiRequest(`/api/admin/order/${cleanAction}`, {
      method: 'POST',
      body: payload,
    });
  } catch (err) {
    if (err.status === 404) {
      return apiRequest('/api/admin/order', {
        method: 'POST',
        body: payload,
      });
    }
    throw err;
  }
}

export async function performAdminUserAction(action, targetUid, extra = {}) {
  const cleanAction = String(action || '').trim();
  const payload = {
    admin_id: getEffectiveUid(),
    action: cleanAction,
    uid: targetUid,
    target_uid: targetUid,
    user_id: targetUid,
    ...extra,
  };
  return apiRequest('/api/admin/user-action', {
    method: 'POST',
    body: payload,
  });
}

export async function adjustAdminUserCoins(targetUid, amount, mode = 'add') {
  const numericAmount = Math.abs(Number(amount) || 0);
  const delta = mode === 'deduct' ? -numericAmount : numericAmount;
  try {
    return await performAdminUserAction('coins', targetUid, {
      amount: delta,
      coins: delta,
      coins_delta: delta,
      abs_amount: numericAmount,
      mode,
    });
  } catch (err) {
    if (err.status === 404 || err.status === 400) {
      return apiRequest('/api/admin/coins', {
        method: 'POST',
        body: {
          admin_id: getEffectiveUid(),
          uid: targetUid,
          target_uid: targetUid,
          user_id: targetUid,
          amount: delta,
          coins: delta,
          mode,
        },
      });
    }
    throw err;
  }
}

export async function toggleAdminUserBan(targetUid, banned) {
  const isBanned = Boolean(banned);
  try {
    return await performAdminUserAction(isBanned ? 'ban' : 'unban', targetUid, {
      banned: isBanned,
    });
  } catch (err) {
    if (err.status === 404) {
      return apiRequest('/api/admin/ban', {
        method: 'POST',
        body: {
          admin_id: getEffectiveUid(),
          target_uid: targetUid,
          user_id: targetUid,
          banned: isBanned,
        },
      });
    }
    throw err;
  }
}

export async function toggleAdminUserVip(targetUid, isVip) {
  return apiRequest('/api/admin/vip', {
    method: 'POST',
    body: {
      admin_id: getEffectiveUid(),
      target_uid: targetUid,
      user_id: targetUid,
      is_vip: Boolean(isVip),
    },
  });
}

export async function updateAdminSettings(settingsPayload) {
  return apiRequest('/api/admin/settings', {
    method: 'POST',
    body: {
      admin_id: getEffectiveUid(),
      ...settingsPayload,
    },
  });
}

export async function saveAdminStoreNumbers({ bkash, nagad }) {
  const payload = {
    admin_id: getEffectiveUid(),
    bkash: String(bkash || '').trim(),
    nagad: String(nagad || '').trim(),
  };
  try {
    return await apiRequest('/api/admin/store-config', {
      method: 'POST',
      body: payload,
    });
  } catch (err) {
    if (err.status === 404) {
      return apiRequest('/api/admin/store-numbers', {
        method: 'POST',
        body: payload,
      });
    }
    throw err;
  }
}

export async function saveAdminPackage(pkg) {
  return apiRequest('/api/admin/packages', {
    method: 'POST',
    body: {
      admin_id: getEffectiveUid(),
      ...pkg,
    },
  });
}

export async function cleanupUnnamedUsers() {
  try {
    return await apiRequest('/api/admin/clean-fakes', {
      method: 'POST',
      body: { admin_id: getEffectiveUid() },
    });
  } catch (err) {
    if (err.status === 404) {
      return apiRequest('/api/admin/cleanup-unnamed', {
        method: 'POST',
        body: { admin_id: getEffectiveUid() },
      });
    }
    throw err;
  }
}

export async function deleteAdminUser(targetUid) {
  try {
    return await performAdminUserAction('delete', targetUid);
  } catch (err) {
    if (err.status === 404) {
      try {
        return await apiRequest('/api/admin/delete', {
          method: 'POST',
          body: {
            admin_id: getEffectiveUid(),
            target_uid: targetUid,
            user_id: targetUid,
          },
        });
      } catch (innerErr) {
        if (innerErr.status === 404) {
          return apiRequest('/api/admin/user/delete', {
            method: 'POST',
            body: {
              admin_id: getEffectiveUid(),
              target_uid: targetUid,
              user_id: targetUid,
            },
          });
        }
        throw innerErr;
      }
    }
    throw err;
  }
}

export async function sendAdminBroadcast({ message, audience = 'all' }) {
  const cleanMsg = String(message || '').trim();
  return apiRequest('/api/admin/broadcast', {
    method: 'POST',
    body: {
      admin_id: getEffectiveUid(),
      message: cleanMsg,
      text: cleanMsg,
      audience,
      target: audience,
    },
  });
}

export async function fetchAdConfig(uid) {
  const id = String(uid || getEffectiveUid() || '').trim();
  return apiRequest(`/api/web/ad-config?u=${encodeURIComponent(id)}`);
}

export async function startRewardedAd(uid) {
  const id = String(uid || getEffectiveUid() || '').trim();
  return apiRequest('/api/web/ads/start', {
    method: 'POST',
    body: { user_id: id },
  });
}

export async function claimRewardedAd(uid, extra = {}) {
  const id = String(uid || getEffectiveUid() || '').trim();
  return apiRequest('/api/web/ads/claim', {
    method: 'POST',
    body: { user_id: id, ...extra },
  });
}

export async function saveAdminAdsConfig(payload) {
  return apiRequest('/api/admin/ads-config', {
    method: 'POST',
    body: {
      admin_id: getEffectiveUid(),
      ...payload,
      post_ad_block_id: payload.post_ad_block_id ?? payload.tma_post_block_id ?? '',
      tma_post_block_id: payload.tma_post_block_id ?? payload.post_ad_block_id ?? '',
    },
  });
}

export async function fetchNotifications(uid) {
  const id = String(uid || getEffectiveUid() || '').trim();
  if (!id) return { notifications: [], unread_count: 0 };
  try {
    return await apiRequest(`/api/web/notifications?u=${encodeURIComponent(id)}`, {
      suppressErrorToast: true,
    });
  } catch (err) {
    if (err.status === 404) {
      return apiRequest(`/api/notifications?u=${encodeURIComponent(id)}`, {
        suppressErrorToast: true,
      });
    }
    throw err;
  }
}

export async function markNotificationRead(uid, notificationId) {
  const id = String(uid || getEffectiveUid() || '').trim();
  const notifId = String(notificationId || '').trim();
  if (!id || !notifId) return null;
  const payload = {
    u: id,
    user_id: id,
    notification_id: notifId,
    id: notifId,
  };
  try {
    return await apiRequest('/api/web/notifications/read', {
      method: 'POST',
      body: payload,
      suppressErrorToast: true,
    });
  } catch (err) {
    if (err.status === 404) {
      return apiRequest('/api/notifications/read', {
        method: 'POST',
        body: payload,
        suppressErrorToast: true,
      });
    }
    throw err;
  }
}

