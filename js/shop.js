import {
  appState,
  getEffectiveUid,
  formatDateTime,
  copyText,
  showToast,
  openModal,
  closeModal,
} from './config.js';
import { fetchStoreData, submitStoreOrder } from './api.js';
import { openQuickProfileModal } from './home.js';

let activePayMethod = 'bKash';

function getFilteredPackages() {
  const tab = appState.storeTab || 'coins';
  return (appState.storePackages || []).filter((p) => {
    const type = String(p.type || '').toLowerCase();
    if (tab === 'vip') return type === 'vip';
    return type !== 'vip';
  });
}

function getSelectedPackage() {
  const list = appState.storePackages || [];
  return list.find((p) => String(p.id) === String(appState.selectedPackageId)) || null;
}

function getActivePaymentNumber() {
  const key = activePayMethod === 'Nagad' ? 'nagad' : 'bkash';
  return String(appState.paymentNumbers?.[key] || '').trim();
}

export function renderPaymentModalContent() {
  const pack = getSelectedPackage();
  const nameEl = document.getElementById('pay-pack-name');
  const rewardEl = document.getElementById('pay-pack-reward');
  const priceEl = document.getElementById('pay-pack-price');
  const providerLabel = document.getElementById('pay-active-provider-label');
  const numberEl = document.getElementById('pay-active-number');
  const copyBtn = document.getElementById('pay-copy-number-btn');

  if (pack) {
    const isVip = String(pack.type || '').toLowerCase() === 'vip';
    const days = Number(pack.vip_days ?? pack.days ?? 0);
    const coins = Number(pack.coins ?? 0);
    const price = Number(pack.price ?? pack.amount ?? pack.price_bdt ?? 0);
    const title = pack.label || pack.name || 'Package';
    const desc =
      pack.desc || pack.description || (isVip ? 'VIP Badge & Perks' : 'Instant Coin Top-Up');
    const rewardLabel = isVip ? `${days} Days VIP` : `${coins.toLocaleString()} Coins`;

    if (nameEl) nameEl.textContent = title;
    if (rewardEl) rewardEl.textContent = `${rewardLabel} • ${desc}`;
    if (priceEl) priceEl.textContent = `৳${price}`;
  }

  document.querySelectorAll('[data-pay-method]').forEach((tab) => {
    tab.classList.toggle('is-active', tab.getAttribute('data-pay-method') === activePayMethod);
  });

  if (providerLabel) {
    const isNagad = activePayMethod === 'Nagad';
    providerLabel.textContent = isNagad
      ? 'Nagad Personal (Send Money)'
      : 'bKash Personal (Send Money)';
    providerLabel.classList.toggle('bkash', !isNagad);
    providerLabel.classList.toggle('nagad', isNagad);
  }

  const num = getActivePaymentNumber();
  if (numberEl) {
    numberEl.textContent = num || 'Unavailable right now';
  }
  if (copyBtn) {
    copyBtn.disabled = !num;
  }
}

function openPaymentModalForPack(pack) {
  if (appState.needsOnboarding || !getEffectiveUid()) {
    openQuickProfileModal();
    return;
  }

  appState.selectedPackageId = String(pack.id);
  const errEl = document.getElementById('recharge-error');
  const trxEl = document.getElementById('pay-trxid');
  if (errEl) {
    errEl.hidden = true;
    errEl.textContent = '';
  }
  if (trxEl) trxEl.value = '';

  renderShopPackages();
  renderPaymentModalContent();
  openModal('modal-payment');
}

export function renderShopPackages() {
  const grid = document.getElementById('store-packages-grid');
  if (!grid) return;

  const list = getFilteredPackages();
  if (list.length === 0) {
    grid.innerHTML = `
      <div class="console-card empty-state">
        <div class="empty-state-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
            <line x1="3" y1="6" x2="21" y2="6" />
            <path d="M16 10a4 4 0 0 1-8 0" />
          </svg>
        </div>
        <p class="state-title">No packages available</p>
        <p class="state-desc">Coin packs and VIP passes will appear here once published.</p>
      </div>
    `;
    return;
  }

  grid.innerHTML = '';
  list.forEach((pack) => {
    const isSelected = String(pack.id) === String(appState.selectedPackageId);
    const isVip = String(pack.type || '').toLowerCase() === 'vip';
    const days = Number(pack.vip_days ?? pack.days ?? 0);
    const coins = Number(pack.coins ?? 0);
    const price = Number(pack.price ?? pack.amount ?? pack.price_bdt ?? 0);
    const title = pack.label || pack.name || 'Package';
    const desc =
      pack.desc || pack.description || (isVip ? 'VIP Badge & Perks' : 'Instant Coin Top-Up');
    const rewardLabel = isVip ? `${days} Days VIP` : `${coins.toLocaleString()} Coins`;

    const card = document.createElement('div');
    card.className = `pack-card${isSelected ? ' is-selected' : ''}`;

    card.innerHTML = `
      <div>
        <h3 class="pack-title">${escapeHtml(title)}</h3>
        <p class="pack-reward">${rewardLabel}</p>
        <p class="pack-benefit">${escapeHtml(desc)}</p>
      </div>
      <div class="pack-footer">
        <span class="pack-price">৳${price}</span>
        <button type="button" class="btn-primary btn-sm">Buy</button>
      </div>
    `;

    card.querySelector('button')?.addEventListener('click', (event) => {
      event.stopPropagation();
      openPaymentModalForPack(pack);
    });

    card.addEventListener('click', () => {
      openPaymentModalForPack(pack);
    });

    grid.appendChild(card);
  });
}

