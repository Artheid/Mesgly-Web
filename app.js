const API_BASE = 'https://mesgly-api.artheid.workers.dev';
const PROD_BASE_URL = 'https://mesgly.artheid.workers.dev';
const SESSION_KEY = 'mesgly_web_session';
const REPLY_COST = 20;
const CLUE_UNLOCK_COST = 15;
const DAILY_SPIN_COOLDOWN_MS = 24 * 60 * 60 * 1000;

const FALLBACK_PROMPTS = [
  'তোর ক্রাশ কে রে? 🤫',
  'একটা সত্যি কথা বল যা কাউকে বলিসনি 🤐',
  'আমার কোন জিনিসটা তোর সবচেয়ে ভালো লাগে? ✨',
  'আমাকে নিয়ে তোর প্রথম ইম্প্রেশন কী ছিল? 👀',
  'যদি আমাকে একটা গোপন উপদেশ দিতে পারতি, কী দিতি? 💭',
];

const COIN_PACKS = [
  { id: 'coin_pocket', type: 'coin', name: 'Pocket Trial', priceBdt: 25, coins: 150, desc: 'Starter confession boost' },
  { id: 'coin_student', type: 'coin', name: 'Student Favorite', priceBdt: 50, coins: 400, desc: 'Great for clues & replies' },
  { id: 'coin_pro', type: 'coin', name: 'Pro Package', priceBdt: 100, coins: 1000, desc: 'Full inbox insights & gifting' },
  { id: 'coin_whale', type: 'coin', name: 'Mega Whale Pack', priceBdt: 200, coins: 2500, desc: 'High-volume coin reserve' },
  { id: 'coin_ultimate', type: 'coin', name: 'Ultimate Balance Pack', priceBdt: 500, coins: 7000, desc: 'Maximum Mesgly wallet pack' },
];

const VIP_PASSES = [
  { id: 'vip_3d', type: 'vip', name: '3-Day Weekend Mini Pass', priceBdt: 25, days: 3, desc: 'Weekend VIP clue previews' },
  { id: 'vip_7d', type: 'vip', name: '7-Day Weekly VIP Pass', priceBdt: 50, days: 7, desc: '7 days of priority VIP perks' },
  { id: 'vip_14d', type: 'vip', name: '14-Day Bi-Weekly Pass', priceBdt: 80, days: 14, desc: 'Bi-weekly VIP badge & clues' },
  { id: 'vip_30d', type: 'vip', name: '30-Day Monthly Supreme Pass', priceBdt: 140, days: 30, desc: 'All hints unlocked + VIP Gold Badge' },
  { id: 'vip_90d', type: 'vip', name: '90-Day Semester Pass', priceBdt: 350, days: 90, desc: 'Full semester supreme VIP access' },
];

const MODULE_TITLES = {
  home: 'Home Dashboard',
  messages: 'People Messages',
  chatbot: 'Mesgly Chatbot',
  shop: 'Coin Shop & Wallet',
  leaderboard: 'Leaderboards',
  profile: 'Profile & Telegram Connect',
  admin: 'Master Admin Center',
};

const appState = {
  session: null,
  activeModule: 'home',
  msgFilter: 'all',
  shopTab: 'coins',
  selectedPackage: COIN_PACKS[0],
  lbTab: 'messages',
  leaderboardData: { messages: [], rich: [] },
  chatHistory: [],
  spinAngle: 0,
  isSpinning: false,
  otpContext: null,
  replyMessageId: null,
  adminCoinTarget: null,
  adminCoinMode: 'add',
  adminState: {
    maintenance: false,
    ads: true,
    users: [],
    orders: [],
  },
  confession: {
    targetParam: '',
    targetId: '',
    recipientName: '',
    prompts: [...FALLBACK_PROMPTS],
    promptIndex: 0,
    connection: null,
    gender: null,
    isSubmitting: false,
  },
};

/* ============================================================
   UTILITIES & API HELPERS
   ============================================================ */
function generateSessionId() {
  if (window.crypto && typeof window.crypto.randomUUID === 'function') {
    return `ms_${window.crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  return `ms_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

function getInitial(name) {
  const cleaned = String(name || 'M').trim();
  return cleaned ? Array.from(cleaned)[0].toUpperCase() : 'M';
}

function showToast(message) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const item = document.createElement('div');
  item.className = 'toast-item';
  item.textContent = message;
  container.appendChild(item);
  window.setTimeout(() => {
    item.remove();
  }, 3200);
}

async function copyText(text, successMsg = 'Copied to clipboard!') {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const temp = document.createElement('textarea');
      temp.value = text;
      temp.style.position = 'fixed';
      temp.style.opacity = '0';
      document.body.appendChild(temp);
      temp.select();
      document.execCommand('copy');
      temp.remove();
    }
    showToast(successMsg);
  } catch {
    showToast('Copy failed. Please copy manually from the field.');
  }
}

async function apiRequest(path, options = {}) {
  const headers = {
    Accept: 'application/json',
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(appState.session
      ? {
          'X-Mesgly-Session': appState.session.sessionId,
          'X-User-UID': appState.session.telegram_uid || appState.session.sessionId,
        }
      : {}),
    ...(options.headers || {}),
  };

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok || (data && data.ok === false)) {
    const errMessage =
      (data && (data.error || data.message)) ||
      `Request failed (${response.status})`;
    const error = new Error(errMessage);
    error.status = response.status;
    error.data = data;
    throw error;
  }

  return data || {};
}

function formatDateTime(ts) {
  if (!ts) return 'Just now';
  try {
    return new Date(ts).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Recently';
  }
}

/* ============================================================
   LOCALSTORAGE SESSION CACHE (mesgly_web_session)
   ============================================================ */
function createDefaultSession() {
  return {
    sessionId: generateSessionId(),
    welcome_claimed: false,
    is_connected: false,
    telegram_uid: null,
    name: 'Guest User',
    username: '',
    coins: 0,
    is_vip: false,
    vip_tier: null,
    is_admin: false,
    last_spin_at: 0,
    messages: [],
    orders: [],
  };
}

function loadSession() {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return { session: createDefaultSession(), isFirstVisit: true };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return { session: createDefaultSession(), isFirstVisit: true };
    }
    const merged = {
      ...createDefaultSession(),
      ...parsed,
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      orders: Array.isArray(parsed.orders) ? parsed.orders : [],
    };
    return { session: merged, isFirstVisit: !merged.welcome_claimed };
  } catch {
    return { session: createDefaultSession(), isFirstVisit: true };
  }
}

