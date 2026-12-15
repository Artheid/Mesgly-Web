import {
  appState,
  apiRequest,
  saveSession,
  notifyStateChange,
  getEffectiveUid,
  openModal,
  closeModal,
  showToast,
} from './config.js';

function createSvgActionIcon(type) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');

  if (type === 'coins') {
    const c = document.createElementNS(ns, 'circle');
    c.setAttribute('cx', '12');
    c.setAttribute('cy', '12');
    c.setAttribute('r', '9');
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', 'M14.5 9.5a2.5 2.5 0 0 0-5 0c0 2 5 1.5 5 3.5a2.5 2.5 0 0 1-5 0M12 6.5v11');
    svg.append(c, p);
  } else if (type === 'ban') {
    const c = document.createElementNS(ns, 'circle');
    c.setAttribute('cx', '12');
    c.setAttribute('cy', '12');
    c.setAttribute('r', '9');
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', 'M5.6 5.6l12.8 12.8');
    svg.append(c, p);
  } else if (type === 'vip') {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', 'M3 18h18l-1.5-10-4.5 4-3-6-3 6-4.5-4L3 18z');
    svg.appendChild(p);
  } else {
    const c = document.createElementNS(ns, 'circle');
    c.setAttribute('cx', '11');
    c.setAttribute('cy', '11');
    c.setAttribute('r', '7');
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', 'M21 21l-4.35-4.35');
    svg.append(c, p);
  }

  return svg;
}

function attachLongPressTooltip(button, onClickAction) {
  let holdTimer = null;
  let tooltipShown = false;

  const showTip = () => {
    tooltipShown = true;
    button.classList.add('show-tooltip');
  };

  const hideTip = () => {
    if (holdTimer) {
      window.clearTimeout(holdTimer);
      holdTimer = null;
    }
    button.classList.remove('show-tooltip');
  };

  button.addEventListener('pointerdown', () => {
    tooltipShown = false;
    holdTimer = window.setTimeout(showTip, 320);
  });

  button.addEventListener('pointerup', () => {
    window.setTimeout(hideTip, tooltipShown ? 900 : 0);
  });

  button.addEventListener('pointerleave', hideTip);
  button.addEventListener('pointercancel', hideTip);

  button.addEventListener('click', (e) => {
    if (tooltipShown) {
      e.preventDefault();
      tooltipShown = false;
      return;
    }
    onClickAction();
  });
}

export async function loadAdminCenter() {
  if (!appState.session?.is_admin) return;

  try {
    const res = await apiRequest('/api/admin/overview', { method: 'GET' });
    if (typeof res.maintenance === 'boolean') appState.adminState.maintenance = res.maintenance;
    if (typeof res.ads === 'boolean') appState.adminState.ads = res.ads;
    if (Array.isArray(res.users)) appState.adminState.users = res.users;
    if (Array.isArray(res.orders)) appState.adminState.orders = res.orders;
  } catch {
    // Retain current admin state if offline
  }

  document.getElementById('switch-maintenance').checked = appState.adminState.maintenance;
  document.getElementById('switch-ads').checked = appState.adminState.ads;
  document.getElementById('maintenance-banner-text').hidden = !appState.adminState.maintenance;

  renderAdminOrders();
  renderAdminUsers();
}

function renderAdminOrders() {
  const list = document.getElementById('admin-orders-list');
  if (!list) return;
  list.innerHTML = '';

  const pending = appState.adminState.orders.filter(
    (o) => !o.status || o.status === 'Pending' || o.status === 'Pending Approval'
  );

  if (pending.length === 0) {
    const p = document.createElement('p');
    p.className = 'panel-subtitle';
    p.textContent = 'No pending payment orders in queue.';
    list.appendChild(p);
    return;
  }

  pending.forEach((order) => {
    const row = document.createElement('div');
    row.className = 'admin-order-row';

    const info = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = `${order.packName} · ${order.priceBdt} BDT`;
    const sub = document.createElement('span');
    sub.className = 'panel-subtitle';
    sub.textContent = `UID: ${order.uid} · TrxID: `;
    const code = document.createElement('code');
    code.className = 'allow-copy mono-code';
    code.textContent = order.trxId;
    sub.appendChild(code);
    info.append(title, document.createElement('br'), sub);

    const actions = document.createElement('div');
    actions.className = 'admin-order-actions';

    const approveBtn = document.createElement('button');
    approveBtn.type = 'button';
    approveBtn.className = 'btn-tonal btn-sm';
    approveBtn.textContent = 'Approve';
    approveBtn.addEventListener('click', () => resolveOrder(order.id, 'Approved'));

    const rejectBtn = document.createElement('button');
    rejectBtn.type = 'button';
    rejectBtn.className = 'btn-danger btn-sm';
    rejectBtn.textContent = 'Reject';
    rejectBtn.addEventListener('click', () => resolveOrder(order.id, 'Rejected'));

    actions.append(approveBtn, rejectBtn);
    row.append(info, actions);
    list.appendChild(row);
  });
}

