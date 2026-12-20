import {
  appState,
  getEffectiveUid,
  getInitial,
  isAdminSession,
  isDefaultPlaceholderName,
  formatDateTime,
  openModal,
  closeModal,
  showToast,
} from './config.js';
import {
  fetchAdminOverview,
  resolveAdminOrder,
  adjustAdminUserCoins,
  toggleAdminUserBan,
  toggleAdminUserVip,
  updateAdminSettings,
  saveAdminPackage,
  saveAdminStoreNumbers,
  cleanupUnnamedUsers,
  saveAdminAdsConfig,
} from './api.js';
import { loadAdConfig } from './adsgram.js';

function isAdminAuthorized() {
  return isAdminSession(appState.session);
}

function createSvgIcon(pathD) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('svg-icon-sm');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', pathD);
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.appendChild(path);
  return svg;
}

function renderAdminOrders() {
  const container = document.getElementById('admin-orders-list');
  if (!container) return;
  container.innerHTML = '';

  const orders = Array.isArray(appState.adminState.orders) ? appState.adminState.orders : [];
  if (orders.length === 0) {
    const p = document.createElement('p');
    p.className = 'panel-subtitle';
    p.textContent = 'No pending store orders.';
    container.appendChild(p);
    return;
  }

  orders.forEach((order) => {
    const row = document.createElement('div');
    row.className = 'admin-order-row';

    const meta = document.createElement('div');
    meta.className = 'admin-order-meta';

    const title = document.createElement('strong');
    title.textContent = `${order.package_label || order.package_name || order.package_id || 'Package'} · ${order.method || 'bKash/Nagad'}`;

    const sub = document.createElement('span');
    sub.className = 'mono-code allow-copy';
    sub.textContent = `UID: ${order.user_id || order.uid || '—'} · TrxID: ${order.trx_id || '—'} · ${order.status || 'pending'}`;

    meta.append(title, sub);
    row.appendChild(meta);

    if (String(order.status || 'pending').toLowerCase() === 'pending') {
      const btns = document.createElement('div');
      btns.className = 'admin-order-actions';

      const approveBtn = document.createElement('button');
      approveBtn.type = 'button';
      approveBtn.className = 'btn-tonal btn-sm';
      approveBtn.textContent = 'Approve';
      approveBtn.addEventListener('click', () => handleOrderDecision(order.id, 'approve', approveBtn));

      const rejectBtn = document.createElement('button');
      rejectBtn.type = 'button';
      rejectBtn.className = 'btn-danger btn-sm';
      rejectBtn.textContent = 'Reject';
      rejectBtn.addEventListener('click', () => handleOrderDecision(order.id, 'reject', rejectBtn));

      btns.append(approveBtn, rejectBtn);
      row.appendChild(btns);
    }

    container.appendChild(row);
  });
}

async function handleOrderDecision(orderId, decision, btn) {
  if (!isAdminAuthorized() || !orderId) return;
  btn.disabled = true;
  try {
    await resolveAdminOrder(getEffectiveUid(), orderId, decision);
    showToast(`Order ${decision === 'approve' ? 'approved' : 'rejected'}.`);
    await loadAdminCenter();
  } catch (err) {
    btn.disabled = false;
    showToast(err.message || 'Could not resolve order.', true);
  }
}

