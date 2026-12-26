import {
  appState,
  navigateTo,
  getEffectiveUid,
  formatDateTime,
  toMillis,
  copyText,
  showToast,
} from './config.js';
import { fetchNotifications, markNotificationRead } from './api.js';

let notificationsErrorMsg = '';
let isLoadingNotifications = false;

const CATEGORY_META = {
  approved: {
    label: 'Approved',
    cls: 'cat-approved',
    defaultTitle: 'Order Approved',
    icon: `<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>`,
  },
  declined: {
    label: 'Declined',
    cls: 'cat-declined',
    defaultTitle: 'Order Declined',
    icon: `<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`,
  },
  broadcast: {
    label: 'Broadcast',
    cls: 'cat-broadcast',
    defaultTitle: 'Announcement',
    icon: `<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg>`,
  },
  ban: {
    label: 'Account Alert',
    cls: 'cat-ban',
    defaultTitle: 'Account Restricted',
    icon: `<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`,
  },
  unban: {
    label: 'Account Active',
    cls: 'cat-unban',
    defaultTitle: 'Account Restored',
    icon: `<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><polyline points="9 12 11 14 15 10"/></svg>`,
  },
  alert: {
    label: 'Alert',
    cls: 'cat-alert',
    defaultTitle: 'System Alert',
    icon: `<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>`,
  },
};

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function resolveCategoryKey(rawCategory) {
  const clean = String(rawCategory || '').trim().toLowerCase();
  if (
    clean === 'approved' ||
    clean === 'order_approved' ||
    clean === 'coins_added' ||
    clean === 'vip_activated'
  ) {
    return 'approved';
  }
  if (
    clean === 'declined' ||
    clean === 'rejected' ||
    clean === 'order_declined' ||
    clean === 'order_rejected'
  ) {
    return 'declined';
  }
  if (
    clean === 'broadcast' ||
    clean === 'announcement' ||
    clean === 'admin_broadcast'
  ) {
    return 'broadcast';
  }
  if (clean === 'ban' || clean === 'banned' || clean === 'suspended') {
    return 'ban';
  }
  if (clean === 'unban' || clean === 'unbanned' || clean === 'restored') {
    return 'unban';
  }
  return 'alert';
}

function isSafeExternalUrl(rawUrl) {
  const url = String(rawUrl || '').trim();
  return /^https?:\/\//i.test(url) || /^mailto:/i.test(url);
}