async function resolveOrder(orderId, decision) {
  try {
    await apiRequest('/api/admin/orders/resolve', {
      method: 'POST',
      body: JSON.stringify({ orderId, decision }),
    });
  } catch {
    // Optimistic state update
  }
  const order = appState.adminState.orders.find((o) => o.id === orderId);
  if (order) order.status = decision;
  renderAdminOrders();
  showToast(`Order ${decision}.`);
}

export function renderAdminUsers() {
  const grid = document.getElementById('admin-users-grid');
  const countEl = document.getElementById('admin-user-count');
  const searchEl = document.getElementById('admin-user-search');
  const clearBtn = document.getElementById('admin-search-clear');
  const rawQuery = searchEl?.value || '';
  const query = rawQuery.trim().toLowerCase();
  if (clearBtn) clearBtn.hidden = rawQuery.length === 0;
  if (!grid) return;

  grid.innerHTML = '';

  const users = appState.adminState.users.filter((u) => {
    if (!query) return true;
    return (
      String(u.uid || u.id || '').toLowerCase().includes(query) ||
      String(u.name || '').toLowerCase().includes(query) ||
      String(u.username || '').toLowerCase().includes(query)
    );
  });

  if (countEl) countEl.textContent = `Showing ${users.length} users (unlimited grid)`;

  if (users.length === 0) {
    const p = document.createElement('p');
    p.className = 'panel-subtitle';
    p.textContent = 'No users matched your search filter.';
    grid.appendChild(p);
    return;
  }

  users.forEach((user) => {
    const card = document.createElement('div');
    card.className = `admin-user-card${user.is_banned ? ' is-banned' : ''}`;

    const idBox = document.createElement('div');
    idBox.className = 'admin-user-id';
    const name = document.createElement('strong');
    name.textContent = `${user.name || 'User'}${user.is_vip ? ' [VIP]' : ''}`;
    const sub = document.createElement('span');
    sub.className = 'allow-copy';
    sub.textContent = `UID: ${user.uid || user.id}${
      user.username ? ' · @' + user.username : ''
    }`;
    idBox.append(name, sub);

    const stats = document.createElement('div');
    stats.className = 'admin-user-stats tabular-nums';
    stats.textContent = `${user.coins || 0} Coins · ${
      user.is_banned ? 'Banned' : 'Active'
    }`;

    const toolbar = document.createElement('div');
    toolbar.className = 'admin-icon-toolbar';

    const specs = [
      { key: 'coins', tip: 'Coins', handler: () => openAdminCoinModal(user) },
      {
        key: 'ban',
        tip: user.is_banned ? 'Unban' : 'Ban',
        activeClass: user.is_banned ? 'is-danger-state' : '',
        handler: () => toggleBan(user),
      },
      {
        key: 'vip',
        tip: user.is_vip ? 'Revoke VIP' : 'Grant VIP',
        activeClass: user.is_vip ? 'is-active-state' : '',
        handler: () => toggleVip(user),
      },
      { key: 'info', tip: 'Info', handler: () => openInfoModal(user) },
    ];

    specs.forEach((spec) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `svg-action-btn ${spec.activeClass || ''}`.trim();
      btn.setAttribute('aria-label', spec.tip);
      btn.appendChild(createSvgActionIcon(spec.key));

      const tip = document.createElement('span');
      tip.className = 'hold-tooltip';
      tip.textContent = spec.tip;
      btn.appendChild(tip);

      attachLongPressTooltip(btn, spec.handler);
      toolbar.appendChild(btn);
    });

    card.append(idBox, stats, toolbar);
    grid.appendChild(card);
  });
}

function openAdminCoinModal(user) {
  appState.adminCoinTarget = user;
  appState.adminCoinMode = 'add';
  document.getElementById('admin-coin-target').textContent = `${
    user.name || 'User'
  } (UID: ${user.uid || user.id}) · Current: ${user.coins || 0} Coins`;
  document.getElementById('admin-coin-input').value = '';
  document.getElementById('admin-coin-error').hidden = true;
  document.getElementById('admin-mode-add').classList.add('is-active');
  document.getElementById('admin-mode-deduct').classList.remove('is-active');
  openModal('modal-admin-coins');
}

