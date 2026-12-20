import {
  appState,
  getEffectiveUid,
  formatDateTime,
  copyText,
  openModal,
  closeModal,
  showToast,
  createErrorCopyButton,
} from './config.js';
import { fetchStoreData, submitStoreOrder } from './api.js';
import { subscribeStoreCatalog } from './firebase.js';

let storeUnsubscribe = null;
let storeSyncRequested = false;

function normalizePkg(pkg) {
  if (!pkg || typeof pkg !== 'object') return pkg;
  const days = Number(pkg.vip_days ?? pkg.days ?? pkg.duration_days ?? 0);
  const priceBdt = Number(pkg.price ?? pkg.price_bdt ?? pkg.amount ?? 0);
  const title = pkg.label || pkg.name || pkg.title || 'Package';
  const desc = pkg.desc || pkg.description || '';
  return {
    ...pkg,
    name: title,
    label: title,
    days,
    vip_days: days,
    price_bdt: priceBdt,
    price: priceBdt,
    description: desc,
    desc,
  };
}

function ensureStoreRealtimeSubscription() {
  if (storeSyncRequested) return;
  storeSyncRequested = true;
  subscribeStoreCatalog(({ packages, payment_numbers }) => {
    let changed = false;
    if (Array.isArray(packages) && packages.length > 0) {
      appState.storePackages = packages.map(normalizePkg);
      appState.storeLoading = false;
      changed = true;
    }
    if (payment_numbers !== undefined && payment_numbers) {
      appState.paymentNumbers = payment_numbers;
      changed = true;
    }
    if (changed && appState.activeModule === 'shop') {
      const visible = getFilteredPackages();
      if (
        visible.length > 0 &&
        (!appState.selectedPackage || !visible.some((p) => p.id === appState.selectedPackage.id))
      ) {
        appState.selectedPackage = visible[0];
      }
      renderShop();
    }
  })
    .then((unsub) => {
      storeUnsubscribe = unsub;
    })
    .catch(() => {
      storeSyncRequested = false;
    });
}

function isVipPackage(pkg) {
  if (!pkg) return false;
  const type = String(pkg.type || pkg.category || '').toLowerCase();
  if (type === 'vip') return true;
  if (type === 'coins' || type === 'coin') return false;
  return (
    Boolean(pkg.vip_days || pkg.days || pkg.duration_days) ||
    String(pkg.label || pkg.name || pkg.title || '').toLowerCase().includes('vip')
  );
}

function getFilteredPackages() {
  const list = Array.isArray(appState.storePackages) ? appState.storePackages : [];
  if (list.length === 0) return [];
  return list.filter((pkg) =>
    appState.storeTab === 'vip' ? isVipPackage(pkg) : !isVipPackage(pkg)
  );
}

export function setShopTab(tabName) {
  appState.storeTab = tabName === 'vip' ? 'vip' : 'coins';
  document.querySelectorAll('[data-store-tab]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.getAttribute('data-store-tab') === appState.storeTab);
  });

  const visible = getFilteredPackages();
  if (
    visible.length > 0 &&
    (!appState.selectedPackage || !visible.some((p) => p.id === appState.selectedPackage.id))
  ) {
    appState.selectedPackage = visible[0];
  }
  renderShop();
}

function updateCheckoutSummary() {
  const pkg = appState.selectedPackage;
  const summaryEl = document.getElementById('selected-pack-summary');
  const modalPackEl = document.getElementById('checkout-modal-pack');
  if (!pkg) {
    if (summaryEl) summaryEl.textContent = 'Select a package above to submit your TrxID.';
    if (modalPackEl) modalPackEl.textContent = '';
    return;
  }
  const priceLabel = pkg.price ?? pkg.price_bdt ?? pkg.amount ?? 0;
  const title = pkg.label || pkg.name || pkg.title || 'Package';
  const text = `Selected: ${title} (${priceLabel} BDT) — Send Money and enter TrxID.`;
  if (summaryEl) summaryEl.textContent = text;
  if (modalPackEl) modalPackEl.textContent = text;
}

