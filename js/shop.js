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
let shopErrorMsg = '';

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

function getPackDisplay(pack) {
  const isVip = String(pack?.type || '').toLowerCase() === 'vip';
  const days = Number(pack?.vip_days ?? pack?.days ?? 0);
  const coins = Number(pack?.coins ?? 0);
  const price = Number(pack?.price ?? pack?.amount ?? pack?.price_bdt ?? 0);
  const rawLabel = String(pack?.label || pack?.name || '').replace(/[\u{1F300}-\u{1FAFF}]/gu, '').trim();
  const rawDesc = String(pack?.desc || pack?.description || '').trim();

  if (isVip) {
    const tier = String(pack?.vip_tier || '').toLowerCase();
    const eyebrow = tier === 'monthly' ? 'Monthly VIP' : 'VIP Pass';
    const headline = days > 0 ? `${days}-Day VIP Pass` : rawLabel || 'VIP Pass';
    const cleanedDesc = rawDesc
      .replace(/^\d+\s*Days?\s*VIP\s*[•·|-]\s*/i, '')
      .replace(/\s*[•·|-]\s*[\d,]+\s*BDT$/i, '')
      .trim();
    return {
      isVip: true,
      eyebrow,
      headline,
      benefit: cleanedDesc || 'Priority badge & free clues',
      price,
    };
  }

  const isMega = /mega/i.test(rawLabel) || coins >= 5000;
  const eyebrow = isMega ? 'Mega Pack' : 'Coin Pack';
  const headline = coins > 0 ? `${coins.toLocaleString()} Coins` : rawLabel || 'Coin Pack';
  const strippedDesc = rawDesc
    .replace(/^[\d,]+\s*Coins?\s*([•·|-]\s*[\d,]+\s*BDT)?$/i, '')
    .replace(/^[\d,]+\s*Coins?\s*[•·|-]\s*/i, '')
    .replace(/\s*[•·|-]\s*[\d,]+\s*BDT$/i, '')
    .trim();

  return {
    isVip: false,
    eyebrow,
    headline,
    benefit: strippedDesc || (isMega ? 'Maximum bonus value • Instant credit' : 'Instant wallet top-up'),
    price,
  };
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
    const info = getPackDisplay(pack);
    if (nameEl) nameEl.textContent = info.headline;
    if (rewardEl) rewardEl.textContent = info.benefit;
    if (priceEl) priceEl.textContent = `৳${info.price}`;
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
  if (shopErrorMsg && (appState.storePackages || []).length === 0) {
    grid.innerHTML = `
      <div class="console-card empty-state">
        <p class="state-title">Could not load store</p>
        <p class="state-desc">${escapeHtml(shopErrorMsg)}</p>
        <button type="button" id="shop-retry-btn" class="btn-tonal btn-sm">Retry</button>
      </div>
    `;
    grid.querySelector('#shop-retry-btn')?.addEventListener('click', () => {
      void loadShopData();
    });
    return;
  }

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
    const info = getPackDisplay(pack);

    const card = document.createElement('div');
    card.className = `pack-card${info.isVip ? ' is-vip' : ''}${isSelected ? ' is-selected' : ''}`;

    card.innerHTML = `
      <div class="pack-body">
        <span class="pack-eyebrow">${escapeHtml(info.eyebrow)}</span>
        <h3 class="pack-reward tabular-nums">${escapeHtml(info.headline)}</h3>
        <p class="pack-benefit">${escapeHtml(info.benefit)}</p>
      </div>
      <div class="pack-footer">
        <span class="pack-price tabular-nums">৳${info.price}</span>
        <button type="button" class="btn-primary btn-sm">Buy Now</button>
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

function getOrderStatusMeta(rawStatus) {
  const s = String(rawStatus || 'pending').trim().toLowerCase();
  if (s === 'approved' || s === 'completed' || s === 'success' || s === 'paid') {
    return { label: 'Approved', cls: 'is-approved' };
  }
  if (s === 'rejected' || s === 'cancelled' || s === 'canceled' || s === 'failed') {
    return { label: 'Rejected', cls: 'is-rejected' };
  }
  return { label: 'Pending', cls: 'is-pending' };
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

  container.innerHTML = '';
  orders.forEach((o) => {
    const status = getOrderStatusMeta(o.status);
    const amountVal = Number(o.price_bdt ?? o.amount ?? o.price ?? 0);
    const rawName = String(o.package_name || o.package_id || 'Pack')
      .replace(/[\u{1F300}-\u{1FAFF}]/gu, '')
      .trim();
    const methodRaw = String(o.method || o.payment_method || '—').trim();
    const isNagad = /nagad/i.test(methodRaw);
    const methodLabel = /bkash/i.test(methodRaw) ? 'bKash' : isNagad ? 'Nagad' : methodRaw;
    const trx = String(o.trx_id || '').trim();

    const card = document.createElement('div');
    card.className = 'order-history-card';
    card.innerHTML = `
      <div class="order-card-head">
        <div class="order-card-title-group">
          <strong class="order-card-title">${escapeHtml(rawName || 'Pack')}</strong>
          ${amountVal > 0 ? `<span class="order-card-amount tabular-nums">৳${amountVal}</span>` : ''}
        </div>
        <span class="order-status-badge ${status.cls}">${status.label}</span>
      </div>
      <div class="order-card-meta">
        <div class="order-meta-left">
          <span class="order-method-tag ${isNagad ? 'is-nagad' : 'is-bkash'}">${escapeHtml(methodLabel)}</span>
          ${
            trx
              ? `<button type="button" class="order-trx-btn allow-copy" data-copy-trx="${escapeHtml(trx)}" title="Tap to copy TrxID">TrxID: ${escapeHtml(trx)}</button>`
              : '<span class="order-meta-muted">No TrxID</span>'
          }
        </div>
        <span class="order-card-date">${escapeHtml(formatDateTime(o.created_at))}</span>
      </div>
    `;

    card.querySelector('[data-copy-trx]')?.addEventListener('click', async (event) => {
      event.stopPropagation();
      if (!trx) return;
      const ok = await copyText(trx);
      showToast(ok ? 'TrxID copied!' : 'Could not copy TrxID.', !ok);
    });

    container.appendChild(card);
  });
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
  shopErrorMsg = '';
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
  } catch (err) {
    shopErrorMsg = err?.message || 'Unable to connect to store server.';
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
