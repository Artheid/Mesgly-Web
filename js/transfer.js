import {
  appState,
  apiRequest,
  navigateTo,
  triggerOtpModal,
} from './config.js';

export function renderTransferGate() {
  const s = appState.session;
  const lockedEl = document.getElementById('transfer-gate-locked');
  const formEl = document.getElementById('transfer-form');
  if (!s || !lockedEl || !formEl) return;

  const isConnected = Boolean(s.is_connected && s.telegram_uid);
  lockedEl.hidden = isConnected;
  formEl.hidden = !isConnected;
}

export function updateTransferTaxPreview() {
  const input = document.getElementById('transfer-amount');
  const amount = Math.max(0, Math.floor(Number(input?.value) || 0));
  const burn = Math.ceil(amount * 0.1);
  const net = Math.max(0, amount - burn);

  document.getElementById('transfer-net-preview').textContent = `${net} Coins`;
  document.getElementById('transfer-burn-preview').textContent = `${burn} Coins`;
}

async function handleTransferRequestOtp(e) {
  e.preventDefault();
  const s = appState.session;
  const errEl = document.getElementById('transfer-error');
  errEl.hidden = true;

  if (!s.is_connected || !s.telegram_uid) {
    errEl.textContent = 'Connect Telegram first to unlock coin transfers.';
    errEl.hidden = false;
    return;
  }

  const recipient = document
    .getElementById('transfer-recipient')
    .value.trim()
    .replace(/^@+/, '');
  const amount = Math.floor(Number(document.getElementById('transfer-amount').value) || 0);

  if (!recipient) {
    errEl.textContent = 'Enter a valid recipient Telegram UID or username.';
    errEl.hidden = false;
    return;
  }
  if (amount < 10) {
    errEl.textContent = 'Minimum transfer amount is 10 Coins.';
    errEl.hidden = false;
    return;
  }
  if (amount > s.coins) {
    errEl.textContent = `Insufficient balance. Available: ${s.coins} Coins.`;
    errEl.hidden = false;
    return;
  }

  const btn = document.getElementById('request-transfer-otp-btn');
  btn.disabled = true;

  try {
    await apiRequest('/api/transfer/request-otp', {
      method: 'POST',
      body: JSON.stringify({
        senderUid: s.telegram_uid,
        recipient,
        amount,
      }),
    });
  } catch (err) {
    if (err.status && err.status !== 404) {
      errEl.textContent = err.message;
      errEl.hidden = false;
      btn.disabled = false;
      return;
    }
  } finally {
    btn.disabled = false;
  }

  const burn = Math.ceil(amount * 0.1);
  const net = amount - burn;
  triggerOtpModal({
    mode: 'transfer',
    title: 'Confirm Coin Transfer OTP',
    desc: `Transferring ${amount} Coins to ${recipient} (${net} credited, ${burn} burned via 10% tax). Enter the 6-digit OTP sent to @MesglyBot.`,
    payload: { recipient, amount, net, burn },
  });
}

export function initTransfer() {
  document.getElementById('transfer-go-connect-btn')?.addEventListener('click', () => {
    navigateTo('profile');
  });
  document.getElementById('transfer-amount')?.addEventListener('input', updateTransferTaxPreview);
  document.getElementById('transfer-form')?.addEventListener('submit', handleTransferRequestOtp);
}
