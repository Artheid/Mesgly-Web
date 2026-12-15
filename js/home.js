import {
  appState,
  apiRequest,
  sendWebhookEvent,
  saveSession,
  notifyStateChange,
  navigateTo,
  getEffectiveUid,
  getSecretLink,
  formatDateTime,
  copyText,
  showToast,
  DAILY_SPIN_COOLDOWN_MS,
} from './config.js';

// Weighted 0–500 coin spin distribution (decreasing odds above 100)
function rollWeightedSpinCoins() {
  const roll = Math.random() * 100;
  if (roll < 8) return 0; // 8%
  if (roll < 42) return Math.floor(Math.random() * 21) + 5; // 34%: 5–25
  if (roll < 78) return Math.floor(Math.random() * 45) + 30; // 36%: 30–74
  if (roll < 90) return Math.floor(Math.random() * 26) + 75; // 12%: 75–100
  if (roll < 96) return Math.floor(Math.random() * 100) + 101; // 6%: 101–200
  if (roll < 99) return Math.floor(Math.random() * 150) + 201; // 3%: 201–350
  return Math.floor(Math.random() * 150) + 351; // 1%: 351–500
}

export function renderHome() {
  const s = appState.session;
  if (!s) return;

  const elapsed = Date.now() - (s.last_spin_at || 0);
  const spinReady = elapsed >= DAILY_SPIN_COOLDOWN_MS;
  const hrs = Math.ceil((DAILY_SPIN_COOLDOWN_MS - elapsed) / (60 * 60 * 1000));

  document.getElementById('stat-messages').textContent = `${s.messages.length} Messages`;
  document.getElementById('stat-coins').textContent = `${s.coins} Coins`;
  document.getElementById('stat-spin-status').textContent = spinReady ? 'Ready' : `~${hrs}h`;
  document.getElementById('stat-spin-sub').textContent = spinReady
    ? 'Tap to spin 0–500 Coins'
    : 'Daily cooldown active';

  document.getElementById('stat-binding').textContent = s.is_connected ? 'Locked' : 'Unbound';
  document.getElementById('stat-binding-sub').textContent = s.is_connected
    ? `UID: ${s.telegram_uid}`
    : 'Link via 6-digit OTP';

  document.getElementById('secret-link-input').value = getSecretLink();
  document.getElementById('secret-link-hint').textContent = s.is_connected
    ? 'Permanently bound to your Telegram UID. Share anywhere to collect anonymous confessions.'
    : 'Connect Telegram to permanently bind this URL to your Telegram UID.';
}

export function renderSpin() {
  const s = appState.session;
  const btn = document.getElementById('daily-spin-btn');
  const statusEl = document.getElementById('spin-status-text');
  if (!s || !btn || !statusEl) return;

  const elapsed = Date.now() - (s.last_spin_at || 0);
  if (elapsed >= DAILY_SPIN_COOLDOWN_MS) {
    btn.disabled = false;
    btn.querySelector('span').textContent = 'Spin Now (0–500 Coins)';
    statusEl.textContent = 'Your daily weighted lucky spin is ready.';
  } else {
    const hrs = Math.ceil((DAILY_SPIN_COOLDOWN_MS - elapsed) / (60 * 60 * 1000));
    btn.disabled = true;
    btn.querySelector('span').textContent = 'Daily Spin Used';
    statusEl.textContent = `Next lucky spin unlocks in ~${hrs}h.`;
  }
}