function normalizeAction(raw = {}) {
  const actionObj = raw.action && typeof raw.action === 'object' ? raw.action : null;
  const rawType = String(actionObj?.type || raw.action_type || '').trim().toLowerCase();
  const rawTarget = String(
    actionObj?.target ||
      actionObj?.url ||
      raw.action_target ||
      raw.action_url ||
      raw.url ||
      raw.link ||
      ''
  ).trim();
  const rawLabel = String(
    actionObj?.label || raw.action_label || raw.button_label || ''
  ).trim();

  if (!rawTarget) return null;

  const validNavRoutes = new Set([
    'home',
    'messages',
    'chat',
    'shop',
    'spin',
    'leaderboard',
    'auth',
    'admin',
  ]);
  const cleanedNav = rawTarget.replace(/^#/, '').toLowerCase();
  if (rawType === 'nav' || validNavRoutes.has(cleanedNav)) {
    const labelMap = {
      shop: 'Go to Coins & VIP Shop',
      messages: 'Open Secret Inbox',
      home: 'Go to Dashboard',
      spin: 'Open Daily Spin',
      auth: 'Account & Support',
      leaderboard: 'View Leaderboard',
      chat: 'Open MesglyBot',
    };
    return {
      type: 'nav',
      target: validNavRoutes.has(cleanedNav) ? cleanedNav : 'home',
      label: rawLabel || labelMap[cleanedNav] || 'Open Page',
    };
  }

  if (isSafeExternalUrl(rawTarget)) {
    return {
      type: 'url',
      target: rawTarget,
      label: rawLabel || 'Open Link',
    };
  }

  return null;
}

function normalizeNotification(raw = {}, index = 0) {
  const categoryKey = resolveCategoryKey(raw.category || raw.type || raw.kind);
  const catMeta = CATEGORY_META[categoryKey] || CATEGORY_META.alert;
  const id = String(raw.id || raw.notification_id || raw._id || `notif_${index}`).trim();
  const body = String(
    raw.body || raw.message || raw.description || raw.text || raw.content || ''
  ).trim();
  const title = String(raw.title || raw.subject || catMeta.defaultTitle).trim();
  const preview =
    String(raw.preview || raw.summary || raw.snippet || body)
      .replace(/\s+/g, ' ')
      .trim() || catMeta.defaultTitle;

  const rawMeta = {
    ...(raw.metadata && typeof raw.metadata === 'object' ? raw.metadata : {}),
    ...(raw.meta && typeof raw.meta === 'object' ? raw.meta : {}),
    ...(raw.details && typeof raw.details === 'object' ? raw.details : {}),
  };

  const meta = {
    trx_id: String(rawMeta.trx_id || raw.trx_id || '').trim(),
    coins: rawMeta.coins ?? raw.coins ?? null,
    amount_bdt: rawMeta.amount_bdt ?? rawMeta.price_bdt ?? raw.amount_bdt ?? raw.price_bdt ?? null,
    package_name: String(rawMeta.package_name || raw.package_name || '').trim(),
    method: String(rawMeta.method || raw.method || '').trim(),
    reason: String(rawMeta.reason || raw.reason || '').trim(),
    vip_days: rawMeta.vip_days ?? raw.vip_days ?? null,
  };

  const isRead = Boolean(raw.is_read ?? raw.read ?? raw.read_at);
  const createdAt = raw.created_at || raw.timestamp || raw.createdAt || raw.sent_at || null;

  return {
    ...raw,
    id,
    category: categoryKey,
    badgeLabel: String(raw.badge || catMeta.label).trim(),
    catMeta,
    title,
    preview,
    body: body || preview,
    is_read: isRead,
    created_at: createdAt,
    ms: toMillis(createdAt),
    meta,
    action: normalizeAction(raw),
  };
}

function formatShortNotifDate(value) {
  const ms = toMillis(value);
  if (!ms) return '';
  try {
    const d = new Date(ms);
    const now = new Date();
    const isToday =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    if (isToday) {
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    if (d.getFullYear() === now.getFullYear()) {
      return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
    }
    return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return '';
  }
}

export function renderNotificationsBell() {
  const btn = document.getElementById('header-notifications-btn');
  const dot = document.getElementById('header-notifications-dot');
  const list = Array.isArray(appState.notifications) ? appState.notifications : [];
  const computedUnread = list.filter((n) => !n.is_read).length;
  const unread = list.length > 0 ? computedUnread : Number(appState.unreadNotificationsCount || 0);

  if (dot) {
    dot.hidden = unread <= 0;
  }
  if (btn) {
    btn.setAttribute(
      'aria-label',
      unread > 0 ? `Notifications (${unread} unread)` : 'Notifications'
    );
  }
}

export function renderNotificationsList() {
  const container = document.getElementById('notifications-list-container');
  if (!container) return;

  const list = Array.isArray(appState.notifications) ? appState.notifications : [];

  if (isLoadingNotifications && list.length === 0) {
    container.innerHTML = `
      <div class="loading-stack" style="padding: 18px">
        <div class="skeleton-bar w-75 shimmer"></div>
        <div class="skeleton-bar w-45 shimmer"></div>
        <div class="skeleton-bar w-75 shimmer"></div>
      </div>
    `;
    return;
  }

  if (notificationsErrorMsg && list.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <p class="state-title">Could not load notifications</p>
        <p class="state-desc">${escapeHtml(notificationsErrorMsg)}</p>
        <button type="button" id="notif-retry-btn" class="btn-tonal btn-sm">Retry</button>
      </div>
    `;
    container.querySelector('#notif-retry-btn')?.addEventListener('click', () => {
      void syncNotificationsFromBrain();
    });
    return;
  }

  if (list.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
            <path d="M13.73 21a2 2 0 0 1-3.46 0" />
          </svg>
        </div>
        <p class="state-title">No notifications yet</p>
        <p class="state-desc">
          Admin broadcasts, coin/VIP order updates, and account alerts will appear here.
        </p>
      </div>
    `;
    return;
  }

  const listWrap = document.createElement('div');
  listWrap.className = 'notif-list';

  list.forEach((item) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = `notif-row${item.is_read ? ' is-read' : ' is-unread'}`;

    const shortDate = formatShortNotifDate(item.created_at);

    row.innerHTML = `
      <span class="notif-row-icon ${item.catMeta.cls}" aria-hidden="true">
        ${item.catMeta.icon}
      </span>
      <div class="notif-row-content">
        <div class="notif-row-top">
          <span class="notif-row-title-wrap">
            ${!item.is_read ? '<span class="notif-unread-pip" aria-hidden="true"></span>' : ''}
            <span class="notif-row-title">${escapeHtml(item.title)}</span>
          </span>
          <span class="notif-row-date tabular-nums">${escapeHtml(shortDate)}</span>
        </div>
        <p class="notif-row-preview">${escapeHtml(item.preview)}</p>
      </div>
    `;

    row.addEventListener('click', () => {
      void openNotificationDetail(item.id);
    });

    listWrap.appendChild(row);
  });

  container.innerHTML = '';
  container.appendChild(listWrap);
}

export function renderNotificationDetail() {
  const card = document.getElementById('notif-detail-card');
  if (!card) return;

  const list = Array.isArray(appState.notifications) ? appState.notifications : [];
  const item = list.find((n) => n.id === appState.selectedNotificationId);

  if (!item) {
    navigateTo('notifications');
    return;
  }

  const metaItems = [];
  if (item.meta.package_name) {
    metaItems.push({ label: 'Package', value: item.meta.package_name });
  }
  if (item.meta.coins !== null && item.meta.coins !== '' && !Number.isNaN(Number(item.meta.coins))) {
    metaItems.push({ label: 'Coins', value: `${Number(item.meta.coins).toLocaleString()} Coins` });
  }
  if (
    item.meta.vip_days !== null &&
    item.meta.vip_days !== '' &&
    !Number.isNaN(Number(item.meta.vip_days))
  ) {
    metaItems.push({ label: 'VIP Duration', value: `${Number(item.meta.vip_days)} Days` });
  }
  if (
    item.meta.amount_bdt !== null &&
    item.meta.amount_bdt !== '' &&
    !Number.isNaN(Number(item.meta.amount_bdt))
  ) {
    metaItems.push({ label: 'Amount', value: `৳${Number(item.meta.amount_bdt)}` });
  }
  if (item.meta.method) {
    metaItems.push({ label: 'Payment Method', value: item.meta.method });
  }
  if (item.meta.trx_id) {
    metaItems.push({ label: 'Transaction ID (TrxID)', value: item.meta.trx_id, copyable: true });
  }
  if (item.meta.reason) {
    metaItems.push({ label: 'Reason', value: item.meta.reason });
  }

  const fullDate = formatDateTime(item.created_at);

  card.innerHTML = `
    <div class="notif-detail-head">
      <div class="notif-detail-meta-bar">
        <span class="notif-cat-badge ${item.catMeta.cls}">${escapeHtml(item.badgeLabel)}</span>
        <span class="notif-detail-time tabular-nums">${escapeHtml(fullDate)}</span>
      </div>
      <h2 class="notif-detail-title">${escapeHtml(item.title)}</h2>
    </div>
    <div class="notif-detail-body allow-copy">${escapeHtml(item.body)}</div>
  `;

  if (metaItems.length > 0) {
    const kvList = document.createElement('div');
    kvList.className = 'notif-detail-kv-list';
    metaItems.forEach((m) => {
      const row = document.createElement('div');
      row.className = 'notif-detail-kv-row';
      row.innerHTML = `
        <span class="notif-kv-label">${escapeHtml(m.label)}</span>
        <strong class="notif-kv-value${m.copyable ? ' mono-code allow-copy' : ''}">${escapeHtml(
          m.value
        )}</strong>
      `;
      if (m.copyable) {
        row.style.cursor = 'pointer';
        row.title = 'Tap to copy';
        row.addEventListener('click', async () => {
          const ok = await copyText(m.value);
          showToast(ok ? 'Copied!' : 'Could not copy.', !ok);
        });
      }
      kvList.appendChild(row);
    });
    card.appendChild(kvList);
  }

  if (item.action) {
    const actionsWrap = document.createElement('div');
    actionsWrap.className = 'notif-detail-actions';

    if (item.action.type === 'nav') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-primary';
      btn.textContent = item.action.label;
      btn.addEventListener('click', () => {
        navigateTo(item.action.target);
      });
      actionsWrap.appendChild(btn);
    } else if (item.action.type === 'url') {
      const link = document.createElement('a');
      link.href = item.action.target;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.className = 'btn-primary';
      link.textContent = item.action.label;
      actionsWrap.appendChild(link);
    }

    card.appendChild(actionsWrap);
  }
}