function renderStoreSkeleton(container) {
  container.innerHTML = '';
  for (let i = 0; i < 4; i += 1) {
    const card = document.createElement('div');
    card.className = 'console-card skeleton-pack';
    card.innerHTML =
      '<div class="skeleton-bar w-75 shimmer"></div><div class="skeleton-bar w-45 shimmer"></div><div class="skeleton-btn shimmer"></div>';
    container.appendChild(card);
  }
}

function renderPaymentNumbers(errorMsg = '') {
  const container = document.getElementById('payment-numbers-grid');
  if (!container) return;
  container.innerHTML = '';

  if (errorMsg) {
    const p = document.createElement('p');
    p.className = 'panel-subtitle';
    p.textContent = errorMsg;
    container.appendChild(p);
    return;
  }

  const nums = appState.paymentNumbers;
  const entries = [];
  if (nums && typeof nums === 'object') {
    if (nums.bkash) entries.push({ provider: 'bKash', cls: 'bkash', number: nums.bkash });
    if (nums.nagad) entries.push({ provider: 'Nagad', cls: 'nagad', number: nums.nagad });
  }

  if (entries.length === 0) {
    const p = document.createElement('p');
    p.className = 'panel-subtitle';
    p.textContent = 'No active bKash or Nagad payment numbers returned by the server.';
    container.appendChild(p);
    return;
  }

  entries.forEach((entry) => {
    const card = document.createElement('div');
    card.className = 'payment-number-card';

    const label = document.createElement('span');
    label.className = `payment-provider ${entry.cls}`;
    label.textContent = `${entry.provider} Personal (Send Money)`;

    const row = document.createElement('div');
    row.className = 'copy-inline-row';

    const code = document.createElement('code');
    code.className = 'allow-copy payment-code';
    code.textContent = entry.number;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-ghost btn-sm';
    btn.textContent = 'Copy';
    btn.addEventListener('click', () => copyText(entry.number, `${entry.provider} number copied!`));

    row.append(code, btn);
    card.append(label, row);
    container.appendChild(card);
  });
}

function renderOrdersTable() {
  const listEl = document.getElementById('user-orders-list');
  if (!listEl) return;
  listEl.innerHTML = '';

  if (!Array.isArray(appState.storeOrders) || appState.storeOrders.length === 0) {
    const p = document.createElement('p');
    p.className = 'panel-subtitle';
    p.textContent = 'No submitted orders yet.';
    listEl.appendChild(p);
    return;
  }

  const table = document.createElement('table');
  table.className = 'tg-table';

  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  ['Package', 'Method', 'TrxID', 'Date', 'Status'].forEach((label, idx) => {
    const th = document.createElement('th');
    th.textContent = label;
    if (idx === 4) th.className = 'num-col';
    headRow.appendChild(th);
  });
  thead.appendChild(headRow);

  const tbody = document.createElement('tbody');
  appState.storeOrders.forEach((order) => {
    const tr = document.createElement('tr');

    const tdPack = document.createElement('td');
    tdPack.textContent = order.package_name || order.package_id || 'Package';

    const tdMethod = document.createElement('td');
    tdMethod.textContent = order.method || '-';

    const tdTrx = document.createElement('td');
    const code = document.createElement('code');
    code.className = 'allow-copy mono-code';
    code.textContent = order.trx_id || '-';
    tdTrx.appendChild(code);

    const tdDate = document.createElement('td');
    tdDate.textContent = formatDateTime(order.createdAt || order.created_at);

    const tdStatus = document.createElement('td');
    tdStatus.className = 'num-col';
    tdStatus.textContent = order.status || 'pending';

    tr.append(tdPack, tdMethod, tdTrx, tdDate, tdStatus);
    tbody.appendChild(tr);
  });

  table.append(thead, tbody);
  listEl.appendChild(table);
}