export function renderCrush() {
  const s = appState.session;
  if (!s) return;

  const crushCount = s.messages.filter((m) => m.connection === 'Crush').length;
  const admirerCount = s.messages.filter(
    (m) => m.connection === 'Admirer' || m.connection === 'Secret Admirer'
  ).length;
  const friendCount = s.messages.filter(
    (m) => m.connection === 'Friend' || m.connection === 'Close Friend'
  ).length;
  const classmateCount = s.messages.filter((m) => m.connection === 'Classmate').length;

  document.getElementById('radar-crush').textContent = String(crushCount);
  document.getElementById('radar-admirer').textContent = String(admirerCount);
  document.getElementById('radar-friend').textContent = String(friendCount);
  document.getElementById('radar-classmate').textContent = String(classmateCount);

  const list = document.getElementById('crush-messages-list');
  if (!list) return;
  list.innerHTML = '';

  const romantic = s.messages.filter((m) =>
    ['Crush', 'Admirer', 'Secret Admirer'].includes(m.connection)
  );

  if (romantic.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'console-card empty-state';
    const title = document.createElement('h3');
    title.className = 'state-title';
    title.textContent = 'No Crush or Admirer signals yet';
    const desc = document.createElement('p');
    desc.className = 'state-desc';
    desc.textContent =
      'When someone sends a confession tagged Crush or Admirer, it appears here automatically.';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-tonal btn-sm';
    btn.textContent = 'Open Inbox';
    btn.addEventListener('click', () => navigateTo('messages'));
    empty.append(title, desc, btn);
    list.appendChild(empty);
    return;
  }

  romantic.forEach((msg) => {
    const card = document.createElement('article');
    card.className = 'console-card message-card';

    const top = document.createElement('div');
    top.className = 'message-top';
    const rel = document.createElement('span');
    rel.textContent = `${msg.connection} Signal`;
    const time = document.createElement('span');
    time.textContent = formatDateTime(msg.createdAt);
    top.append(rel, time);

    const body = document.createElement('p');
    body.className = 'message-body-text';
    body.textContent = msg.message;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-secondary btn-sm';
    btn.textContent = 'View Clue & Reply in Inbox';
    btn.addEventListener('click', () => navigateTo('messages'));

    card.append(top, body, btn);
    list.appendChild(card);
  });
}

async function handleDailySpin() {
  const s = appState.session;
  if (!s || appState.isSpinning) return;
  if (Date.now() - (s.last_spin_at || 0) < DAILY_SPIN_COOLDOWN_MS) {
    showToast('Daily spin already claimed today.');
    return;
  }

  appState.isSpinning = true;
  const btn = document.getElementById('daily-spin-btn');
  const wheel = document.getElementById('spin-wheel');
  btn.disabled = true;

  let wonCoins = rollWeightedSpinCoins();
  try {
    const res = await apiRequest('/api/spin', {
      method: 'POST',
      body: JSON.stringify({ uid: getEffectiveUid() }),
    });
    if (typeof res.reward === 'number') wonCoins = res.reward;
  } catch {
    sendWebhookEvent('/spin', {
      event: 'daily_spin',
      uid: getEffectiveUid(),
      reward: wonCoins,
    }).catch(() => {});
  }

  appState.spinAngle += 1440 + Math.floor(Math.random() * 360);
  wheel.style.transform = `rotate(${appState.spinAngle}deg)`;

  window.setTimeout(() => {
    s.coins += wonCoins;
    s.last_spin_at = Date.now();
    saveSession();
    appState.isSpinning = false;
    notifyStateChange();
    showToast(`Daily Spin rewarded ${wonCoins} Coins!`);
  }, 1650);
}

export function initHome() {
  document.getElementById('copy-link-btn')?.addEventListener('click', () => {
    copyText(getSecretLink(), 'Secret confession link copied!');
  });

  document.getElementById('open-test-link-btn')?.addEventListener('click', () => {
    window.location.assign(`./?u=${encodeURIComponent(getEffectiveUid())}`);
  });

  document.getElementById('quick-target-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = document.getElementById('quick-target-input')?.value.trim().replace(/^@+/, '');
    if (!raw) {
      showToast('Enter a recipient Telegram UID or username.');
      return;
    }
    window.location.assign(`./?u=${encodeURIComponent(raw)}`);
  });

  document.querySelectorAll('.metric-card[data-jump-module]').forEach((card) => {
    card.addEventListener('click', () => {
      navigateTo(card.dataset.jumpModule);
    });
  });

  document.getElementById('radar-scan-btn')?.addEventListener('click', () => {
    const sweep = document.getElementById('radar-sweep');
    sweep.classList.remove('is-scanning');
    void sweep.offsetWidth;
    sweep.classList.add('is-scanning');
    showToast('Crush Match signals scanned.');
  });

  document.getElementById('daily-spin-btn')?.addEventListener('click', handleDailySpin);
}