export function renderUserOrders() {
  const container = document.getElementById('user-orders-list');
  if (!container) return;

  const orders = Array.isArray(appState.orders) ? appState.orders : [];
  if (orders.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1-2-1Z" />
            <path d="M8 7h8" />
            <path d="M8 11h8" />
            <path d="M8 15h5" />
          </svg>
        </div>
        <p class="state-title">No orders yet</p>
        <p class="state-desc">Choose a coin pack or VIP pass to submit your first order.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = `
    <table class="tg-table">
      <thead>
        <tr>
          <th>Package</th>
          <th>Method</th>
          <th>TrxID</th>
          <th>Status</th>
          <th class="num-col">Date</th>
        </tr>
      </thead>
      <tbody>
        ${orders
          .map(
            (o) => `
          <tr>
            <td><strong>${escapeHtml(o.package_name || o.package_id || 'Pack')}</strong></td>
            <td>${escapeHtml(o.method || '—')}</td>
            <td class="mono-code">${escapeHtml(o.trx_id || '—')}</td>
            <td>${escapeHtml(String(o.status || 'pending').toUpperCase())}</td>
            <td class="num-col">${formatDateTime(o.created_at)}</td>
          </tr>
        `
          )
          .join('')}
      </tbody>
    </table>
  `;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function loadShopData() {
  const uid = getEffectiveUid();
  try {
    const data = await fetchStoreData(uid);
    if (Array.isArray(data.packages)) {
      appState.storePackages = data.packages;
    }
    if (data.payment && (data.payment.bkash || data.payment.nagad)) {
      appState.paymentNumbers = {
        bkash: String(data.payment.bkash || '').trim(),
        nagad: String(data.payment.nagad || '').trim(),
      };
    }
    if (Array.isArray(data.orders)) {
      appState.orders = data.orders;
    }
  } catch {
    // retain last fetched store state on transient network failure
  }

  renderShopPackages();
  renderPaymentModalContent();
  renderUserOrders();
}

async function handleOrderSubmit(event) {
  event.preventDefault();
  const uid = getEffectiveUid();
  if (!uid || appState.needsOnboarding) {
    openQuickProfileModal();
    return;
  }

  const pack = getSelectedPackage();
  const trxEl = document.getElementById('pay-trxid');
  const errEl = document.getElementById('recharge-error');
  const submitBtn = document.getElementById('store-submit-btn');
  const trxId = trxEl?.value.trim() || '';

  if (!pack) {
    if (errEl) {
      errEl.textContent = 'Please select a package before submitting.';
      errEl.hidden = false;
    }
    return;
  }

  if (!trxId) {
    if (errEl) {
      errEl.textContent = 'Please enter your Transaction ID (TrxID).';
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
    submitBtn.textContent = 'Submitting...';
  }

  try {
    const priceVal = Number(pack.price ?? pack.amount ?? pack.price_bdt ?? 0);
    await submitStoreOrder({
      u: uid,
      user_id: uid,
      auth_token: appState.session?.auth_token || '',
      package_id: pack.id,
      package_name: pack.label || pack.name || pack.id,
      price_bdt: priceVal,
      amount: priceVal,
      method: activePayMethod,
      payment_method: activePayMethod.toLowerCase(),
      trx_id: trxId,
    });

    if (trxEl) trxEl.value = '';
    closeModal('modal-payment');
    showToast('Payment submitted for verification!');
    await loadShopData();
  } catch (err) {
    if (errEl) {
      errEl.textContent =
        err?.status >= 500
          ? 'Payment server error (HTTP 500 on /api/web/order). Backend API fix required.'
          : err?.message || 'Could not submit payment.';
      errEl.hidden = false;
    }
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Submit Payment';
    }
  }
}

export function initShop() {
  document.querySelectorAll('[data-store-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      appState.storeTab = tab.getAttribute('data-store-tab') || 'coins';
      document.querySelectorAll('[data-store-tab]').forEach((b) => {
        b.classList.toggle('is-active', b === tab);
      });
      renderShopPackages();
    });
  });

  document.querySelectorAll('[data-pay-method]').forEach((tab) => {
    tab.addEventListener('click', () => {
      const next = tab.getAttribute('data-pay-method');
      if (next === 'bKash' || next === 'Nagad') {
        activePayMethod = next;
        renderPaymentModalContent();
      }
    });
  });

  document.getElementById('pay-copy-number-btn')?.addEventListener('click', async () => {
    const num = getActivePaymentNumber();
    if (!num) {
      showToast('Payment number unavailable right now.', true);
      return;
    }
    const ok = await copyText(num);
    showToast(ok ? `${activePayMethod} number copied!` : 'Failed to copy number.', !ok);
  });

  document.getElementById('shop-order-history-btn')?.addEventListener('click', () => {
    renderUserOrders();
    openModal('modal-order-history');
    void loadShopData();
  });

  document.getElementById('recharge-form')?.addEventListener('submit', handleOrderSubmit);

  renderShopPackages();
  renderPaymentModalContent();
  renderUserOrders();
}