function saveSession() {
  if (!appState.session) return;
  try {
    window.localStorage.setItem(SESSION_KEY, JSON.stringify(appState.session));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function getEffectiveUid() {
  const s = appState.session;
  if (!s) return 'guest';
  return s.is_connected && s.telegram_uid ? String(s.telegram_uid) : s.sessionId;
}

function getSecretLink() {
  return `${PROD_BASE_URL}/?u=${encodeURIComponent(getEffectiveUid())}`;
}

/* ============================================================
   MODAL HELPERS
   ============================================================ */
function openModal(id) {
  const el = document.getElementById(id);
  if (el) el.hidden = false;
}

function closeModal(id) {
  const el = document.getElementById(id);
  if (el) el.hidden = true;
}

/* ============================================================
   MODE 1: PUBLIC CONFESSION SENDER (?u={UID})
   ============================================================ */
function normalizePrompts(rawPrompts) {
  if (!Array.isArray(rawPrompts) || rawPrompts.length === 0) {
    return [...FALLBACK_PROMPTS];
  }
  const list = rawPrompts
    .map((item) => {
      if (typeof item === 'string') return item.trim();
      if (item && typeof item === 'object') {
        return String(item.text || item.prompt || item.question || '').trim();
      }
      return '';
    })
    .filter(Boolean);
  return list.length ? list : [...FALLBACK_PROMPTS];
}

function renderConfAvatar(name, avatarUrl) {
  const wrap = document.getElementById('conf-avatar');
  if (!wrap) return;
  wrap.innerHTML = '';
  const span = document.createElement('span');
  span.id = 'conf-initial';
  span.textContent = getInitial(name);

  if (avatarUrl && /^https?:\/\//i.test(avatarUrl)) {
    const img = document.createElement('img');
    img.src = avatarUrl;
    img.alt = `${name} avatar`;
    img.referrerPolicy = 'no-referrer';
    img.addEventListener('error', () => {
      wrap.innerHTML = '';
      wrap.appendChild(span);
    });
    wrap.appendChild(img);
  } else {
    wrap.appendChild(span);
  }
}

function showConfSubState(stateName) {
  document.getElementById('conf-loading').hidden = stateName !== 'loading';
  document.getElementById('conf-error').hidden = stateName !== 'error';
  document.getElementById('conf-form-wrap').hidden = stateName !== 'form';
  document.getElementById('conf-success').hidden = stateName !== 'success';
}

async function initConfessionMode(targetUser) {
  document.getElementById('confession-app').hidden = false;
  document.getElementById('dashboard-app').hidden = true;

  appState.confession.targetParam = targetUser;
  showConfSubState('loading');

  try {
    const data = await apiRequest(`/api/form?u=${encodeURIComponent(targetUser)}`, {
      method: 'GET',
    });
    const profile = data.user || data.profile || data || {};
    const displayName = String(
      profile.name ||
        profile.displayName ||
        profile.firstName ||
        profile.first_name ||
        profile.username ||
        targetUser
    ).trim();
    const handle = profile.username
      ? `@${String(profile.username).replace(/^@+/, '')}`
      : '';

    appState.confession.targetId = String(profile.id || profile.u || profile.userId || targetUser);
    appState.confession.recipientName = displayName || targetUser;
    appState.confession.prompts = normalizePrompts(
      data.prompts || data.questions || data.suggestions || profile.prompts
    );

    const idx = Math.floor(Math.random() * appState.confession.prompts.length);
    appState.confession.promptIndex = idx;
    document.getElementById('conf-prompt-text').textContent = appState.confession.prompts[idx];
    document.getElementById('conf-recipient-name').textContent = appState.confession.recipientName;

    const handleEl = document.getElementById('conf-recipient-handle');
    if (handle && handle.toLowerCase() !== displayName.toLowerCase()) {
      handleEl.textContent = handle;
      handleEl.hidden = false;
    } else {
      handleEl.hidden = true;
    }

    renderConfAvatar(appState.confession.recipientName, profile.avatar || profile.photoUrl);
    document.title = `Send anonymous messages to ${appState.confession.recipientName}! — Mesgly`;
    showConfSubState('form');
  } catch (err) {
    document.getElementById('conf-error-text').textContent =
      err.message || 'Could not load this secret profile.';
    showConfSubState('error');
  }
}

function bindConfessionEvents() {
  const diceBtn = document.getElementById('conf-dice-btn');
  const promptEl = document.getElementById('conf-prompt-text');
  const msgEl = document.getElementById('conf-message');
  const countEl = document.getElementById('conf-char-count');
  const form = document.getElementById('conf-form');
  const errEl = document.getElementById('conf-submit-error');
  const submitBtn = document.getElementById('conf-submit-btn');
  const submitLabel = document.getElementById('conf-submit-label');
  const tagChips = Array.from(document.querySelectorAll('#conf-form .tag-chip'));

  diceBtn?.addEventListener('click', () => {
    const prompts = appState.confession.prompts;
    if (prompts.length > 1) {
      let next = appState.confession.promptIndex;
      while (next === appState.confession.promptIndex) {
        next = Math.floor(Math.random() * prompts.length);
      }
      appState.confession.promptIndex = next;
    }
    diceBtn.classList.remove('is-rolling');
    void diceBtn.offsetWidth;
    diceBtn.classList.add('is-rolling');
    promptEl.classList.add('is-swapping');
    window.setTimeout(() => {
      promptEl.textContent = prompts[appState.confession.promptIndex] || FALLBACK_PROMPTS[0];
      promptEl.classList.remove('is-swapping');
      diceBtn.classList.remove('is-rolling');
    }, 140);
  });

  msgEl?.addEventListener('input', () => {
    countEl.textContent = String(msgEl.value.length);
    errEl.hidden = true;
  });

  tagChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      const group = chip.dataset.group;
      const val = chip.dataset.value;
      if (!group || !val) return;
      const nextVal = appState.confession[group] === val ? null : val;
      appState.confession[group] = nextVal;
      tagChips.forEach((c) => {
        if (c.dataset.group !== group) return;
        const active = c.dataset.value === nextVal;
        c.classList.toggle('is-selected', active);
        c.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
    });
  });

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (appState.confession.isSubmitting) return;
    const text = msgEl.value.trim();
    if (!text) {
      errEl.textContent = 'দয়া করে আগে তোমার গোপন মেসেজটি লেখো!';
      errEl.hidden = false;
      msgEl.focus();
      return;
    }

    const nickname = document.getElementById('conf-nickname').value.trim();
    const payload = {
      u: appState.confession.targetId || appState.confession.targetParam,
      message: text,
      prompt: appState.confession.prompts[appState.confession.promptIndex] || '',
    };
    if (nickname) payload.nickname = nickname;
    if (appState.confession.connection) payload.connection = appState.confession.connection;
    if (appState.confession.gender) payload.gender = appState.confession.gender;

    appState.confession.isSubmitting = true;
    submitBtn.disabled = true;
    submitLabel.textContent = 'Sending... ⏳';

    try {
      await apiRequest('/api/send', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      form.reset();
      countEl.textContent = '0';
      appState.confession.connection = null;
      appState.confession.gender = null;
      tagChips.forEach((c) => {
        c.classList.remove('is-selected');
        c.setAttribute('aria-pressed', 'false');
      });
      showConfSubState('success');
    } catch (err) {
      errEl.textContent = err.message || 'Could not send message. Please try again.';
      errEl.hidden = false;
    } finally {
      appState.confession.isSubmitting = false;
      submitBtn.disabled = false;
      submitLabel.textContent = 'Send Anonymous Message 🤫';
    }
  });

  document.getElementById('conf-retry-btn')?.addEventListener('click', () => {
    if (appState.confession.targetParam) {
      initConfessionMode(appState.confession.targetParam);
    }
  });

  document.getElementById('conf-another-btn')?.addEventListener('click', () => {
    showConfSubState('form');
    msgEl.focus();
  });
}

/* ============================================================
   MODE 2: DASHBOARD RENDERING & MODULES
   ============================================================ */
function toggleDrawer(open) {
  const sidebar = document.getElementById('app-sidebar');
  const backdrop = document.getElementById('drawer-backdrop');
  const fab = document.getElementById('mobile-menu-fab');
  if (!sidebar || !backdrop) return;
  sidebar.classList.toggle('is-open', open);
  backdrop.hidden = !open;
  if (fab) fab.setAttribute('aria-expanded', open ? 'true' : 'false');
}