export function renderAdminUsers() {
  if (!isAdminAuthorized()) return;

  const grid = document.getElementById('admin-users-grid');
  if (!grid) return;

  if (appState.adminLoading) {
    grid.innerHTML =
      '<div class="console-card skeleton-pack"><div class="skeleton-bar w-75 shimmer"></div><div class="skeleton-bar w-45 shimmer"></div></div>';
    return;
  }

  const queryText = (document.getElementById('admin-user-search')?.value || '').trim().toLowerCase();
  const hideUnnamed = Boolean(document.getElementById('admin-filter-unnamed')?.checked);
  const users = Array.isArray(appState.adminState.users) ? appState.adminState.users : [];
  const filtered = users.filter((u) => {
    if (hideUnnamed && isDefaultPlaceholderName(u.name) && !u.username) {
      return false;
    }
    if (!queryText) return true;
    const hay = `${u.name || ''} ${u.username || ''} ${u.telegram_uid || ''} ${u.uid || ''} ${u.web_uid || ''}`.toLowerCase();
    return hay.includes(queryText);
  });

  grid.innerHTML = '';

  if (filtered.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'panel-subtitle';
    empty.textContent = queryText ? 'No users match your search.' : 'No user records returned.';
    grid.appendChild(empty);
    return;
  }

  filtered.forEach((user) => {
    const targetUid = String(user.uid || user.telegram_uid || user.web_uid || user.id || '');
    const card = document.createElement('div');
    card.className = 'admin-user-card';

    const top = document.createElement('div');
    top.className = 'admin-user-head';

    const avatar = document.createElement('div');
    avatar.className = 'avatar-sm';
    avatar.textContent = getInitial(user.name || user.username || targetUid);

    const identity = document.createElement('div');
    identity.className = 'admin-user-meta';

    const nameEl = document.createElement('strong');
    nameEl.className = 'admin-user-name';
    nameEl.textContent = user.name || user.username || `User ${targetUid.slice(-4)}`;

    const uidEl = document.createElement('span');
    uidEl.className = 'mono-code allow-copy';
    uidEl.textContent = targetUid;

    identity.append(nameEl, uidEl);
    top.append(avatar, identity);

    const stats = document.createElement('div');
    stats.className = 'admin-user-stats';
    stats.textContent = `${typeof user.coins === 'number' ? user.coins : 0} Coins · ${user.is_vip ? 'VIP' : 'Standard'} · ${user.banned ? 'Banned' : 'Active'}`;

    const toolbar = document.createElement('div');
    toolbar.className = 'admin-icon-toolbar';

    const coinsBtn = document.createElement('button');
    coinsBtn.type = 'button';
    coinsBtn.className = 'svg-action-btn';
    coinsBtn.title = 'Adjust Coins';
    coinsBtn.setAttribute('aria-label', 'Adjust Coins');
    coinsBtn.appendChild(createSvgIcon('M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm0 5v10m-3-7h6'));
    coinsBtn.addEventListener('click', () => openAdminCoinModal(user));

    const banBtn = document.createElement('button');
    banBtn.type = 'button';
    banBtn.className = `svg-action-btn${user.banned ? ' is-danger' : ''}`;
    banBtn.title = user.banned ? 'Unban User' : 'Ban User';
    banBtn.setAttribute('aria-label', user.banned ? 'Unban User' : 'Ban User');
    banBtn.appendChild(createSvgIcon('M18.36 5.64a9 9 0 1 1-12.73 0M12 2v10'));
    banBtn.addEventListener('click', () => handleToggleBan(targetUid, !user.banned, banBtn));

    const vipBtn = document.createElement('button');
    vipBtn.type = 'button';
    vipBtn.className = `svg-action-btn${user.is_vip ? ' is-vip' : ''}`;
    vipBtn.title = user.is_vip ? 'Revoke VIP' : 'Grant VIP';
    vipBtn.setAttribute('aria-label', user.is_vip ? 'Revoke VIP' : 'Grant VIP');
    vipBtn.appendChild(createSvgIcon('M12 2l3.09 6.26L22 9.27l-5 4.87L18.18 21 12 17.77 5.82 21 7 14.14l-5-4.87 6.91-1.01L12 2z'));
    vipBtn.addEventListener('click', () => handleToggleVip(targetUid, !user.is_vip, vipBtn));

    const infoBtn = document.createElement('button');
    infoBtn.type = 'button';
    infoBtn.className = 'svg-action-btn';
    infoBtn.title = 'Inspect User';
    infoBtn.setAttribute('aria-label', 'Inspect User');
    infoBtn.appendChild(createSvgIcon('M12 16v-4m0-4h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z'));
    infoBtn.addEventListener('click', () => openAdminInfoModal(user));

    toolbar.append(coinsBtn, banBtn, vipBtn, infoBtn);
    card.append(top, stats, toolbar);
    grid.appendChild(card);
  });
}

function openAdminCoinModal(user) {
  appState.adminCoinTarget = user;
  appState.adminCoinMode = 'add';
  const targetLabel = document.getElementById('admin-coin-target-label');
  const amountInput = document.getElementById('admin-coin-amount');
  const errEl = document.getElementById('admin-coin-error');
  if (targetLabel) {
    const uid = user.uid || user.telegram_uid || user.web_uid || '';
    targetLabel.textContent = `${user.name || 'User'} (${uid}) — Current: ${user.coins ?? 0} Coins`;
  }
  if (amountInput) amountInput.value = '';
  if (errEl) {
    errEl.textContent = '';
    errEl.hidden = true;
  }
  document.querySelectorAll('[data-coin-mode]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.getAttribute('data-coin-mode') === 'add');
  });
  openModal('modal-admin-coins');
  window.setTimeout(() => amountInput?.focus(), 60);
}