export function renderShop(errorMsg = '') {
  const grid = document.getElementById('store-packages-grid');
  if (!grid) return;

  if (appState.storeLoading) {
    renderStoreSkeleton(grid);
    return;
  }

  grid.innerHTML = '';

  if (errorMsg) {
    const card = document.createElement('div');
    card.className = 'console-card empty-state';
    const title = document.createElement('h3');
    title.className = 'state-title';
    title.textContent = 'Store unavailable';
    const desc = document.createElement('p');
    desc.className = 'state-desc allow-copy';
    desc.textContent = errorMsg;
    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'btn-tonal btn-sm';
    retryBtn.textContent = 'Retry';
    retryBtn.addEventListener('click', loadShopData);
    const copyBtn = createErrorCopyButton(errorMsg);
    card.append(title, desc, retryBtn, copyBtn);
    grid.appendChild(card);
    renderPaymentNumbers(errorMsg);
    renderOrdersTable();
    return;
  }

  const packages = getFilteredPackages();

  if (packages.length === 0) {
    const card = document.createElement('div');
    card.className = 'console-card empty-state';
    const title = document.createElement('h3');
    title.className = 'state-title';
    title.textContent =
      appState.storeTab === 'vip' ? 'No VIP passes available' : 'No coin packs available';
    const desc = document.createElement('p');
    desc.className = 'state-desc';
    desc.textContent = 'No active packages are published in the store catalog yet.';
    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'btn-tonal btn-sm';
    retryBtn.textContent = 'Retry';
    retryBtn.addEventListener('click', loadShopData);
    card.append(title, desc, retryBtn);
    grid.appendChild(card);
  } else {
    packages.forEach((pkg) => {
      const selected = appState.selectedPackage?.id === pkg.id;
      const card = document.createElement('div');
      card.className = `pack-card${selected ? ' is-selected' : ''}`;

      const info = document.createElement('div');
      const title = document.createElement('h3');
      title.className = 'pack-title';
      title.textContent = pkg.label || pkg.name || pkg.title || 'Package';

      const reward = document.createElement('p');
      reward.className = 'pack-reward tabular-nums';
      const vipDays = Number(pkg.vip_days ?? pkg.days ?? pkg.duration_days ?? 0);
      reward.textContent = pkg.coins
        ? `${Number(pkg.coins).toLocaleString()} Coins`
        : vipDays > 0
          ? `${vipDays} Days VIP`
          : '';

      const desc = document.createElement('p');
      desc.className = 'pack-benefit';
      desc.textContent = pkg.desc || pkg.description || '';

      info.append(title, reward, desc);

      const footer = document.createElement('div');
      footer.className = 'pack-footer';

      const price = document.createElement('span');
      price.className = 'pack-price tabular-nums';
      price.textContent = `${pkg.price ?? pkg.price_bdt ?? pkg.amount ?? 0} BDT`;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = selected ? 'btn-primary btn-sm' : 'btn-tonal btn-sm';
      btn.textContent = selected ? 'Buy Now' : 'Select';
      btn.addEventListener('click', () => {
        appState.selectedPackage = pkg;
        renderShop();
        if (selected) openCheckoutModal();
      });

      footer.append(price, btn);
      card.append(info, footer);
      grid.appendChild(card);
    });
  }

  updateCheckoutSummary();
  renderPaymentNumbers();
  renderOrdersTable();
}

