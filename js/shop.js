import {
  appState,
  COIN_PACKS,
  VIP_PASSES,
  apiRequest,
  sendWebhookEvent,
  saveSession,
  getEffectiveUid,
  copyText,
  openModal,
  closeModal,
  showToast,
} from './config.js';

export function setShopTab(tabName) {
  appState.shopTab = tabName === 'vip' ? 'vip' : 'coins';
  document.querySelectorAll('[data-shop-tab]').forEach((t) => {
    t.classList.toggle('is-active', t.dataset.shopTab === appState.shopTab);
  });

  if (appState.shopTab === 'vip' && appState.selectedPackage?.type !== 'vip') {
    appState.selectedPackage = VIP_PASSES[3]; // 30-Day Monthly Supreme Pass
  } else if (appState.shopTab === 'coins' && appState.selectedPackage?.type !== 'coin') {
    appState.selectedPackage = COIN_PACKS[1]; // Student Favorite
  }

  renderShop();
}

function updateSelectedSummary() {
  const p = appState.selectedPackage;
  const summary = document.getElementById('selected-pack-summary');
  const modalPack = document.getElementById('checkout-modal-pack');
  if (!p) return;

  const text = `Selected: ${p.name} (${p.priceBdt} BDT) — Send Money via bKash or Nagad and submit your TrxID.`;
  if (summary) summary.textContent = text;
  if (modalPack) modalPack.textContent = text;
}

export function renderShop() {
  const coinsGrid = document.getElementById('coin-packs-grid');
  const vipGrid = document.getElementById('vip-packs-grid');

  document.getElementById('shop-panel-coins').hidden = appState.shopTab !== 'coins';
  document.getElementById('shop-panel-vip').hidden = appState.shopTab !== 'vip';

  const renderList = (list, target) => {
    if (!target) return;
    target.innerHTML = '';
    list.forEach((pack) => {
      const card = document.createElement('div');
      const selected = appState.selectedPackage?.id === pack.id;
      card.className = `pack-card${selected ? ' is-selected' : ''}`;

      const info = document.createElement('div');
      const title = document.createElement('h3');
      title.className = 'pack-title';
      title.textContent = pack.name;

      const reward = document.createElement('p');
      reward.className = 'pack-reward tabular-nums';
      reward.textContent =
        pack.type === 'coin'
          ? `${pack.coins.toLocaleString()} Coins`
          : `${pack.days} Days VIP`;

      const desc = document.createElement('p');
      desc.className = 'pack-benefit';
      desc.textContent = pack.desc;

      info.append(title, reward, desc);

      const footer = document.createElement('div');
      footer.className = 'pack-footer';

      const price = document.createElement('span');
      price.className = 'pack-price';
      price.textContent = `${pack.priceBdt} BDT`;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = selected ? 'btn-primary btn-sm' : 'btn-tonal btn-sm';
      btn.textContent = selected ? 'Buy Now' : 'Select';
      btn.addEventListener('click', () => {
        appState.selectedPackage = pack;
        renderShop();
        if (selected) {
          openCheckoutModal();
        }
      });

      footer.append(price, btn);
      card.append(info, footer);
      target.appendChild(card);
    });
  };

  renderList(COIN_PACKS, coinsGrid);
  renderList(VIP_PASSES, vipGrid);

  updateSelectedSummary();
  renderUserOrders();
}

function openCheckoutModal() {
  updateSelectedSummary();
  document.getElementById('recharge-error').hidden = true;
  openModal('modal-checkout');
}

function renderUserOrders() {
  const listEl = document.getElementById('user-orders-list');
  const s = appState.session;
  if (!listEl || !s) return;
  listEl.innerHTML = '';

  if (s.orders.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'panel-subtitle';
    empty.textContent = 'No payment submissions yet.';
    listEl.appendChild(empty);
    return;
  }

  const table = document.createElement('table');
  table.className = 'tg-table';

  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  ['Package', 'Method', 'TrxID', 'Status'].forEach((label, idx) => {
    const th = document.createElement('th');
    th.textContent = label;
    if (idx === 3) th.className = 'num-col';
    headRow.appendChild(th);
  });
  thead.appendChild(headRow);

  const tbody = document.createElement('tbody');
  s.orders.forEach((order) => {
    const tr = document.createElement('tr');

    const tdPack = document.createElement('td');
    tdPack.textContent = `${order.packName} (${order.priceBdt} BDT)`;

    const tdMethod = document.createElement('td');
    tdMethod.textContent = order.method;

    const tdTrx = document.createElement('td');
    const trx = document.createElement('code');
    trx.className = 'allow-copy mono-code';
    trx.textContent = order.trxId;
    tdTrx.appendChild(trx);

    const tdStatus = document.createElement('td');
    tdStatus.className = 'num-col';
    tdStatus.textContent = order.status || 'Pending';

    tr.append(tdPack, tdMethod, tdTrx, tdStatus);
    tbody.appendChild(tr);
  });

  table.append(thead, tbody);
  listEl.appendChild(table);
}

async function handleRechargeSubmit(e) {
  e.preventDefault();
  const s = appState.session;
  const pack = appState.selectedPackage;
  const errEl = document.getElementById('recharge-error');
  const method = document.getElementById('pay-method').value;
  const senderPhone = document.getElementById('pay-sender-phone').value.trim();
  const trxId = document.getElementById('pay-trxid').value.trim();

  errEl.hidden = true;
  if (!pack) {
    errEl.textContent = 'Select a Coin Pack or VIP Pass first.';
    errEl.hidden = false;
    return;
  }
  if (!senderPhone || !trxId) {
    errEl.textContent = 'Enter both sender mobile number and Transaction ID (TrxID).';
    errEl.hidden = false;
    return;
  }

  const orderPayload = {
    uid: getEffectiveUid(),
    packageId: pack.id,
    packName: pack.name,
    type: pack.type,
    priceBdt: pack.priceBdt,
    coins: pack.coins || 0,
    days: pack.days || 0,
    method,
    senderPhone,
    trxId,
  };

  try {
    await apiRequest('/api/recharge', {
      method: 'POST',
      body: JSON.stringify(orderPayload),
    });
  } catch (err) {
    if (err.status && err.status >= 400 && err.status < 500 && err.status !== 404) {
      errEl.textContent = err.message;
      errEl.hidden = false;
      return;
    }
    await sendWebhookEvent(`/recharge ${trxId}`, {
      event: 'recharge_trxid',
      ...orderPayload,
    }).catch(() => {});
  }

  s.orders.unshift({
    id: `ord_${Date.now()}`,
    ...orderPayload,
    status: 'Pending Approval',
    createdAt: Date.now(),
  });
  saveSession();
  document.getElementById('recharge-form').reset();
  renderUserOrders();
  closeModal('modal-checkout');
  showToast('Payment TrxID submitted for verification!');
}

export function initShop() {
  document.querySelectorAll('[data-shop-tab]').forEach((tab) => {
    tab.addEventListener('click', () => setShopTab(tab.dataset.shopTab));
  });

  document.getElementById('open-checkout-modal-btn')?.addEventListener('click', openCheckoutModal);
  document.getElementById('shop-pay-now-btn')?.addEventListener('click', openCheckoutModal);

  document.querySelectorAll('.copy-number-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.copyTarget);
      if (target) copyText(target.textContent.trim(), 'Payment number copied!');
    });
  });

  document.getElementById('recharge-form')?.addEventListener('submit', handleRechargeSubmit);
}