export async function openNotificationDetail(notificationId) {
  const targetId = String(notificationId || '').trim();
  if (!targetId) return;

  const list = Array.isArray(appState.notifications) ? appState.notifications : [];
  const targetItem = list.find((n) => n.id === targetId);
  if (!targetItem) return;

  const wasUnread = !targetItem.is_read;

  appState.selectedNotificationId = targetId;
  appState.notifications = list.map((n) =>
    n.id === targetId ? { ...n, is_read: true } : n
  );
  appState.unreadNotificationsCount = appState.notifications.filter((n) => !n.is_read).length;

  renderNotificationsBell();
  renderNotificationsList();
  navigateTo('notification-detail');

  if (wasUnread) {
    const uid = getEffectiveUid();
    if (uid) {
      try {
        const res = await markNotificationRead(uid, targetId);
        if (typeof res?.unread_count === 'number') {
          appState.unreadNotificationsCount = Math.max(0, res.unread_count);
          renderNotificationsBell();
        }
      } catch {
        // keep optimistic read state cleanly in session
      }
    }
  }
}

export async function syncNotificationsFromBrain({ silent = false } = {}) {
  const uid = getEffectiveUid();
  if (!uid || appState.needsOnboarding) {
    appState.notifications = [];
    appState.unreadNotificationsCount = 0;
    renderNotificationsBell();
    renderNotificationsList();
    return [];
  }

  if (!silent) {
    isLoadingNotifications = true;
    notificationsErrorMsg = '';
    if (appState.currentModule === 'notifications') {
      renderNotificationsList();
    }
  }

  try {
    const res = await fetchNotifications(uid);
    const rawList = Array.isArray(res)
      ? res
      : res?.notifications || res?.items || res?.data || [];
    const normalized = rawList
      .map((item, idx) => normalizeNotification(item, idx))
      .sort((a, b) => (b.ms || 0) - (a.ms || 0));

    appState.notifications = normalized;
    appState.unreadNotificationsCount =
      typeof res?.unread_count === 'number'
        ? Math.max(0, res.unread_count)
        : normalized.filter((n) => !n.is_read).length;
    notificationsErrorMsg = '';
  } catch (err) {
    if (err?.status === 404) {
      appState.notifications = [];
      appState.unreadNotificationsCount = 0;
      notificationsErrorMsg = '';
    } else if (!silent) {
      notificationsErrorMsg = err?.message || 'Unable to load notifications.';
    }
  } finally {
    isLoadingNotifications = false;
  }

  renderNotificationsBell();
  if (appState.currentModule === 'notifications') {
    renderNotificationsList();
  }
  return appState.notifications;
}

export function initNotifications() {
  document.getElementById('header-notifications-btn')?.addEventListener('click', () => {
    navigateTo('notifications');
  });

  document.getElementById('notif-detail-back-btn')?.addEventListener('click', () => {
    navigateTo('notifications');
  });

  renderNotificationsBell();
  renderNotificationsList();
}