function switchModule(moduleId) {
  if (moduleId === 'admin' && !appState.session?.is_admin) {
    showToast('Admin authorization required.');
    return;
  }

  appState.activeModule = moduleId;
  document.querySelectorAll('.module-view').forEach((sec) => {
    sec.hidden = sec.id !== `module-${moduleId}`;
  });
  document.querySelectorAll('.sidebar-nav .nav-item').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.module === moduleId);
  });

  const titleEl = document.getElementById('active-module-title');
  if (titleEl) titleEl.textContent = MODULE_TITLES[moduleId] || 'Mesgly';

  toggleDrawer(false);

  if (moduleId === 'messages') renderMessages();
  if (moduleId === 'shop') renderShop();
  if (moduleId === 'leaderboard') loadLeaderboard();
  if (moduleId === 'profile') renderProfile();
  if (moduleId === 'admin') loadAdminCenter();
}

function renderGlobalChrome() {
  const s = appState.session;
  if (!s) return;

  const initial = getInitial(s.name);
  document.getElementById('sidebar-avatar').textContent = initial;
  document.getElementById('sidebar-user-name').textContent = s.name;
  document.getElementById('sidebar-verified-icon').hidden = !s.is_connected;
  document.getElementById('sidebar-user-sub').textContent = `${
    s.is_connected ? '@' + (s.username || s.telegram_uid) : 'Not linked'
  } · ${s.coins} Coins`;

  document.getElementById('header-coins-value').textContent = String(s.coins);
  const connectBtn = document.getElementById('header-connect-btn');
  connectBtn.textContent = s.is_connected ? 'Telegram Linked ✓' : 'Connect Telegram';

  document.getElementById('nav-msg-count').textContent = String(s.messages.length);
  document.getElementById('nav-admin-btn').hidden = !s.is_admin;

  // Home stats
  document.getElementById('stat-coins').textContent = String(s.coins);
  document.getElementById('stat-messages').textContent = String(s.messages.length);
  document.getElementById('stat-tier').textContent = s.is_vip
    ? s.vip_tier || 'VIP Supreme'
    : 'Standard';
  document.getElementById('stat-tier-sub').textContent = s.is_vip
    ? 'VIP perks active'
    : 'Upgrade in Coin Shop';
  document.getElementById('stat-binding').textContent = s.is_connected
    ? 'Locked (1-to-1)'
    : 'Unbound';
  document.getElementById('stat-binding-sub').textContent = s.is_connected
    ? `UID: ${s.telegram_uid}`
    : 'Connect in Profile';

  document.getElementById('secret-link-input').value = getSecretLink();
  document.getElementById('secret-link-hint').textContent = s.is_connected
    ? 'Permanently bound to your Telegram UID. Share anywhere for instant confessions!'
    : 'Connect Telegram in Profile to permanently bind this URL to your Telegram UID.';

  // Crush Radar Breakdown
  const counts = { Crush: 0, 'Secret Admirer': 0, 'Close Friend': 0, Classmate: 0 };
  s.messages.forEach((m) => {
    if (m.connection && counts[m.connection] !== undefined) counts[m.connection] += 1;
  });
  document.getElementById('radar-crush').textContent = String(counts.Crush);
  document.getElementById('radar-admirer').textContent = String(counts['Secret Admirer']);
  document.getElementById('radar-friend').textContent = String(counts['Close Friend']);
  document.getElementById('radar-classmate').textContent = String(counts.Classmate);

  // Spin cooldown status
  updateSpinUI();
  renderProfile();
  renderTransferGate();
}

function updateSpinUI() {
  const s = appState.session;
  const btn = document.getElementById('daily-spin-btn');
  const statusEl = document.getElementById('spin-status-text');
  if (!s || !btn || !statusEl) return;

  const elapsed = Date.now() - (s.last_spin_at || 0);
  if (elapsed >= DAILY_SPIN_COOLDOWN_MS) {
    btn.disabled = false;
    btn.textContent = 'Spin Now (0–500 Coins)';
    statusEl.textContent = 'Your daily lucky spin is ready!';
  } else {
    const remainingHrs = Math.ceil((DAILY_SPIN_COOLDOWN_MS - elapsed) / (60 * 60 * 1000));
    btn.disabled = true;
    btn.textContent = 'Next Spin Locked';
    statusEl.textContent = `Next daily spin unlocks in ~${remainingHrs}h.`;
  }
}

async function handleDailySpin() {
  const s = appState.session;
  if (!s || appState.isSpinning) return;
  const elapsed = Date.now() - (s.last_spin_at || 0);
  if (elapsed < DAILY_SPIN_COOLDOWN_MS) {
    showToast('Daily spin already used today.');
    return;
  }

  appState.isSpinning = true;
  const btn = document.getElementById('daily-spin-btn');
  const wheel = document.getElementById('spin-wheel');
  btn.disabled = true;

  let wonCoins = Math.floor(Math.random() * 501);
  try {
    const res = await apiRequest('/api/spin', {
      method: 'POST',
      body: JSON.stringify({ uid: getEffectiveUid() }),
    });
    if (typeof res.reward === 'number') wonCoins = res.reward;
  } catch {
    // Graceful client spin reward if offline/preview
  }

  appState.spinAngle += 1440 + Math.floor(Math.random() * 360);
  wheel.style.transform = `rotate(${appState.spinAngle}deg)`;

  window.setTimeout(() => {
    s.coins += wonCoins;
    s.last_spin_at = Date.now();
    saveSession();
    renderGlobalChrome();
    appState.isSpinning = false;
    showToast(`🎉 You won ${wonCoins} Coins from Daily Spin!`);
  }, 1650);
}

/* ============================================================
   MODULE 2: PEOPLE MESSAGES (CLUE UNLOCKER + 20-COIN REPLY)
   ============================================================ */
async function syncInboxFromBrain() {
  const s = appState.session;
  if (!s) return;
  try {
    const res = await apiRequest(`/api/messages?u=${encodeURIComponent(getEffectiveUid())}`, {
      method: 'GET',
    });
    if (Array.isArray(res.messages)) {
      s.messages = res.messages.map((m, idx) => ({
        id: m.id || `msg_${idx}_${Date.now()}`,
        prompt: m.prompt || 'Anonymous Confession',
        message: m.message || m.text || '',
        nickname: m.nickname || '',
        connection: m.connection || '',
        gender: m.gender || '',
        createdAt: m.createdAt || m.timestamp || Date.now(),
        clueUnlocked: Boolean(m.clueUnlocked || s.is_vip),
        replyText: m.replyText || '',
      }));
      saveSession();
      renderGlobalChrome();
    }
  } catch {
    // Keep cached inbox if Brain endpoint returns empty/unavailable
  }
  renderMessages();
}

