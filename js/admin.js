import {
  appState,
  isAdminSession,
  isDefaultPlaceholderName,
  formatDateTime,
  showToast,
  openModal,
  closeModal,
} from './config.js';
import {
  fetchAdminOverview,
  resolveAdminOrder,
  adjustAdminUserCoins,
  toggleAdminUserBan,
  updateAdminSettings,
  saveAdminStoreNumbers,
  saveAdminPackage,
  cleanupUnnamedUsers,
  deleteAdminUser,
  saveAdminAdsConfig,
} from './api.js';

let activeCoinTargetUid = '';
let activeCoinMode = 'add';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderAdminOrders() {
  const listEl = document.getElementById('admin-orders-list');
  if (!listEl) return;

  const orders = Array.isArray(appState.adminOverview.orders)
    ? appState.adminOverview.orders
    : [];

  if (orders.length === 0) {
    listEl.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
            <polyline points="22 4 12 14.01 9 11.01" />
          </svg>
        </div>
        <p class="state-title">Queue is clear</p>
        <p class="state-desc">No pending payment orders waiting for verification.</p>
      </div>
    `;
    return;
  }

  listEl.innerHTML = '';
  orders.forEach((order) => {
    const orderId = String(order.id || order.order_id || '');
    const status = String(order.status || 'pending').toLowerCase();
    const row = document.createElement('div');
    row.className = 'admin-order-row';

    row.innerHTML = `
      <div class="admin-order-meta">
        <strong>${escapeHtml(order.package_name || order.package_id || 'Pack')} — ৳${Number(
      order.price_bdt || 0
    )}</strong>
        <span class="text-xs text-muted">
          UID: ${escapeHtml(order.user_id)} • ${escapeHtml(order.method || '')} • TrxID:
          <span class="mono-code allow-copy">${escapeHtml(order.trx_id || '')}</span>${
            order.sender_phone ? ` • Sender: ${escapeHtml(order.sender_phone)}` : ''
          } • ${formatDateTime(order.created_at)}
        </span>
      </div>
      <div class="admin-order-actions">
        ${
          status === 'pending'
            ? `
          <button type="button" class="btn-primary btn-sm" data-order-act="approve">Approve</button>
          <button type="button" class="btn-danger btn-sm" data-order-act="reject">Reject</button>
        `
            : `<span class="verified-pill">${escapeHtml(status.toUpperCase())}</span>`
        }
      </div>
    `;

    row.querySelectorAll('[data-order-act]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const act = btn.getAttribute('data-order-act');
        btn.disabled = true;
        try {
          await resolveAdminOrder(orderId, act);
          showToast(`Order ${act}d!`);
          await loadAdminCenter();
        } catch (err) {
          showToast(err?.message || 'Failed to update order.', true);
          btn.disabled = false;
        }
      });
    });

    listEl.appendChild(row);
  });
}

export function renderAdminUsers() {
  const grid = document.getElementById('admin-users-grid');
  if (!grid) return;

  const searchVal = (document.getElementById('admin-user-search')?.value || '')
    .trim()
    .toLowerCase();
  const unnamedOnly = Boolean(
    document.getElementById('admin-filter-unnamed')?.checked
  );

  const users = Array.isArray(appState.adminOverview.users)
    ? appState.adminOverview.users
    : [];

  const filtered = users.filter((u) => {
    const uid = String(u.user_id || u.telegram_id || '').toLowerCase();
    const name = String(u.name || '').toLowerCase();
    const uname = String(u.username || '').toLowerCase();
    if (unnamedOnly && !isDefaultPlaceholderName(u.name)) return false;
    if (!searchVal) return true;
    return uid.includes(searchVal) || name.includes(searchVal) || uname.includes(searchVal);
  });

  if (filtered.length === 0) {
    grid.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="4" />
          </svg>
        </div>
        <p class="state-title">No users found</p>
        <p class="state-desc">Try clearing the search query or filter toggle.</p>
      </div>
    `;
    return;
  }

  grid.innerHTML = '';
  filtered.forEach((user) => {
    const uid = String(user.user_id || user.telegram_id || '');
    const isSelected = appState.adminSelectedUid === uid;
    const isBanned = Boolean(user.banned);
    const displayName = user.name || 'Unnamed User';
    const initial = displayName.charAt(0).toUpperCase() || 'U';

    const card = document.createElement('div');
    card.className = `admin-user-card${isSelected ? ' is-selected' : ''}`;

    const head = document.createElement('div');
    head.className = 'admin-user-head';
    head.innerHTML = `
      <div class="avatar-sm">${escapeHtml(initial)}</div>
      <div class="admin-user-meta">
        <strong class="admin-user-name">
          ${escapeHtml(displayName)}${user.is_vip ? ' ⭐' : ''}${isBanned ? ' 🚫' : ''}
        </strong>
        <span class="admin-user-stats">
          ID: ${escapeHtml(uid)}${
      user.username ? ` • @${escapeHtml(String(user.username).replace(/^@/, ''))}` : ''
    } • 🪙 ${Number(user.coins || 0)} • 💌 ${Number(user.total_received || 0)}
        </span>
      </div>
    `;
    card.appendChild(head);

    card.addEventListener('click', (event) => {
      if (event.target.closest('button')) return;
      appState.adminSelectedUid = isSelected ? null : uid;
      renderAdminUsers();
    });

    if (isSelected) {
      const actionsGrid = document.createElement('div');
      actionsGrid.className = 'admin-user-actions-grid';

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'admin-action-btn is-danger';
      delBtn.innerHTML = `<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg><span>Delete</span>`;
      delBtn.addEventListener('click', () => handleDeleteUser(uid, delBtn));

      const banBtn = document.createElement('button');
      banBtn.type = 'button';
      banBtn.className = 'admin-action-btn is-danger';
      banBtn.innerHTML = `<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg><span>Ban</span>`;
      banBtn.disabled = isBanned;
      banBtn.addEventListener('click', () => handleToggleBan(uid, true, banBtn));

      const unbanBtn = document.createElement('button');
      unbanBtn.type = 'button';
      unbanBtn.className = 'admin-action-btn is-success';
      unbanBtn.innerHTML = `<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg><span>Unban</span>`;
      unbanBtn.disabled = !isBanned;
      unbanBtn.addEventListener('click', () => handleToggleBan(uid, false, unbanBtn));

      const coinsBtn = document.createElement('button');
      coinsBtn.type = 'button';
      coinsBtn.className = 'admin-action-btn is-coins';
      coinsBtn.innerHTML = `<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v10"/><path d="M9.5 9.5h4a1.5 1.5 0 0 1 0 3h-3a1.5 1.5 0 0 0 0 3h4"/></svg><span>Coins</span>`;
      coinsBtn.addEventListener('click', () => openAdminCoinModal(user));

      actionsGrid.append(delBtn, banBtn, unbanBtn, coinsBtn);
      card.appendChild(actionsGrid);
    }

    grid.appendChild(card);
  });
}