export async function loadShopData() {
  appState.storeLoading = true;
  renderShop();

  try {
    const res = await fetchStoreData(getEffectiveUid());
    appState.storeSource = res.source || 'api';
    appState.storePackages = Array.isArray(res.packages) ? res.packages : [];
    appState.paymentNumbers = res.payment_numbers || null;
    if (Array.isArray(res.orders) && res.orders.length > 0) {
      appState.storeOrders = res.orders;
    }
    ensureStoreRealtimeSubscription();

    const visible = getFilteredPackages();
    if (
      visible.length > 0 &&
      (!appState.selectedPackage || !visible.some((p) => p.id === appState.selectedPackage.id))
    ) {
      appState.selectedPackage = visible[0];
    } else if (visible.length === 0 && appState.storePackages.length > 0) {
      appState.storeTab = isVipPackage(appState.storePackages[0]) ? 'vip' : 'coins';
      document.querySelectorAll('[data-store-tab]').forEach((btn) => {
        btn.classList.toggle('is-active', btn.getAttribute('data-store-tab') === appState.storeTab);
      });
      appState.selectedPackage = appState.storePackages[0];
    }

    appState.storeLoading = false;
    renderShop();
  } catch (err) {
    appState.storeLoading = false;
    let rawMsg = err.message || 'Could not load store data.';
    if (rawMsg.startsWith('{')) {
      try {
        const parsed = JSON.parse(rawMsg);
        if (parsed?.error) rawMsg = `${parsed.error} (${parsed.path || 'store'})`;
      } catch {
        // Keep raw message
      }
    }
    const msg = err.isNotFound
      ? 'Store endpoint (/api/web/packages) is not active on the backend server yet.'
      : rawMsg;
    if (!err.isNotFound) showToast(msg, true);
    renderShop(msg);
  }
}

function openCheckoutModal() {
  if (!appState.selectedPackage) {
    showToast('Select a package first.', true);
    return;
  }
  updateCheckoutSummary();
  const errEl = document.getElementById('recharge-error');
  if (errEl) errEl.hidden = true;
  openModal('modal-checkout');
}

async function handleOrderSubmit(e) {
  e.preventDefault();
  const pkg = appState.selectedPackage;
  const errEl = document.getElementById('recharge-error');
  const submitBtn = document.getElementById('store-submit-btn');
  const method = document.getElementById('pay-method').value;
  const senderPhone = document.getElementById('pay-sender-phone').value.trim();
  const trxId = document.getElementById('pay-trxid').value.trim();

  if (errEl) errEl.hidden = true;

  if (!pkg) {
    if (errEl) {
      errEl.textContent = 'Select a package first.';
      errEl.hidden = false;
    }
    return;
  }
  if (!senderPhone || !trxId) {
    if (errEl) {
      errEl.textContent = 'Enter both your sender mobile number and TrxID.';
      errEl.hidden = false;
    }
    return;
  }

  if (submitBtn) submitBtn.disabled = true;

  try {
    const pkgTitle = pkg.label || pkg.name || pkg.title || pkg.id;
    const pkgDays = Number(pkg.vip_days ?? pkg.days ?? pkg.duration_days ?? 0);
    const pkgPrice = Number(pkg.price ?? pkg.price_bdt ?? pkg.amount ?? 0);
    const res = await submitStoreOrder({
      user_id: getEffectiveUid(),
      uid: getEffectiveUid(),
      web_uid: appState.webUid,
      package_id: pkg.id,
      package_label: pkgTitle,
      package_name: pkgTitle,
      coins: pkg.coins || 0,
      days: pkgDays,
      vip_days: pkgDays,
      price_bdt: pkgPrice,
      amount: pkgPrice,
      method,
      sender_phone: senderPhone,
      trx_id: trxId,
    });

    if (res.order) {
      appState.storeOrders.unshift(res.order);
    }

    document.getElementById('recharge-form')?.reset();
    renderOrdersTable();
    closeModal('modal-checkout');
    showToast(res.message || 'Order submitted for verification!');
  } catch (err) {
    const msg = err.message || 'Could not submit order.';
    if (errEl) {
      errEl.textContent = msg;
      errEl.hidden = false;
    }
    showToast(msg, true);
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

export function initShop() {
  document.querySelectorAll('[data-store-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      setShopTab(tab.getAttribute('data-store-tab') || 'coins');
    });
  });

  document.getElementById('open-checkout-modal-btn')?.addEventListener('click', openCheckoutModal);
  document.getElementById('recharge-form')?.addEventListener('submit', handleOrderSubmit);

  if (typeof window !== 'undefined') {
    window.addEventListener('beforeunload', () => {
      if (typeof storeUnsubscribe === 'function') storeUnsubscribe();
    });
  }
}