function renderMessages() {
  const container = document.getElementById('messages-list');
  const s = appState.session;
  if (!container || !s) return;

  container.innerHTML = '';

  const filtered = s.messages.filter((m) => {
    if (appState.msgFilter === 'unlocked') return m.clueUnlocked || s.is_vip;
    if (appState.msgFilter === 'locked') return !m.clueUnlocked && !s.is_vip;
    return true;
  });

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'glass-panel empty-state';
    const title = document.createElement('h3');
    title.className = 'state-title';
    title.textContent = 'No confessions in this view yet';
    const desc = document.createElement('p');
    desc.className = 'state-desc';
    desc.textContent =
      'Share your secret link from Home Dashboard or click "Test Confession" to preview how anonymous messages look.';
    empty.append(title, desc);
    container.appendChild(empty);
    return;
  }

  filtered.forEach((msg) => {
    const card = document.createElement('article');
    card.className = 'glass-panel message-card';

    const top = document.createElement('div');
    top.className = 'message-top';
    const tagHint = document.createElement('span');
    tagHint.textContent = msg.clueUnlocked || s.is_vip ? '🔓 Clue Unlocked' : '🔒 Clue Locked';
    const timeEl = document.createElement('span');
    timeEl.textContent = formatDateTime(msg.createdAt);
    top.append(tagHint, timeEl);

    const promptEl = document.createElement('p');
    promptEl.className = 'message-prompt-label';
    promptEl.textContent = msg.prompt || 'Secret Confession';

    const bodyEl = document.createElement('p');
    bodyEl.className = 'message-body-text';
    bodyEl.textContent = msg.message;

    const clueBox = document.createElement('div');
    clueBox.className = 'clue-box';
    if (msg.clueUnlocked || s.is_vip) {
      const parts = [];
      if (msg.connection) parts.push(`Connection: ${msg.connection}`);
      if (msg.gender) parts.push(`Gender: ${msg.gender}`);
      if (msg.nickname) parts.push(`Nickname: ${msg.nickname}`);
      clueBox.textContent =
        parts.length > 0 ? parts.join(' · ') : 'Sender did not attach optional tags.';
    } else {
      clueBox.textContent = `Sender hints hidden. Unlock for ${CLUE_UNLOCK_COST} Coins (Free with VIP Supreme).`;
    }

    card.append(top, promptEl, bodyEl, clueBox);

    if (msg.replyText) {
      const replyDiv = document.createElement('div');
      replyDiv.className = 'reply-preview';
      replyDiv.textContent = `Your Reply: ${msg.replyText}`;
      card.appendChild(replyDiv);
    }

    const actions = document.createElement('div');
    actions.className = 'message-actions';

    if (!msg.clueUnlocked && !s.is_vip) {
      const unlockBtn = document.createElement('button');
      unlockBtn.type = 'button';
      unlockBtn.className = 'btn-secondary btn-sm';
      unlockBtn.textContent = `Unlock Clue (${CLUE_UNLOCK_COST} 🪙)`;
      unlockBtn.addEventListener('click', () => unlockMessageClue(msg.id));
      actions.appendChild(unlockBtn);
    }

    const replyBtn = document.createElement('button');
    replyBtn.type = 'button';
    replyBtn.className = 'btn-accent-outline btn-sm';
    replyBtn.textContent = `Reply (${REPLY_COST} 🪙)`;
    replyBtn.addEventListener('click', () => openReplyModal(msg));
    actions.appendChild(replyBtn);

    card.appendChild(actions);
    container.appendChild(card);
  });
}

function unlockMessageClue(msgId) {
  const s = appState.session;
  const msg = s.messages.find((m) => m.id === msgId);
  if (!msg) return;
  if (s.coins < CLUE_UNLOCK_COST) {
    showToast(`Need ${CLUE_UNLOCK_COST} Coins to unlock clue.`);
    switchModule('shop');
    return;
  }
  s.coins -= CLUE_UNLOCK_COST;
  msg.clueUnlocked = true;
  saveSession();
  renderGlobalChrome();
  renderMessages();
  showToast('🔓 Sender clue unlocked!');
}

function openReplyModal(msg) {
  appState.replyMessageId = msg.id;
  document.getElementById('reply-context-preview').textContent = `"${msg.message.slice(0, 90)}${
    msg.message.length > 90 ? '...' : ''
  }"`;
  document.getElementById('reply-text-input').value = '';
  document.getElementById('reply-modal-error').hidden = true;
  openModal('modal-reply');
}

async function handleReplySubmit(e) {
  e.preventDefault();
  const s = appState.session;
  const errEl = document.getElementById('reply-modal-error');
  const replyText = document.getElementById('reply-text-input').value.trim();

  if (!replyText) {
    errEl.textContent = 'Please write a reply message.';
    errEl.hidden = false;
    return;
  }
  if (s.coins < REPLY_COST) {
    errEl.textContent = `Insufficient balance. Paid replies cost ${REPLY_COST} Coins.`;
    errEl.hidden = false;
    return;
  }

  try {
    await apiRequest('/api/reply', {
      method: 'POST',
      body: JSON.stringify({
        uid: getEffectiveUid(),
        messageId: appState.replyMessageId,
        reply: replyText,
      }),
    });
  } catch {
    // Allow local persistence when testing in standalone preview
  }

  s.coins -= REPLY_COST;
  const targetMsg = s.messages.find((m) => m.id === appState.replyMessageId);
  if (targetMsg) targetMsg.replyText = replyText;
  saveSession();
  renderGlobalChrome();
  renderMessages();
  closeModal('modal-reply');
  showToast(`Reply sent! (${REPLY_COST} Coins deducted)`);
}

function addSampleConfession() {
  const s = appState.session;
  const samplePool = [
    {
      prompt: 'তোর ক্রাশ কে রে? 🤫',
      message: 'তোমাকে ক্লাসে প্রথম দেখার পর থেকেই অনেক ভালো লাগে, কখনো বলতে পারিনি!',
      connection: 'Crush',
      gender: 'Girl',
      nickname: 'Blue Sky',
    },
    {
      prompt: 'একটা সত্যি কথা বল যা কাউকে বলিসনি 🤐',
      message: 'তুই যখন হাসিস, তখন পুরো আড্ডাটা জমে যায়। সবসময় ভালো থাকিস।',
      connection: 'Close Friend',
      gender: 'Boy',
      nickname: '',
    },
  ];
  const pick = samplePool[Math.floor(Math.random() * samplePool.length)];
  s.messages.unshift({
    id: `msg_${Date.now()}`,
    ...pick,
    createdAt: Date.now(),
    clueUnlocked: false,
    replyText: '',
  });
  saveSession();
  renderGlobalChrome();
  renderMessages();
  showToast('Test confession added to your inbox!');
}

/* ============================================================
   MODULE 3: INTERACTIVE @MESGLYBOT WEB CHAT
   ============================================================ */
function appendChatBubble(sender, text) {
  const feed = document.getElementById('chat-feed');
  if (!feed) return;
  const div = document.createElement('div');
  div.className = `chat-bubble ${sender}`;
  div.textContent = text;
  feed.appendChild(div);
  feed.scrollTop = feed.scrollHeight;
}

function getBotResponse(inputText) {
  const cmd = inputText.trim().toLowerCase();
  const s = appState.session;

  if (cmd === '/start') {
    return `Welcome to @MesglyBot Web Simulator!\nYour current wallet has ${s.coins} Coins.\nUse /link to view your secret link or open Telegram for real OTP codes.`;
  }
  if (cmd === '/link') {
    return `Your Mesgly Secret Link:\n${getSecretLink()}\n\nStatus: ${
      s.is_connected ? 'Permanently bound (1-to-1)' : 'Guest session (Connect Telegram in Profile to lock)'
    }`;
  }
  if (cmd === '/balance') {
    return `🪙 Wallet Balance: ${s.coins} Coins\n👑 VIP Tier: ${
      s.is_vip ? s.vip_tier || 'Active' : 'Standard'
    }`;
  }
  if (cmd === '/otp') {
    return `🔐 OTP Codes are generated directly inside real @MesglyBot on Telegram (https://t.me/MesglyBot) when you trigger Telegram Connect, Ownership Transfer, or Coin Transfer.`;
  }
  if (cmd === '/help') {
    return `Available commands:\n/start — Overview\n/link — Your secret URL\n/balance — Check Coins & VIP\n/otp — Security & 1-to-1 binding info`;
  }
  return `🤖 @MesglyBot received: "${inputText}"\nTry /link, /balance, /otp, or tap "Open in Telegram" to chat directly on Telegram.`;
}

function initChatbot() {
  if (appState.chatHistory.length === 0) {
    appendChatBubble(
      'bot',
      '👋 Hey! I am @MesglyBot.\nUse the quick commands below or type a message to manage your secret link, balance, and Telegram OTP flow.'
    );
    appState.chatHistory.push('init');
  }
}