async function handleDeleteUser(uid, btnEl) {
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = 'Deleting...';
  }
  try {
    await deleteAdminUser(uid);
    appState.adminSelectedUid = null;
    showToast(`Deleted user ${uid}`);
    await loadAdminCenter();
  } catch (err) {
    showToast(err?.message || 'Failed to delete user.', true);
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.innerHTML = `<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg><span>Delete</span>`;
    }
  }
}

async function handleToggleBan(uid, nextBanned, btnEl) {
  if (btnEl) btnEl.disabled = true;
  try {
    await toggleAdminUserBan(uid, nextBanned);
    showToast(nextBanned ? `User ${uid} banned.` : `User ${uid} unbanned.`);
    await loadAdminCenter();
  } catch (err) {
    showToast(err?.message || 'Failed to update ban state.', true);
    if (btnEl) btnEl.disabled = false;
  }
}

function openAdminCoinModal(user) {
  activeCoinTargetUid = String(user.user_id || user.telegram_id || '');
  activeCoinMode = 'add';

  const label = document.getElementById('admin-coin-target-label');
  const amountInput = document.getElementById('admin-coin-amount');
  const errEl = document.getElementById('admin-coin-error');

  if (label) {
    label.textContent = `Target: ${user.name || activeCoinTargetUid} (Current: ${Number(
      user.coins || 0
    )} 🪙)`;
  }
  if (amountInput) amountInput.value = '';
  if (errEl) {
    errEl.hidden = true;
    errEl.textContent = '';
  }

  document.querySelectorAll('[data-coin-mode]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.getAttribute('data-coin-mode') === 'add');
  });

  openModal('modal-admin-coins');
  setTimeout(() => amountInput?.focus(), 60);
}