async function handleAdminCoinConfirm(e) {
  e.preventDefault();
  const user = appState.adminCoinTarget;
  if (!user) return;
  const errEl = document.getElementById('admin-coin-error');
  const amount = Math.floor(Number(document.getElementById('admin-coin-input').value) || 0);

  if (amount <= 0) {
    errEl.textContent = 'Enter a positive integer coin amount.';
    errEl.hidden = false;
    return;
  }

  const delta = appState.adminCoinMode === 'add' ? amount : -amount;
  try {
    await apiRequest('/api/admin/coins', {
      method: 'POST',
      body: JSON.stringify({ uid: user.uid || user.id, delta }),
    });
  } catch {
    // Apply locally if offline
  }

  user.coins = Math.max(0, (user.coins || 0) + delta);
  if (String(user.uid || user.id) === String(getEffectiveUid())) {
    appState.session.coins = user.coins;
    saveSession();
    notifyStateChange();
  }
  renderAdminUsers();
  closeModal('modal-admin-coins');
  showToast(`Adjusted coins (${delta > 0 ? '+' : ''}${delta}).`);
}

async function toggleBan(user) {
  const next = !user.is_banned;
  try {
    await apiRequest('/api/admin/ban', {
      method: 'POST',
      body: JSON.stringify({ uid: user.uid || user.id, banned: next }),
    });
  } catch {
    // Optimistic state update
  }
  user.is_banned = next;
  renderAdminUsers();
  showToast(next ? 'User banned.' : 'User unbanned.');
}

async function toggleVip(user) {
  const next = !user.is_vip;
  try {
    await apiRequest('/api/admin/vip', {
      method: 'POST',
      body: JSON.stringify({ uid: user.uid || user.id, vip: next }),
    });
  } catch {
    // Optimistic state update
  }
  user.is_vip = next;
  renderAdminUsers();
  showToast(next ? 'VIP granted.' : 'VIP removed.');
}

function openInfoModal(user) {
  const body = document.getElementById('admin-info-body');
  if (!body) return;
  body.innerHTML = '';

  const rows = [
    ['Name', user.name || 'N/A'],
    ['Telegram UID', user.uid || user.id || 'N/A'],
    ['Username', user.username ? `@${user.username}` : 'None'],
    ['Coins', `${user.coins || 0} Coins`],
    ['VIP Status', user.is_vip ? 'VIP Active' : 'Standard'],
    ['Account State', user.is_banned ? 'Banned' : 'Active'],
  ];

  rows.forEach(([label, val]) => {
    const r = document.createElement('div');
    r.className = 'meta-row';
    const k = document.createElement('span');
    k.textContent = label;
    const v = document.createElement('code');
    v.className = 'allow-copy mono-code';
    v.textContent = String(val);
    r.append(k, v);
    body.appendChild(r);
  });

  openModal('modal-admin-info');
}

export function initAdmin() {
  document.getElementById('admin-refresh-btn')?.addEventListener('click', loadAdminCenter);
  document.getElementById('admin-user-search')?.addEventListener('input', renderAdminUsers);
  document.getElementById('admin-search-clear')?.addEventListener('click', () => {
    const input = document.getElementById('admin-user-search');
    if (input) {
      input.value = '';
      renderAdminUsers();
      input.focus();
    }
  });

  document.getElementById('switch-maintenance')?.addEventListener('change', async (e) => {
    appState.adminState.maintenance = e.target.checked;
    document.getElementById('maintenance-banner-text').hidden = !e.target.checked;
    try {
      await apiRequest('/api/admin/settings', {
        method: 'POST',
        body: JSON.stringify({ maintenance: e.target.checked }),
      });
    } catch {
      // Keep local switch state
    }
    showToast(`Maintenance Mode ${e.target.checked ? 'ON' : 'OFF'}`);
  });

  document.getElementById('switch-ads')?.addEventListener('change', async (e) => {
    appState.adminState.ads = e.target.checked;
    try {
      await apiRequest('/api/admin/settings', {
        method: 'POST',
        body: JSON.stringify({ ads: e.target.checked }),
      });
    } catch {
      // Keep local switch state
    }
    showToast(`Sponsor Ads ${e.target.checked ? 'ON' : 'OFF'}`);
  });

  document.getElementById('admin-mode-add')?.addEventListener('click', () => {
    appState.adminCoinMode = 'add';
    document.getElementById('admin-mode-add').classList.add('is-active');
    document.getElementById('admin-mode-deduct').classList.remove('is-active');
  });

  document.getElementById('admin-mode-deduct')?.addEventListener('click', () => {
    appState.adminCoinMode = 'deduct';
    document.getElementById('admin-mode-deduct').classList.add('is-active');
    document.getElementById('admin-mode-add').classList.remove('is-active');
  });

  document.getElementById('admin-coin-form')?.addEventListener('submit', handleAdminCoinConfirm);
}