/* ============================================================
   MODULE 4: 10-TIER SHOP, BKASH/NAGAD CHECKOUT & COIN TRANSFER
   ============================================================ */
function renderShop() {
  const coinsGrid = document.getElementById('coin-packs-grid');
  const vipGrid = document.getElementById('vip-packs-grid');

  document.getElementById('shop-panel-coins').hidden = appState.shopTab !== 'coins';
  document.getElementById('shop-panel-vip').hidden = appState.shopTab !== 'vip';
  document.getElementById('shop-panel-transfer').hidden = appState.shopTab !== 'transfer';
  document.getElementById('checkout-panel').hidden = appState.shopTab === 'transfer';

  const renderPackageList = (list, targetEl) => {
    if (!targetEl) return;
    targetEl.innerHTML = '';
    list.forEach((pack) => {
      const card = document.createElement('div');
      card.className = `pack-card${appState.selectedPackage?.id === pack.id ? ' is-selected' : ''}`;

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

      const benefit = document.createElement('p');
      benefit.className = 'pack-benefit';
      benefit.textContent = pack.desc;

      info.append(title, reward, benefit);

      const footer = document.createElement('div');
      footer.className = 'pack-footer';

      const price = document.createElement('span');
      price.className = 'pack-price';
      price.textContent = `${pack.priceBdt} BDT`;

      const selectBtn = document.createElement('button');
      selectBtn.type = 'button';
      selectBtn.className =
        appState.selectedPackage?.id === pack.id ? 'btn-primary btn-sm' : 'btn-secondary btn-sm';
      selectBtn.textContent =
        appState.selectedPackage?.id === pack.id ? 'Selected ✓' : 'Select';
      selectBtn.addEventListener('click', () => {
        appState.selectedPackage = pack;
        renderShop();
        document.getElementById('checkout-panel').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });

      footer.append(price, selectBtn);
      card.append(info, footer);
      targetEl.appendChild(card);
    });
  };

  renderPackageList(COIN_PACKS, coinsGrid);
  renderPackageList(VIP_PASSES, vipGrid);

  const summary = document.getElementById('selected-pack-summary');
  if (summary && appState.selectedPackage) {
    const p = appState.selectedPackage;
    summary.textContent = `Selected: ${p.name} — Send ${p.priceBdt} BDT via bKash or Nagad and submit your TrxID below.`;
  }

  renderUserOrders();
  renderTransferGate();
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

  s.orders.forEach((order) => {
    const row = document.createElement('div');
    row.className = 'order-row';

    const left = document.createElement('span');
    left.textContent = `${order.packName} (${order.priceBdt} BDT · ${order.method})`;

    const trx = document.createElement('code');
    trx.className = 'allow-copy mono-code';
    trx.textContent = order.trxId;

    const status = document.createElement('strong');
    status.textContent = order.status || 'Pending';
    row.append(left, trx, status);
    listEl.appendChild(row);
  });
}

async function handleRechargeSubmit(e) {
  e.preventDefault();
  const s = appState.session;
  const pack = appState.selectedPackage;
  const errEl = document.getElementById('recharge-error');
  const method = document.getElementById('pay-method').value;
  const phone = document.getElementById('pay-sender-phone').value.trim();
  const trxId = document.getElementById('pay-trxid').value.trim();

  errEl.hidden = true;
  if (!pack) {
    errEl.textContent = 'Please select a Coin Pack or VIP Pass first.';
    errEl.hidden = false;
    return;
  }
  if (!phone || !trxId) {
    errEl.textContent = 'Enter both your sender phone number and Transaction ID (TrxID).';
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
    senderPhone: phone,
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
  showToast('Payment TrxID submitted! Pending admin verification.');
}

function renderTransferGate() {
  const s = appState.session;
  const lockedEl = document.getElementById('transfer-gate-locked');
  const formEl = document.getElementById('transfer-form');
  if (!s || !lockedEl || !formEl) return;

  const unlocked = Boolean(s.is_connected && s.telegram_uid);
  lockedEl.hidden = unlocked;
  formEl.hidden = !unlocked;
}

function updateTransferTaxPreview() {
  const amount = Math.max(0, Math.floor(Number(document.getElementById('transfer-amount').value) || 0));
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
    errEl.textContent = 'Connect your Telegram account first to unlock coin transfers.';
    errEl.hidden = false;
    return;
  }

  const recipient = document.getElementById('transfer-recipient').value.trim().replace(/^@+/, '');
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
    errEl.textContent = `Insufficient balance. You have ${s.coins} Coins.`;
    errEl.hidden = false;
    return;
  }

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
      return;
    }
  }

  const burn = Math.ceil(amount * 0.1);
  const net = amount - burn;
  openOtpModal({
    mode: 'transfer',
    title: 'Confirm Coin Transfer OTP',
    desc: `Sending ${amount} Coins to ${recipient} (${net} credited, ${burn} burned via 10% tax). Enter the 6-digit OTP from @MesglyBot.`,
    payload: { recipient, amount, net, burn },
  });
}

/* ============================================================
   MODULE 5: DUAL LEADERBOARDS
   ============================================================ */
async function loadLeaderboard() {
  const listEl = document.getElementById('leaderboard-list');
  if (!listEl) return;

  try {
    const res = await apiRequest('/api/leaderboard', { method: 'GET' });
    if (Array.isArray(res.mostMessages) || Array.isArray(res.richList)) {
      appState.leaderboardData.messages = res.mostMessages || [];
      appState.leaderboardData.rich = res.richList || [];
    }
  } catch {
    // Fallback to clean live-ranked list including current user
  }

  if (appState.leaderboardData.messages.length === 0) {
    const s = appState.session;
    appState.leaderboardData.messages = [
      { name: s.name, handle: s.username || 'you', score: s.messages.length, vip: s.is_vip },
    ];
  }
  if (appState.leaderboardData.rich.length === 0) {
    const s = appState.session;
    appState.leaderboardData.rich = [
      { name: s.name, handle: s.username || 'you', score: s.coins, vip: s.is_vip },
    ];
  }

  renderLeaderboard();
}

function renderLeaderboard() {
  const listEl = document.getElementById('leaderboard-list');
  if (!listEl) return;
  listEl.innerHTML = '';

  const rows = [...(appState.leaderboardData[appState.lbTab] || [])].sort(
    (a, b) => (b.score || 0) - (a.score || 0)
  );

  rows.forEach((entry, index) => {
    const row = document.createElement('div');
    row.className = 'lb-row';

    const rank = document.createElement('span');
    rank.className = 'lb-rank';
    rank.textContent = `#${index + 1}`;

    const avatar = document.createElement('div');
    avatar.className = 'avatar-sm';
    avatar.textContent = getInitial(entry.name);

    const info = document.createElement('div');
    info.className = 'lb-info';
    const nameEl = document.createElement('div');
    nameEl.className = 'lb-name';
    nameEl.textContent = `${entry.name}${entry.vip ? ' 👑' : ''}`;
    const subEl = document.createElement('div');
    subEl.className = 'lb-sub';
    subEl.textContent = entry.handle ? `@${String(entry.handle).replace(/^@+/, '')}` : 'Mesgly User';
    info.append(nameEl, subEl);

    const score = document.createElement('span');
    score.className = 'lb-score tabular-nums';
    score.textContent =
      appState.lbTab === 'messages'
        ? `${entry.score} msgs`
        : `${Number(entry.score || 0).toLocaleString()} 🪙`;

    row.append(rank, avatar, info, score);
    listEl.appendChild(row);
  });
}