async function handleAdminCoinSubmit(event) {
  event.preventDefault();
  const amountInput = document.getElementById('admin-coin-amount');
  const errEl = document.getElementById('admin-coin-error');
  const submitBtn = document.getElementById('admin-coin-submit-btn');
  const amount = Number(amountInput?.value || 0);

  if (!activeCoinTargetUid || amount <= 0) {
    if (errEl) {
      errEl.textContent = 'Enter a positive coin amount.';
      errEl.hidden = false;
    }
    return;
  }

  if (errEl) {
    errEl.hidden = true;
    errEl.textContent = '';
  }
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Applying...';
  }

  try {
    await adjustAdminUserCoins(activeCoinTargetUid, amount, activeCoinMode);
    closeModal('modal-admin-coins');
    showToast(
      `${activeCoinMode === 'deduct' ? 'Deducted' : 'Added'} ${amount} coins for ${activeCoinTargetUid}`
    );
    await loadAdminCenter();
  } catch (err) {
    if (errEl) {
      errEl.textContent = err?.message || 'Coin update failed.';
      errEl.hidden = false;
    }
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Apply Coin Change';
    }
  }
}

export async function loadAdminCenter() {
  if (!isAdminSession()) return;

  try {
    const data = await fetchAdminOverview();
    appState.adminOverview = {
      settings: data.settings || appState.adminOverview.settings,
      orders: Array.isArray(data.orders) ? data.orders : [],
      users: Array.isArray(data.users) ? data.users : [],
      ads_config: data.ads_config || data.adsgram || null,
    };

    const maintToggle = document.getElementById('admin-toggle-maintenance');
    const adsToggle = document.getElementById('admin-toggle-ads');
    if (maintToggle) maintToggle.checked = Boolean(data.settings?.maintenance_mode);
    if (adsToggle) adsToggle.checked = data.settings?.global_ads_enabled !== false;

    const bkashInput = document.getElementById('admin-bkash-input');
    const nagadInput = document.getElementById('admin-nagad-input');
    const payment = data.payment || data.store_config || appState.paymentNumbers;
    if (bkashInput && payment?.bkash) bkashInput.value = payment.bkash;
    if (nagadInput && payment?.nagad) nagadInput.value = payment.nagad;

    const adsCfg = appState.adminOverview.ads_config || appState.adsgram;
    const adsActiveEl = document.getElementById('admin-adsgram-active');
    const rewardBlockEl = document.getElementById('admin-adsgram-reward-block');
    const postBlockEl = document.getElementById('admin-adsgram-post-block');
    const rewardCoinsEl = document.getElementById('admin-adsgram-reward-coins');
    const cooldownEl = document.getElementById('admin-adsgram-cooldown');
    const langEl = document.getElementById('admin-adsgram-language');

    if (adsActiveEl) adsActiveEl.checked = adsCfg?.is_active !== false;
    if (rewardBlockEl && adsCfg?.tma_reward_block_id) {
      rewardBlockEl.value = adsCfg.tma_reward_block_id;
    }
    if (postBlockEl && adsCfg?.tma_post_block_id !== undefined) {
      postBlockEl.value = adsCfg.tma_post_block_id || '';
    }
    if (rewardCoinsEl && adsCfg?.reward_coins !== undefined) {
      rewardCoinsEl.value = String(adsCfg.reward_coins);
    }
    if (cooldownEl && adsCfg?.cooldown_minutes !== undefined) {
      cooldownEl.value = String(adsCfg.cooldown_minutes);
    }
    if (langEl && adsCfg?.language) langEl.value = adsCfg.language;
  } catch (err) {
    showToast(err?.message || 'Could not load admin overview.', true);
  }

  renderAdminOrders();
  renderAdminUsers();
}