function openAdminInfoModal(user) {
  const listEl = document.getElementById('admin-info-rows');
  if (!listEl) return;
  listEl.innerHTML = '';

  const rows = [
    ['Name', user.name || '—'],
    ['Username', user.username ? `@${String(user.username).replace(/^@+/, '')}` : '—'],
    ['UID', user.uid || user.telegram_uid || user.web_uid || '—'],
    ['Coins', String(user.coins ?? 0)],
    ['VIP', user.is_vip ? 'Active' : 'Standard'],
    ['Messages', String(user.message_count ?? 0)],
    ['Status', user.banned ? 'Banned' : 'Active'],
    ['Joined', formatDateTime(user.created_at || user.createdAt) || '—'],
  ];

  rows.forEach(([k, v]) => {
    const row = document.createElement('div');
    row.className = 'meta-row';
    const label = document.createElement('span');
    label.textContent = k;
    const val = document.createElement('code');
    val.className = 'allow-copy mono-code';
    val.textContent = v;
    row.append(label, val);
    listEl.appendChild(row);
  });

  openModal('modal-admin-info');
}

async function handleToggleBan(uid, nextBanned, btn) {
  if (!isAdminAuthorized() || !uid) return;
  btn.disabled = true;
  try {
    await toggleAdminUserBan(getEffectiveUid(), uid, nextBanned);
    showToast(nextBanned ? 'User banned.' : 'User unbanned.');
    await loadAdminCenter();
  } catch (err) {
    btn.disabled = false;
    showToast(err.message || 'Failed to update ban state.', true);
  }
}

async function handleToggleVip(uid, nextVip, btn) {
  if (!isAdminAuthorized() || !uid) return;
  btn.disabled = true;
  try {
    await toggleAdminUserVip(getEffectiveUid(), uid, nextVip);
    showToast(nextVip ? 'VIP status granted.' : 'VIP status revoked.');
    await loadAdminCenter();
  } catch (err) {
    btn.disabled = false;
    showToast(err.message || 'Failed to update VIP status.', true);
  }
}