/* ============================================================
   MODULE 6: PROFILE, TELEGRAM 1-TO-1 LOCK & OWNERSHIP TRANSFER
   ============================================================ */
function renderProfile() {
  const s = appState.session;
  if (!s) return;

  document.getElementById('profile-avatar').textContent = getInitial(s.name);
  document.getElementById('profile-display-name').textContent = s.name;
  document.getElementById('profile-verified-badge').hidden = !s.is_connected;
  document.getElementById('profile-vip-badge').hidden = !s.is_vip;
  document.getElementById('profile-username').textContent = s.username
    ? `@${String(s.username).replace(/^@+/, '')}`
    : 'No Telegram handle linked';

  document.getElementById('profile-uid').textContent = getEffectiveUid();
  document.getElementById('profile-lock-status').textContent = s.is_connected
    ? '1-to-1 Locked (is_connected: true)'
    : 'Not Linked (is_connected: false)';
  document.getElementById('profile-coins').textContent = `${s.coins} Coins`;
  document.getElementById('profile-bound-link').textContent = getSecretLink();

  document.getElementById('telegram-connect-box').hidden = s.is_connected;
  document.getElementById('telegram-locked-box').hidden = !s.is_connected;
}

function openOtpModal(config) {
  appState.otpContext = config;
  document.getElementById('otp-modal-title').textContent = config.title;
  document.getElementById('otp-modal-desc').textContent = config.desc;
  document.getElementById('otp-code-input').value = '';
  document.getElementById('otp-modal-error').hidden = true;
  openModal('modal-otp');
  window.setTimeout(() => document.getElementById('otp-code-input')?.focus(), 80);
}

async function handleTelegramConnectSubmit(e) {
  e.preventDefault();
  const errEl = document.getElementById('tg-connect-error');
  errEl.hidden = true;

  const identifier = document.getElementById('tg-connect-input').value.trim().replace(/^@+/, '');
  if (!identifier || /\s/.test(identifier)) {
    errEl.textContent = 'Enter a valid Telegram UID or username without spaces.';
    errEl.hidden = false;
    return;
  }

  const btn = document.getElementById('tg-send-otp-btn');
  btn.disabled = true;

  try {
    await apiRequest('/api/telegram/request-otp', {
      method: 'POST',
      body: JSON.stringify({
        identifier,
        sessionId: appState.session.sessionId,
      }),
    });
    openOtpModal({
      mode: 'connect',
      title: 'Verify Telegram 1-to-1 Binding',
      desc: `A 6-digit verification code was sent to @MesglyBot for "${identifier}". Enter it below to lock your 1-to-1 account.`,
      payload: { identifier },
    });
  } catch (err) {
    errEl.textContent = err.message || 'Could not request OTP from @MesglyBot.';
    errEl.hidden = false;
  } finally {
    btn.disabled = false;
  }
}

async function handleRequestUnlink() {
  const s = appState.session;
  if (!s.is_connected || !s.telegram_uid) return;

  try {
    await apiRequest('/api/telegram/request-unlink', {
      method: 'POST',
      body: JSON.stringify({
        uid: s.telegram_uid,
        sessionId: s.sessionId,
      }),
    });
    openOtpModal({
      mode: 'unlink',
      title: 'Confirm Ownership Transfer / Unlink',
      desc: '⚠️ Ownership transfer requested. Check @MesglyBot for your 6-digit security confirmation code to release this account lock.',
      payload: { uid: s.telegram_uid },
    });
  } catch (err) {
    showToast(err.message || 'Could not initiate ownership transfer.');
  }
}

async function handleOtpModalSubmit(e) {
  e.preventDefault();
  const ctx = appState.otpContext;
  if (!ctx) return;

  const errEl = document.getElementById('otp-modal-error');
  const otp = document.getElementById('otp-code-input').value.trim();
  errEl.hidden = true;

  if (!/^\d{6}$/.test(otp)) {
    errEl.textContent = 'Please enter the exact 6-digit numeric OTP code.';
    errEl.hidden = false;
    return;
  }

  const confirmBtn = document.getElementById('otp-confirm-btn');
  confirmBtn.disabled = true;

  try {
    const s = appState.session;

    if (ctx.mode === 'connect') {
      const data = await apiRequest('/api/telegram/verify-otp', {
        method: 'POST',
        body: JSON.stringify({
          identifier: ctx.payload.identifier,
          otp,
          sessionId: s.sessionId,
        }),
      });
      const user = data.user || data;
      s.is_connected = true;
      s.telegram_uid = String(user.uid || user.telegram_uid || user.id || ctx.payload.identifier);
      s.name = user.first_name || user.name || ctx.payload.identifier;
      s.username = user.username || '';
      if (typeof user.coins === 'number') s.coins = user.coins;
      s.is_vip = Boolean(user.is_vip);
      s.vip_tier = user.vip_tier || null;
      s.is_admin = Boolean(user.is_admin || user.role === 'admin');
      saveSession();
      renderGlobalChrome();
      closeModal('modal-otp');
      showToast('Telegram verified & locked 1-to-1!');
    } else if (ctx.mode === 'unlink') {
      await apiRequest('/api/telegram/confirm-unlink', {
        method: 'POST',
        body: JSON.stringify({
          uid: ctx.payload.uid,
          otp,
          sessionId: s.sessionId,
        }),
      });
      s.is_connected = false;
      s.telegram_uid = null;
      s.is_admin = false;
      s.name = 'Guest Session';
      s.username = '';
      saveSession();
      renderGlobalChrome();
      closeModal('modal-otp');
      showToast('Account lock released. Ownership transfer complete.');
    } else if (ctx.mode === 'transfer') {
      const res = await apiRequest('/api/transfer/confirm', {
        method: 'POST',
        body: JSON.stringify({
          senderUid: s.telegram_uid,
          recipient: ctx.payload.recipient,
          amount: ctx.payload.amount,
          otp,
        }),
      });
      s.coins = typeof res.senderCoins === 'number'
        ? res.senderCoins
        : Math.max(0, s.coins - ctx.payload.amount);
      saveSession();
      renderGlobalChrome();
      document.getElementById('transfer-form').reset();
      updateTransferTaxPreview();
      closeModal('modal-otp');
      showToast(
        `Sent ${ctx.payload.net} Coins to ${ctx.payload.recipient} (${ctx.payload.burn} Coins burned).`
      );
    }
  } catch (err) {
    errEl.textContent = err.message || 'Invalid or expired OTP code.';
    errEl.hidden = false;
  } finally {
    confirmBtn.disabled = false;
  }
}

async function syncTelegramProfile() {
  const s = appState.session;
  if (!s.is_connected || !s.telegram_uid) return;
  try {
    const data = await apiRequest(`/api/form?u=${encodeURIComponent(s.telegram_uid)}`, {
      method: 'GET',
    });
    const p = data.user || data.profile || data || {};
    if (p.name || p.firstName || p.first_name) {
      s.name = p.name || p.firstName || p.first_name;
    }
    if (p.username) s.username = p.username;
    if (typeof p.coins === 'number') s.coins = p.coins;
    if (typeof p.is_vip === 'boolean') s.is_vip = p.is_vip;
    if (typeof p.is_admin === 'boolean') s.is_admin = p.is_admin;
    saveSession();
    renderGlobalChrome();
    showToast('Profile synced with @MesglyBot!');
  } catch (err) {
    showToast(err.message || 'Could not sync right now.');
  }
}

/* ============================================================
   MODULE 7: MASTER ADMIN CENTER (ICON-ONLY + LONG-PRESS TOOLTIPS)
   ============================================================ */