export function initAdmin() {
  document.getElementById('admin-user-search')?.addEventListener('input', renderAdminUsers);
  document.getElementById('admin-filter-unnamed')?.addEventListener('change', renderAdminUsers);

  document.querySelectorAll('[data-coin-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeCoinMode = btn.getAttribute('data-coin-mode') || 'add';
      document.querySelectorAll('[data-coin-mode]').forEach((b) => {
        b.classList.toggle('is-active', b === btn);
      });
    });
  });

  document
    .getElementById('admin-coin-form')
    ?.addEventListener('submit', handleAdminCoinSubmit);

  document
    .getElementById('admin-toggle-maintenance')
    ?.addEventListener('change', async (e) => {
      try {
        await updateAdminSettings({ maintenance_mode: Boolean(e.target.checked) });
        showToast(`Maintenance mode ${e.target.checked ? 'enabled' : 'disabled'}.`);
      } catch (err) {
        e.target.checked = !e.target.checked;
        showToast(err?.message || 'Failed to update setting.', true);
      }
    });

  document.getElementById('admin-toggle-ads')?.addEventListener('change', async (e) => {
    try {
      await updateAdminSettings({ global_ads_enabled: Boolean(e.target.checked) });
      showToast(`Global ads ${e.target.checked ? 'enabled' : 'disabled'}.`);
    } catch (err) {
      e.target.checked = !e.target.checked;
      showToast(err?.message || 'Failed to update setting.', true);
    }
  });

  document
    .getElementById('admin-store-numbers-form')
    ?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const btn = document.getElementById('admin-save-numbers-btn');
      const bkash = document.getElementById('admin-bkash-input')?.value.trim() || '';
      const nagad = document.getElementById('admin-nagad-input')?.value.trim() || '';
      if (btn) btn.disabled = true;
      try {
        await saveAdminStoreNumbers({ bkash, nagad });
        appState.paymentNumbers = { bkash, nagad };
        showToast('Store payment numbers saved!');
      } catch (err) {
        showToast(err?.message || 'Failed to save numbers.', true);
      } finally {
        if (btn) btn.disabled = false;
      }
    });

  document
    .getElementById('admin-package-form')
    ?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const btn = document.getElementById('admin-save-pkg-btn');
      const type = document.getElementById('admin-pkg-type')?.value || 'coins';
      const val = Number(document.getElementById('admin-pkg-value')?.value || 0);
      const payload = {
        id: document.getElementById('admin-pkg-id')?.value.trim() || undefined,
        type,
        name: document.getElementById('admin-pkg-name')?.value.trim() || '',
        coins: type === 'coins' ? val : 0,
        days: type === 'vip' ? val : 0,
        price_bdt: Number(document.getElementById('admin-pkg-price')?.value || 0),
        description: document.getElementById('admin-pkg-desc')?.value.trim() || '',
        active: true,
      };
      if (btn) btn.disabled = true;
      try {
        await saveAdminPackage(payload);
        showToast('Store package published!');
        event.target.reset();
      } catch (err) {
        showToast(err?.message || 'Failed to publish package.', true);
      } finally {
        if (btn) btn.disabled = false;
      }
    });

  document
    .getElementById('admin-adsgram-form')
    ?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const btn = document.getElementById('admin-save-adsgram-btn');
      const payload = {
        is_active: Boolean(document.getElementById('admin-adsgram-active')?.checked),
        tma_reward_block_id:
          document.getElementById('admin-adsgram-reward-block')?.value.trim() || '66582',
        tma_post_block_id:
          document.getElementById('admin-adsgram-post-block')?.value.trim() || '',
        reward_coins: Number(
          document.getElementById('admin-adsgram-reward-coins')?.value || 15
        ),
        cooldown_minutes: Number(
          document.getElementById('admin-adsgram-cooldown')?.value || 15
        ),
        language:
          document.getElementById('admin-adsgram-language')?.value.trim() || 'en',
      };
      if (btn) btn.disabled = true;
      try {
        await saveAdminAdsConfig(payload);
        appState.adsgram = { ...appState.adsgram, ...payload };
        showToast('AdsGram settings updated!');
      } catch (err) {
        showToast(err?.message || 'Failed to update AdsGram config.', true);
      } finally {
        if (btn) btn.disabled = false;
      }
    });

  document
    .getElementById('admin-cleanup-unnamed-btn')
    ?.addEventListener('click', async () => {
      const btn = document.getElementById('admin-cleanup-unnamed-btn');
      const labelEl = btn?.querySelector('.btn-label');
      if (btn) {
        btn.disabled = true;
        if (labelEl) labelEl.textContent = 'Cleaning...';
        else btn.textContent = 'Cleaning...';
      }
      try {
        const res = await cleanupUnnamedUsers();
        const removed = res?.deleted ?? res?.removed ?? res?.count ?? 0;
        showToast(`Cleaned ${removed} unnamed/fake user accounts.`);
        await loadAdminCenter();
      } catch (err) {
        showToast(err?.message || 'Cleanup failed.', true);
      } finally {
        if (btn) {
          btn.disabled = false;
          if (labelEl) labelEl.textContent = 'Clean Fake Users';
          else btn.textContent = 'Clean Fake Users';
        }
      }
    });
}