async function handleAdminCoinSubmit(e) {
  e.preventDefault();
  if (!isAdminAuthorized() || !appState.adminCoinTarget) return;

  const amountEl = document.getElementById('admin-coin-amount');
  const errEl = document.getElementById('admin-coin-error');
  const submitBtn = document.getElementById('admin-coin-submit-btn');
  const raw = Number(amountEl?.value || 0);

  if (errEl) errEl.hidden = true;
  if (!Number.isFinite(raw) || raw <= 0) {
    if (errEl) {
      errEl.textContent = 'Enter a positive coin amount.';
      errEl.hidden = false;
    }
    return;
  }

  const delta = appState.adminCoinMode === 'deduct' ? -Math.floor(raw) : Math.floor(raw);
  const targetUid = String(
    appState.adminCoinTarget.uid ||
      appState.adminCoinTarget.telegram_uid ||
      appState.adminCoinTarget.web_uid ||
      appState.adminCoinTarget.id
  );

  if (submitBtn) submitBtn.disabled = true;
  try {
    await adjustAdminUserCoins(getEffectiveUid(), targetUid, delta);
    closeModal('modal-admin-coins');
    showToast(`Adjusted ${delta > 0 ? `+${delta}` : delta} Coins.`);
    await loadAdminCenter();
  } catch (err) {
    if (errEl) {
      errEl.textContent = err.message || 'Could not adjust coins.';
      errEl.hidden = false;
    }
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

export async function loadAdminCenter() {
  if (!isAdminAuthorized()) return;

  appState.adminLoading = true;
  renderAdminUsers();

  try {
    const res = await fetchAdminOverview(getEffectiveUid());
    appState.adminState = {
      maintenance: Boolean(res.settings?.maintenance),
      ads: typeof res.settings?.ads === 'boolean' ? res.settings.ads : true,
      adsConfig: res.ads_config || null,
      users: Array.isArray(res.users) ? res.users : [],
      orders: Array.isArray(res.orders) ? res.orders : [],
    };

    const maintToggle = document.getElementById('admin-toggle-maintenance');
    const adsToggle = document.getElementById('admin-toggle-ads');
    const bkashInput = document.getElementById('admin-bkash-input');
    const nagadInput = document.getElementById('admin-nagad-input');

    if (maintToggle) maintToggle.checked = appState.adminState.maintenance;
    if (adsToggle) adsToggle.checked = appState.adminState.ads;
    if (bkashInput && appState.paymentNumbers?.bkash) bkashInput.value = appState.paymentNumbers.bkash;
    if (nagadInput && appState.paymentNumbers?.nagad) nagadInput.value = appState.paymentNumbers.nagad;

    const adsCfg = res.ads_config || {};
    const agActive = document.getElementById('admin-adsgram-active');
    const agRewardBlock = document.getElementById('admin-adsgram-reward-block');
    const agPostBlock = document.getElementById('admin-adsgram-post-block');
    const agRewardCoins = document.getElementById('admin-adsgram-reward-coins');
    const agCooldown = document.getElementById('admin-adsgram-cooldown');
    const agLang = document.getElementById('admin-adsgram-language');

    if (agActive) agActive.checked = adsCfg.is_active !== false;
    if (agRewardBlock) agRewardBlock.value = String(adsCfg.tma_reward_block_id || '66582');
    if (agPostBlock) agPostBlock.value = String(adsCfg.post_ad_block_id || '66368');
    if (agRewardCoins) agRewardCoins.value = String(adsCfg.reward_coins ?? 15);
    if (agCooldown) agCooldown.value = String(adsCfg.cooldown_minutes ?? 20);
    if (agLang) agLang.value = String(adsCfg.language || 'bn');

    appState.adminLoading = false;
    renderAdminOrders();
    renderAdminUsers();
  } catch (err) {
    appState.adminLoading = false;
    renderAdminUsers();
    showToast(err.message || 'Could not load Master Admin Panel.', true);
  }
}

async function handleSaveStoreNumbers(e) {
  e.preventDefault();
  if (!isAdminAuthorized()) return;
  const bkash = document.getElementById('admin-bkash-input')?.value.trim() || '';
  const nagad = document.getElementById('admin-nagad-input')?.value.trim() || '';
  const btn = document.getElementById('admin-save-numbers-btn');
  if (!bkash && !nagad) {
    showToast('Enter at least one bKash or Nagad number.', true);
    return;
  }
  if (btn) btn.disabled = true;
  try {
    await saveAdminStoreNumbers(getEffectiveUid(), { bkash, nagad });
    appState.paymentNumbers = { bkash, nagad };
    showToast('Payment numbers saved.');
  } catch (err) {
    showToast(err.message || 'Could not save payment numbers on server.', true);
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function handlePublishPackage(e) {
  e.preventDefault();
  if (!isAdminAuthorized()) return;
  const id = document.getElementById('admin-pkg-id')?.value.trim().replace(/[^a-zA-Z0-9_-]/g, '') || '';
  const type = document.getElementById('admin-pkg-type')?.value === 'vip' ? 'vip' : 'coins';
  const name = document.getElementById('admin-pkg-name')?.value.trim() || '';
  const val = Number(document.getElementById('admin-pkg-value')?.value || 0);
  const priceBdt = Number(document.getElementById('admin-pkg-price')?.value || 0);
  const description = document.getElementById('admin-pkg-desc')?.value.trim() || '';
  const btn = document.getElementById('admin-save-pkg-btn');

  if (!id || !name || !Number.isFinite(val) || val <= 0 || !Number.isFinite(priceBdt) || priceBdt < 0) {
    showToast('Fill in Package ID, Title, Coins/Days, and Price (BDT).', true);
    return;
  }

  const pkg = {
    id,
    name,
    type,
    coins: type === 'coins' ? Math.floor(val) : 0,
    days: type === 'vip' ? Math.floor(val) : 0,
    price_bdt: Math.floor(priceBdt),
    description,
    active: true,
    sort_order: appState.storePackages.length + 1,
  };

  if (btn) btn.disabled = true;
  try {
    await saveAdminPackage(getEffectiveUid(), pkg);
    document.getElementById('admin-package-form')?.reset();
    showToast(`Published package "${name}".`);
  } catch (err) {
    showToast(err.message || 'Could not publish package to server.', true);
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function handleCleanupUnnamed() {
  if (!isAdminAuthorized()) return;
  const btn = document.getElementById('admin-cleanup-unnamed-btn');
  if (btn) btn.disabled = true;
  try {
    const res = await cleanupUnnamedUsers(getEffectiveUid());
    const count = Number(res.deleted_count ?? res.deleted ?? 0);
    showToast(`Removed ${count} unnamed Mesgly Web account(s).`);
    await loadAdminCenter();
  } catch (err) {
    showToast(err.message || 'Cleanup endpoint unavailable on server.', true);
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function handleSaveAdsgramConfig(e) {
  e.preventDefault();
  if (!isAdminAuthorized()) return;

  const isActive = Boolean(document.getElementById('admin-adsgram-active')?.checked);
  const tmaRewardBlockId =
    document.getElementById('admin-adsgram-reward-block')?.value.trim() || '66582';
  const postAdBlockId =
    document.getElementById('admin-adsgram-post-block')?.value.trim() || '66368';
  const rewardCoins = Number(document.getElementById('admin-adsgram-reward-coins')?.value || 15);
  const cooldownMinutes = Number(document.getElementById('admin-adsgram-cooldown')?.value ?? 20);
  const language = document.getElementById('admin-adsgram-language')?.value.trim() || 'bn';
  const btn = document.getElementById('admin-save-adsgram-btn');

  if (!tmaRewardBlockId || !Number.isFinite(rewardCoins) || rewardCoins < 1 || !Number.isFinite(cooldownMinutes) || cooldownMinutes < 0) {
    showToast('Enter valid AdsGram Block ID, reward coins (>= 1), and cooldown (>= 0).', true);
    return;
  }

  const payload = {
    is_active: isActive,
    tma_reward_block_id: tmaRewardBlockId,
    post_ad_block_id: postAdBlockId,
    reward_coins: Math.floor(rewardCoins),
    cooldown_minutes: Math.floor(cooldownMinutes),
    language,
  };

  if (btn) btn.disabled = true;
  try {
    await saveAdminAdsConfig(getEffectiveUid(), payload);
    appState.adminState.adsConfig = payload;
    showToast('AdsGram configuration saved!');
    loadAdConfig();
  } catch (err) {
    showToast(err.message || 'Could not save AdsGram configuration.', true);
  } finally {
    if (btn) btn.disabled = false;
  }
}

export function initAdmin() {
  document.getElementById('admin-user-search')?.addEventListener('input', renderAdminUsers);
  document.getElementById('admin-filter-unnamed')?.addEventListener('change', renderAdminUsers);
  document.getElementById('admin-cleanup-unnamed-btn')?.addEventListener('click', handleCleanupUnnamed);
  document.getElementById('admin-store-numbers-form')?.addEventListener('submit', handleSaveStoreNumbers);
  document.getElementById('admin-package-form')?.addEventListener('submit', handlePublishPackage);
  document.getElementById('admin-adsgram-form')?.addEventListener('submit', handleSaveAdsgramConfig);

  document.getElementById('admin-toggle-maintenance')?.addEventListener('change', async (e) => {
    if (!isAdminAuthorized()) return;
    try {
      await updateAdminSettings(getEffectiveUid(), { maintenance: Boolean(e.target.checked) });
      showToast(`Maintenance mode ${e.target.checked ? 'enabled' : 'disabled'}.`);
    } catch (err) {
      e.target.checked = !e.target.checked;
      showToast(err.message || 'Could not update maintenance setting.', true);
    }
  });

  document.getElementById('admin-toggle-ads')?.addEventListener('change', async (e) => {
    if (!isAdminAuthorized()) return;
    try {
      await updateAdminSettings(getEffectiveUid(), { ads: Boolean(e.target.checked) });
      showToast(`Ads ${e.target.checked ? 'enabled' : 'disabled'}.`);
    } catch (err) {
      e.target.checked = !e.target.checked;
      showToast(err.message || 'Could not update ads setting.', true);
    }
  });

  document.querySelectorAll('[data-coin-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appState.adminCoinMode = btn.getAttribute('data-coin-mode') || 'add';
      document.querySelectorAll('[data-coin-mode]').forEach((el) => {
        el.classList.toggle('is-active', el === btn);
      });
    });
  });

  document.getElementById('admin-coin-form')?.addEventListener('submit', handleAdminCoinSubmit);
}