function createSvgIcon(type) {
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');

  const path = document.createElementNS(svgNS, 'path');
  if (type === 'coins') {
    const circle = document.createElementNS(svgNS, 'circle');
    circle.setAttribute('cx', '12');
    circle.setAttribute('cy', '12');
    circle.setAttribute('r', '9');
    path.setAttribute('d', 'M14.5 9.5a2.5 2.5 0 0 0-5 0c0 2 5 1.5 5 3.5a2.5 2.5 0 0 1-5 0M12 6.5v11');
    svg.append(circle, path);
  } else if (type === 'ban') {
    const circle = document.createElementNS(svgNS, 'circle');
    circle.setAttribute('cx', '12');
    circle.setAttribute('cy', '12');
    circle.setAttribute('r', '9');
    path.setAttribute('d', 'M5.6 5.6l12.8 12.8');
    svg.append(circle, path);
  } else if (type === 'vip') {
    path.setAttribute('d', 'M3 18h18l-1.5-10-4.5 4-3-6-3 6-4.5-4L3 18z');
    svg.appendChild(path);
  } else {
    const circle = document.createElementNS(svgNS, 'circle');
    circle.setAttribute('cx', '11');
    circle.setAttribute('cy', '11');
    circle.setAttribute('r', '7');
    path.setAttribute('d', 'M21 21l-4.35-4.35');
    svg.append(circle, path);
  }
  return svg;
}

function attachLongPressTooltip(button, onClickAction) {
  let pressTimer = null;
  let tooltipShown = false;

  const showTip = () => {
    tooltipShown = true;
    button.classList.add('show-tooltip');
  };

  const hideTip = () => {
    if (pressTimer) {
      window.clearTimeout(pressTimer);
      pressTimer = null;
    }
    button.classList.remove('show-tooltip');
  };

  button.addEventListener('pointerdown', () => {
    tooltipShown = false;
    pressTimer = window.setTimeout(showTip, 350);
  });

  button.addEventListener('pointerup', () => {
    const wasTooltipOnly = tooltipShown;
    window.setTimeout(hideTip, wasTooltipOnly ? 900 : 0);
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

async function loadAdminCenter() {
  if (!appState.session?.is_admin) return;
  try {
    const res = await apiRequest('/api/admin/overview', { method: 'GET' });
    if (typeof res.maintenance === 'boolean') appState.adminState.maintenance = res.maintenance;
    if (typeof res.ads === 'boolean') appState.adminState.ads = res.ads;
    if (Array.isArray(res.users)) appState.adminState.users = res.users;
    if (Array.isArray(res.orders)) appState.adminState.orders = res.orders;
  } catch {
    // Keep existing admin state if offline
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

  const pending = appState.adminState.orders.filter((o) => o.status === 'Pending' || !o.status);
  if (pending.length === 0) {
    const p = document.createElement('p');
    p.className = 'panel-subtitle';
    p.textContent = 'No pending bKash/Nagad orders.';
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
    approveBtn.className = 'btn-accent-outline btn-sm';
    approveBtn.textContent = 'Approve';
    approveBtn.addEventListener('click', () => resolveAdminOrder(order.id, 'Approved'));

    const rejectBtn = document.createElement('button');
    rejectBtn.type = 'button';
    rejectBtn.className = 'btn-danger-outline btn-sm';
    rejectBtn.textContent = 'Reject';
    rejectBtn.addEventListener('click', () => resolveAdminOrder(order.id, 'Rejected'));

    actions.append(approveBtn, rejectBtn);
    row.append(info, actions);
    list.appendChild(row);
  });
}

async function resolveAdminOrder(orderId, decision) {
  try {
    await apiRequest('/api/admin/orders/resolve', {
      method: 'POST',
      body: JSON.stringify({ orderId, decision }),
    });
  } catch {
    // Optimistically update local admin view
  }
  const target = appState.adminState.orders.find((o) => o.id === orderId);
  if (target) target.status = decision;
  renderAdminOrders();
  showToast(`Order ${decision}.`);
}

function renderAdminUsers() {
  const grid = document.getElementById('admin-users-grid');
  const countEl = document.getElementById('admin-user-count');
  const query = (document.getElementById('admin-user-search')?.value || '').trim().toLowerCase();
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

  if (countEl) countEl.textContent = `Showing ${users.length} users (all records)`;

  if (users.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'panel-subtitle';
    empty.textContent = 'No users matched your search filter.';
    grid.appendChild(empty);
    return;
  }

  users.forEach((user) => {
    const card = document.createElement('div');
    card.className = `admin-user-card${user.is_banned ? ' is-banned' : ''}`;

    const head = document.createElement('div');
    head.className = 'admin-user-head';
    const idBox = document.createElement('div');
    idBox.className = 'admin-user-id';
    const name = document.createElement('strong');
    name.textContent = `${user.name || 'User'}${user.is_vip ? ' 👑' : ''}`;
    const sub = document.createElement('span');
    sub.className = 'allow-copy';
    sub.textContent = `UID: ${user.uid || user.id}${user.username ? ' · @' + user.username : ''}`;
    idBox.append(name, sub);
    head.appendChild(idBox);

    const stats = document.createElement('div');
    stats.className = 'admin-user-stats tabular-nums';
    stats.textContent = `🪙 ${user.coins || 0} Coins · ${user.is_banned ? 'Banned' : 'Active'}`;

    const toolbar = document.createElement('div');
    toolbar.className = 'admin-icon-toolbar';

    const specs = [
      { key: 'coins', tip: 'Coins', handler: () => openAdminCoinModal(user) },
      {
        key: 'ban',
        tip: user.is_banned ? 'Unban' : 'Ban',
        activeClass: user.is_banned ? 'is-danger-state' : '',
        handler: () => toggleAdminUserBan(user),
      },
      {
        key: 'vip',
        tip: user.is_vip ? 'Revoke VIP' : 'Grant VIP',
        activeClass: user.is_vip ? 'is-active-state' : '',
        handler: () => toggleAdminUserVip(user),
      },
      { key: 'info', tip: 'Info', handler: () => openAdminInfoModal(user) },
    ];

    specs.forEach((spec) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `svg-action-btn ${spec.activeClass || ''}`.trim();
      btn.setAttribute('aria-label', spec.tip);
      btn.appendChild(createSvgIcon(spec.key));

      const tip = document.createElement('span');
      tip.className = 'hold-tooltip';
      tip.textContent = spec.tip;
      btn.appendChild(tip);

      attachLongPressTooltip(btn, spec.handler);
      toolbar.appendChild(btn);
    });

    card.append(head, stats, toolbar);
    grid.appendChild(card);
  });
}

function openAdminCoinModal(user) {
  appState.adminCoinTarget = user;
  appState.adminCoinMode = 'add';
  document.getElementById('admin-coin-target').textContent = `${user.name || 'User'} (UID: ${
    user.uid || user.id
  }) · Current: ${user.coins || 0} Coins`;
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
    renderGlobalChrome();
  }
  renderAdminUsers();
  closeModal('modal-admin-coins');
  showToast(`Updated coins (${delta > 0 ? '+' : ''}${delta}).`);
}

async function toggleAdminUserBan(user) {
  const nextBanned = !user.is_banned;
  try {
    await apiRequest('/api/admin/ban', {
      method: 'POST',
      body: JSON.stringify({ uid: user.uid || user.id, banned: nextBanned }),
    });
  } catch {
    // Optimistic update
  }
  user.is_banned = nextBanned;
  renderAdminUsers();
  showToast(nextBanned ? 'User banned.' : 'User unbanned.');
}

async function toggleAdminUserVip(user) {
  const nextVip = !user.is_vip;
  try {
    await apiRequest('/api/admin/vip', {
      method: 'POST',
      body: JSON.stringify({ uid: user.uid || user.id, vip: nextVip }),
    });
  } catch {
    // Optimistic update
  }
  user.is_vip = nextVip;
  renderAdminUsers();
  showToast(nextVip ? 'VIP granted.' : 'VIP removed.');
}

function openAdminInfoModal(user) {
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

/* ============================================================
   GLOBAL INITIALIZATION & EVENT BINDING
   ============================================================ */
function bindGlobalLocks() {
  // Hardware Zoom / Gesture Lock on iOS Safari
  document.addEventListener(
    'gesturestart',
    (e) => {
      e.preventDefault();
    },
    { passive: false }
  );

  // Close buttons on modals
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
  });
}

function bindDashboardEvents() {
  document.getElementById('claim-welcome-btn')?.addEventListener('click', () => {
    const s = appState.session;
    if (!s.welcome_claimed) {
      s.coins += 10;
      s.welcome_claimed = true;
      saveSession();
    }
    closeModal('modal-welcome');
    renderGlobalChrome();
    showToast('🎁 10 Free Coins claimed!');
  });

  // Mobile Drawer & Sidebar Navigation
  document.getElementById('mobile-menu-fab')?.addEventListener('click', () => toggleDrawer(true));
  document.getElementById('drawer-close-btn')?.addEventListener('click', () => toggleDrawer(false));
  document.getElementById('drawer-backdrop')?.addEventListener('click', () => toggleDrawer(false));

  document.querySelectorAll('.sidebar-nav .nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchModule(btn.dataset.module));
  });

  document.getElementById('header-coins-btn')?.addEventListener('click', () => {
    appState.shopTab = 'coins';
    switchModule('shop');
  });
  document.getElementById('header-connect-btn')?.addEventListener('click', () => switchModule('profile'));

  // Studio Modal Triggers
  document.getElementById('sidebar-studio-btn')?.addEventListener('click', () => {
    toggleDrawer(false);
    openModal('modal-studio');
  });
  document.getElementById('footer-studio-btn')?.addEventListener('click', () => openModal('modal-studio'));

  // Home Dashboard
  document.getElementById('copy-link-btn')?.addEventListener('click', () => {
    copyText(getSecretLink(), 'Secret confession link copied!');
  });
  document.getElementById('open-test-link-btn')?.addEventListener('click', () => {
    window.location.assign(`./?u=${encodeURIComponent(getEffectiveUid())}`);
  });
  document.getElementById('radar-scan-btn')?.addEventListener('click', () => {
    const sweep = document.getElementById('radar-sweep');
    sweep.classList.remove('is-scanning');
    void sweep.offsetWidth;
    sweep.classList.add('is-scanning');
    showToast('Crush Radar signals updated!');
  });
  document.getElementById('daily-spin-btn')?.addEventListener('click', handleDailySpin);

  // People Messages
  document.querySelectorAll('[data-msg-filter]').forEach((tab) => {
    tab.addEventListener('click', () => {
      appState.msgFilter = tab.dataset.msgFilter;
      document.querySelectorAll('[data-msg-filter]').forEach((t) => {
        t.classList.toggle('is-active', t === tab);
      });
      renderMessages();
    });
  });
  document.getElementById('refresh-messages-btn')?.addEventListener('click', syncInboxFromBrain);
  document.getElementById('simulate-msg-btn')?.addEventListener('click', addSampleConfession);
  document.getElementById('reply-modal-form')?.addEventListener('submit', handleReplySubmit);

  // Chatbot
  document.querySelectorAll('.quick-cmd').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cmd = btn.dataset.cmd;
      appendChatBubble('user', cmd);
      window.setTimeout(() => appendChatBubble('bot', getBotResponse(cmd)), 220);
    });
  });
  document.getElementById('chat-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('chat-input');
    const text = input.value.trim();
    if (!text) return;
    appendChatBubble('user', text);
    input.value = '';
    window.setTimeout(() => appendChatBubble('bot', getBotResponse(text)), 240);
  });

  // Shop Tabs & Payment
  document.querySelectorAll('[data-shop-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      appState.shopTab = tab.dataset.shopTab;
      document.querySelectorAll('[data-shop-tab]').forEach((t) => {
        t.classList.toggle('is-active', t === tab);
      });
      if (appState.shopTab === 'vip' && appState.selectedPackage?.type !== 'vip') {
        appState.selectedPackage = VIP_PASSES[3]; // 30-Day Supreme Pass highlight
      } else if (appState.shopTab === 'coins' && appState.selectedPackage?.type !== 'coin') {
        appState.selectedPackage = COIN_PACKS[1];
      }
      renderShop();
    });
  });

  document.querySelectorAll('.copy-number-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetEl = document.getElementById(btn.dataset.copyTarget);
      if (targetEl) copyText(targetEl.textContent.trim(), 'Payment number copied!');
    });
  });

  document.getElementById('recharge-form')?.addEventListener('submit', handleRechargeSubmit);
  document.getElementById('transfer-go-connect-btn')?.addEventListener('click', () => switchModule('profile'));
  document.getElementById('transfer-amount')?.addEventListener('input', updateTransferTaxPreview);
  document.getElementById('transfer-form')?.addEventListener('submit', handleTransferRequestOtp);

  // Leaderboards
  document.querySelectorAll('[data-lb-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      appState.lbTab = tab.dataset.lbTab;
      document.querySelectorAll('[data-lb-tab]').forEach((t) => {
        t.classList.toggle('is-active', t === tab);
      });
      renderLeaderboard();
    });
  });
  document.getElementById('refresh-lb-btn')?.addEventListener('click', loadLeaderboard);

  // Profile & Telegram Binding
  document.getElementById('telegram-connect-form')?.addEventListener('submit', handleTelegramConnectSubmit);
  document.getElementById('request-unlink-btn')?.addEventListener('click', handleRequestUnlink);
  document.getElementById('sync-tg-profile-btn')?.addEventListener('click', syncTelegramProfile);
  document.getElementById('otp-modal-form')?.addEventListener('submit', handleOtpModalSubmit);

  // Admin Center
  document.getElementById('admin-refresh-btn')?.addEventListener('click', loadAdminCenter);
  document.getElementById('admin-user-search')?.addEventListener('input', renderAdminUsers);
  document.getElementById('switch-maintenance')?.addEventListener('change', async (e) => {
    appState.adminState.maintenance = e.target.checked;
    document.getElementById('maintenance-banner-text').hidden = !e.target.checked;
    try {
      await apiRequest('/api/admin/settings', {
        method: 'POST',
        body: JSON.stringify({ maintenance: e.target.checked }),
      });
    } catch {
      // Keep local toggle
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
      // Keep local toggle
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

function initDashboardMode() {
  document.getElementById('confession-app').hidden = true;
  document.getElementById('dashboard-app').hidden = false;

  const { session, isFirstVisit } = loadSession();
  appState.session = session;

  bindDashboardEvents();
  initChatbot();
  renderGlobalChrome();
  switchModule('home');

  if (isFirstVisit) {
    openModal('modal-welcome');
  } else if (session.is_connected && session.telegram_uid) {
    syncTelegramProfile();
    syncInboxFromBrain();
  }
}

function init() {
  bindGlobalLocks();
  bindConfessionEvents();

  const params = new URLSearchParams(window.location.search);
  const targetUser = (params.get('u') || params.get('user') || '').trim();

  if (targetUser) {
    initConfessionMode(targetUser);
  } else {
    initDashboardMode();
  }
}

init();
