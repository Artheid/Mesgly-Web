import {
  appState,
  FALLBACK_PROMPTS,
  apiRequest,
  checkBrainWebhook,
  sendWebhookEvent,
  loadSession,
  saveSession,
  onStateChange,
  notifyStateChange,
  registerRouter,
  registerOtpModal,
  getEffectiveUid,
  getSecretLink,
  getInitial,
  openModal,
  closeModal,
  showToast,
} from './config.js';
import { initHome, renderHome, renderSpin, renderCrush } from './home.js';
import { initMessages, renderMessages, syncInboxFromBrain } from './messages.js';
import { initChat } from './chat.js';
import { initShop, renderShop, setShopTab } from './shop.js';
import { initTransfer, renderTransferGate, updateTransferTaxPreview } from './transfer.js';
import { initAdmin, loadAdminCenter } from './admin.js';

const MODULE_META = {
  home: {
    title: 'Home Dashboard',
    subtitle: 'Personal secret link, inbox activity, coin wallet & lucky spin',
  },
  messages: {
    title: 'People Messages',
    subtitle: 'Anonymous confessions, sender clue unlockers & 20-coin replies',
  },
  chatbot: {
    title: 'Live Chatbot',
    subtitle: 'Interactive @MesglyBot Telegram Web simulator & inline commands',
  },
  shop: {
    title: 'Coin & VIP Shop',
    subtitle: '10-tier Coin Packs & VIP Passes with bKash / Nagad TrxID checkout',
  },
  spin: {
    title: 'Lucky Spin (0–500)',
    subtitle: 'Weighted 24-hour reward wheel up to 500 Coins',
  },
  leaderboard: {
    title: 'Leaderboards',
    subtitle: 'Top message receivers and richest coin holders',
  },
  crush: {
    title: 'Crush Match',
    subtitle: 'Relation signal radar & Crush / Admirer confessions',
  },
  profile: {
    title: 'Connect Telegram',
    subtitle: '1-to-1 OTP binding & ownership transfer security',
  },
  transfer: {
    title: 'Transfer Coins',
    subtitle: 'Telegram-exclusive gifting with 6-digit OTP & 10% coin burn tax',
  },
  admin: {
    title: 'Master Admin Center',
    subtitle: 'Global switches, order approvals & unlimited user controls',
  },
};

const confessionState = {
  targetParam: '',
  targetId: '',
  recipientName: '',
  prompts: [...FALLBACK_PROMPTS],
  promptIndex: 0,
  connection: null,
  gender: null,
  isSubmitting: false,
};

/* ============================================================
   TELEGRAM DRAWER & VIEW ROUTER
   ============================================================ */
function toggleDrawer(forceState) {
  const sidebar = document.getElementById('app-sidebar');
  const backdrop = document.getElementById('drawer-backdrop');
  const menuBtn = document.getElementById('topbar-menu-btn');
  if (!sidebar || !backdrop) return;

  const isDesktop = window.innerWidth >= 1024;
  if (isDesktop) {
    if (typeof forceState === 'boolean') {
      sidebar.classList.toggle('is-collapsed', !forceState);
    } else {
      sidebar.classList.toggle('is-collapsed');
    }
    backdrop.hidden = true;
    if (menuBtn) {
      menuBtn.setAttribute(
        'aria-expanded',
        sidebar.classList.contains('is-collapsed') ? 'false' : 'true'
      );
    }
    return;
  }

  const nextOpen =
    typeof forceState === 'boolean' ? forceState : !sidebar.classList.contains('is-open');
  sidebar.classList.toggle('is-open', nextOpen);
  backdrop.hidden = !nextOpen;
  if (menuBtn) menuBtn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
}

function switchModule(moduleId, subOption) {
  if (moduleId === 'admin' && !appState.session?.is_admin) {
    showToast('Admin authorization required.');
    return;
  }

  appState.activeModule = moduleId;
  document.querySelectorAll('.module-view').forEach((sec) => {
    sec.hidden = sec.id !== `module-${moduleId}`;
  });

  document.querySelectorAll('.sidebar .nav-item[data-module]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.module === moduleId);
  });

  const meta = MODULE_META[moduleId] || MODULE_META.home;
  const titleEl = document.getElementById('active-module-title');
  const subEl = document.getElementById('active-module-subtitle');
  if (titleEl) titleEl.textContent = meta.title;
  if (subEl) subEl.textContent = meta.subtitle;

  if (window.innerWidth < 1024) {
    toggleDrawer(false);
  }

  if (moduleId === 'home') renderHome();
  if (moduleId === 'messages') renderMessages();
  if (moduleId === 'shop') {
    if (subOption) setShopTab(subOption);
    else renderShop();
  }
  if (moduleId === 'spin') renderSpin();
  if (moduleId === 'leaderboard') loadLeaderboard();
  if (moduleId === 'crush') renderCrush();
  if (moduleId === 'profile') renderProfile();
  if (moduleId === 'transfer') renderTransferGate();
  if (moduleId === 'admin') loadAdminCenter();
}

function renderGlobalChrome() {
  const s = appState.session;
  if (!s) return;

  const initial = getInitial(s.name);
  const coinsHeader = document.getElementById('header-coins-value');
  if (coinsHeader) coinsHeader.textContent = String(s.coins);

  const headerAvatar = document.getElementById('header-avatar-initial');
  if (headerAvatar) headerAvatar.textContent = initial;

  const drawerAvatar = document.getElementById('drawer-avatar-initial');
  if (drawerAvatar) drawerAvatar.textContent = initial;

  const drawerName = document.getElementById('drawer-user-name');
  if (drawerName) drawerName.textContent = s.name || 'Guest User';

  const drawerId = document.getElementById('drawer-user-id');
  if (drawerId) {
    drawerId.textContent = s.is_connected
      ? `@${String(s.username || s.telegram_uid).replace(/^@+/, '')} · UID ${s.telegram_uid}`
      : `Web ID: ${s.sessionId}`;
  }

  const drawerCoins = document.getElementById('drawer-coins-value');
  if (drawerCoins) drawerCoins.textContent = `${s.coins} Coins`;

  const msgCount = document.getElementById('nav-msg-count');
  if (msgCount) msgCount.textContent = String(s.messages.length);

  const adminBtn = document.getElementById('nav-admin-btn');
  const adminGroup = document.getElementById('admin-drawer-group');
  if (adminBtn) adminBtn.hidden = !s.is_admin;
  if (adminGroup) adminGroup.hidden = !s.is_admin;

  const brandStatus = document.getElementById('brand-online-status');
  if (brandStatus) {
    brandStatus.textContent = appState.brainOnline ? 'online' : 'reconnecting...';
  }

  const chatBrainStatus = document.getElementById('chat-brain-status');
  if (chatBrainStatus) {
    chatBrainStatus.textContent = appState.brainOnline
      ? 'bot · webhook connected'
      : 'bot · connecting webhook...';
  }

  renderHome();
  renderSpin();
  renderCrush();
  renderProfile();
  renderTransferGate();
}

/* ============================================================
   LEADERBOARDS
   ============================================================ */
async function loadLeaderboard() {
  try {
    const res = await apiRequest('/api/leaderboard', { method: 'GET' });
    if (Array.isArray(res.mostMessages) || Array.isArray(res.richList)) {
      appState.leaderboardData.messages = res.mostMessages || [];
      appState.leaderboardData.rich = res.richList || [];
    }
  } catch {
    // Fallback to current session rank entry
  }

  const s = appState.session;
  if (appState.leaderboardData.messages.length === 0) {
    appState.leaderboardData.messages = [
      { name: s.name, handle: s.username || 'you', score: s.messages.length, vip: s.is_vip },
    ];
  }
  if (appState.leaderboardData.rich.length === 0) {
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

  const table = document.createElement('table');
  table.className = 'tg-table';

  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  ['Rank', 'User', appState.lbTab === 'messages' ? 'Messages' : 'Balance'].forEach((col, idx) => {
    const th = document.createElement('th');
    th.textContent = col;
    if (idx === 2) th.className = 'num-col';
    headRow.appendChild(th);
  });
  thead.appendChild(headRow);

  const tbody = document.createElement('tbody');
  rows.forEach((entry, i) => {
    const tr = document.createElement('tr');

    const tdRank = document.createElement('td');
    tdRank.className = 'mono-code tabular-nums';
    tdRank.textContent = `#${i + 1}`;

    const tdUser = document.createElement('td');
    const userWrap = document.createElement('div');
    userWrap.style.display = 'flex';
    userWrap.style.alignItems = 'center';
    userWrap.style.gap = '10px';

    const avatar = document.createElement('div');
    avatar.className = 'avatar-sm';
    avatar.textContent = getInitial(entry.name);

    const info = document.createElement('div');
    const name = document.createElement('div');
    name.style.fontWeight = '600';
    name.textContent = `${entry.name}${entry.vip ? ' [VIP]' : ''}`;
    const sub = document.createElement('div');
    sub.className = 'panel-subtitle';
    sub.style.margin = '0';
    sub.textContent = entry.handle
      ? `@${String(entry.handle).replace(/^@+/, '')}`
      : 'Mesgly User';
    info.append(name, sub);

    userWrap.append(avatar, info);
    tdUser.appendChild(userWrap);

    const tdScore = document.createElement('td');
    tdScore.className = 'num-col';
    tdScore.textContent =
      appState.lbTab === 'messages'
        ? `${entry.score} msgs`
        : `${Number(entry.score || 0).toLocaleString()} Coins`;

    tr.append(tdRank, tdUser, tdScore);
    tbody.appendChild(tr);
  });

  table.append(thead, tbody);
  listEl.appendChild(table);
}

/* ============================================================
   PROFILE, TELEGRAM 1-TO-1 BINDING & OWNERSHIP TRANSFER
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
  const brainStatusEl = document.getElementById('profile-brain-status');
  if (brainStatusEl) {
    const svc = appState.brainMeta?.service || 'mesgly-bot';
    brainStatusEl.textContent = appState.brainOnline
      ? `Connected · Ready (${svc})`
      : 'Connecting / Retrying...';
  }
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

  const identifier = document
    .getElementById('tg-connect-input')
    .value.trim()
    .replace(/^@+/, '');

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
      desc: `A 6-digit OTP was sent to @MesglyBot for "${identifier}". Enter it below to permanently bind this session.`,
      payload: { identifier },
    });
  } catch (err) {
    if (err.status === 404 || err.isNetworkError) {
      try {
        const formRes = await apiRequest(`/api/form?u=${encodeURIComponent(identifier)}`, {
          method: 'GET',
        });
        const user = formRes.user || formRes.profile || formRes;
        const resolvedUid = String(
          user.uid || user.telegram_uid || user.id || user.u || identifier
        );
        const s = appState.session;
        s.is_connected = true;
        s.telegram_uid = resolvedUid;
        s.name = user.first_name || user.firstName || user.name || identifier;
        s.username = user.username || '';
        if (typeof user.coins === 'number') s.coins = user.coins;
        if (typeof user.is_vip === 'boolean') s.is_vip = user.is_vip;
        s.vip_tier = user.vip_tier || s.vip_tier;
        if (typeof user.is_admin === 'boolean' || typeof user.isAdmin === 'boolean') {
          s.is_admin = Boolean(user.is_admin || user.isAdmin);
        }
        saveSession();
        notifyStateChange();
        sendWebhookEvent('/start', {
          event: 'web_connect',
          sessionId: s.sessionId,
          uid: resolvedUid,
        }).catch(() => {});
        syncInboxFromBrain();
        showToast('Telegram Brain profile verified & connected!');
        return;
      } catch (formErr) {
        errEl.textContent =
          formErr.status === 404
            ? 'এই Telegram UID/Username এখনো @MesglyBot-এ পাওয়া যায়নি। প্রথমে টেলিগ্রামে @MesglyBot ওপেন করে /start দাও, তারপর আবার চেষ্টা করো।'
            : formErr.message || 'Could not verify profile with Brain.';
        errEl.hidden = false;
        return;
      }
    }
    errEl.textContent = err.message || 'Could not send OTP to @MesglyBot.';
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
      title: 'Ownership Transfer / Unlink',
      desc: 'Ownership transfer requested. Check @MesglyBot for your 6-digit security OTP to release this account lock.',
      payload: { uid: s.telegram_uid },
    });
  } catch (err) {
    if (err.status === 404) {
      await sendWebhookEvent('/unlink', {
        event: 'ownership_transfer',
        uid: s.telegram_uid,
        sessionId: s.sessionId,
      }).catch(() => {});
      s.is_connected = false;
      s.telegram_uid = null;
      s.is_admin = false;
      s.name = 'Guest User';
      s.username = '';
      saveSession();
      notifyStateChange();
      showToast('Ownership lock released via Brain webhook.');
      return;
    }
    showToast(err.message || 'Could not request ownership transfer.');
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
    errEl.textContent = 'Enter the exact 6-digit numeric OTP code.';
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
      s.is_admin = Boolean(user.is_admin || user.role === 'admin' || user.isAdmin);
      saveSession();
      notifyStateChange();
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
      s.name = 'Guest User';
      s.username = '';
      saveSession();
      notifyStateChange();
      closeModal('modal-otp');
      showToast('Ownership transfer complete. Account lock released.');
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
      s.coins =
        typeof res.senderCoins === 'number'
          ? res.senderCoins
          : Math.max(0, s.coins - ctx.payload.amount);
      saveSession();
      notifyStateChange();
      document.getElementById('transfer-form').reset();
      updateTransferTaxPreview();
      closeModal('modal-otp');
      showToast(
        `Transferred ${ctx.payload.net} Coins to ${ctx.payload.recipient} (${ctx.payload.burn} Coins burned).`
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
    if (typeof p.is_admin === 'boolean' || typeof p.isAdmin === 'boolean') {
      s.is_admin = Boolean(p.is_admin || p.isAdmin);
    }
    saveSession();
    notifyStateChange();
  } catch {
    // Keep cached session if offline
  }
}

/* ============================================================
   ANONYMOUS SENDING VIEW (/?u=TARGET_ID)
   ============================================================ */
function showConfState(stateName) {
  document.getElementById('conf-loading').hidden = stateName !== 'loading';
  document.getElementById('conf-error').hidden = stateName !== 'error';
  document.getElementById('conf-form-wrap').hidden = stateName !== 'form';
  document.getElementById('conf-success').hidden = stateName !== 'success';
}

function applyShuffledPrompt(promptText) {
  const promptEl = document.getElementById('conf-prompt-text');
  const msgEl = document.getElementById('conf-message');
  if (promptEl) promptEl.textContent = promptText;
  if (msgEl) msgEl.placeholder = `${promptText} — Write your honest confession...`;
}

async function initConfessionMode(targetUser) {
  document.getElementById('confession-app').hidden = false;
  document.getElementById('dashboard-app').hidden = true;

  confessionState.targetParam = targetUser;
  showConfState('loading');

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

    confessionState.targetId = String(profile.id || profile.u || profile.userId || targetUser);
    confessionState.recipientName = displayName || targetUser;

    const rawPrompts = data.prompts || data.questions || data.suggestions || profile.prompts;
    if (Array.isArray(rawPrompts) && rawPrompts.length > 0) {
      confessionState.prompts = rawPrompts
        .map((p) => (typeof p === 'string' ? p.trim() : String(p?.text || p?.prompt || '').trim()))
        .filter(Boolean);
    }
    if (confessionState.prompts.length === 0) confessionState.prompts = [...FALLBACK_PROMPTS];

    confessionState.promptIndex = Math.floor(Math.random() * confessionState.prompts.length);
    applyShuffledPrompt(confessionState.prompts[confessionState.promptIndex]);
    document.getElementById('conf-recipient-name').textContent = confessionState.recipientName;
    document.getElementById('conf-initial').textContent = getInitial(confessionState.recipientName);

    const handleEl = document.getElementById('conf-recipient-handle');
    if (profile.username) {
      handleEl.textContent = `@${String(profile.username).replace(/^@+/, '')}`;
      handleEl.hidden = false;
    } else {
      handleEl.hidden = true;
    }

    document.title = `Send anonymous messages to ${confessionState.recipientName}! — Mesgly`;
    showConfState('form');
  } catch (err) {
    document.getElementById('conf-error-text').textContent =
      err.message || 'Could not load this secret profile.';
    showConfState('error');
  }
}

function bindConfessionEvents() {
  const diceBtn = document.getElementById('conf-dice-btn');
  const msgEl = document.getElementById('conf-message');
  const countEl = document.getElementById('conf-char-count');
  const progressEl = document.getElementById('conf-char-progress');
  const form = document.getElementById('conf-form');
  const errEl = document.getElementById('conf-submit-error');
  const submitBtn = document.getElementById('conf-submit-btn');
  const submitLabel = document.getElementById('conf-submit-label');
  const chips = Array.from(document.querySelectorAll('#conf-form .tag-chip'));

  diceBtn?.addEventListener('click', () => {
    const list = confessionState.prompts;
    if (list.length > 1) {
      let next = confessionState.promptIndex;
      while (next === confessionState.promptIndex) {
        next = Math.floor(Math.random() * list.length);
      }
      confessionState.promptIndex = next;
    }
    const nextPrompt = list[confessionState.promptIndex] || FALLBACK_PROMPTS[0];
    applyShuffledPrompt(nextPrompt);
  });

  msgEl?.addEventListener('input', () => {
    const len = msgEl.value.length;
    countEl.textContent = String(len);
    if (progressEl) progressEl.style.width = `${Math.min(100, (len / 500) * 100)}%`;
    errEl.hidden = true;
  });

  chips.forEach((chip) => {
    chip.addEventListener('click', () => {
      const group = chip.dataset.group;
      const val = chip.dataset.value;
      if (!group || !val) return;
      const nextVal = confessionState[group] === val ? null : val;
      confessionState[group] = nextVal;
      chips.forEach((c) => {
        if (c.dataset.group !== group) return;
        const active = c.dataset.value === nextVal;
        c.classList.toggle('is-selected', active);
        c.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
    });
  });

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (confessionState.isSubmitting) return;
    const text = msgEl.value.trim();
    if (!text) {
      errEl.textContent = 'Write your anonymous message first.';
      errEl.hidden = false;
      msgEl.focus();
      return;
    }

    const nickname = document.getElementById('conf-nickname').value.trim();
    const resolvedTarget = confessionState.targetId || confessionState.targetParam;
    const payload = {
      target_id: resolvedTarget,
      u: resolvedTarget,
      message: text,
      text,
      prompt: confessionState.prompts[confessionState.promptIndex] || '',
      source: 'websent',
      tag: 'websent',
    };
    if (nickname) payload.nickname = nickname;
    if (confessionState.connection) payload.connection = confessionState.connection;
    if (confessionState.gender) payload.gender = confessionState.gender;

    confessionState.isSubmitting = true;
    submitBtn.disabled = true;
    submitLabel.textContent = 'Sending...';

    try {
      await apiRequest('/api/send', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      sendWebhookEvent('/websent', {
        event: 'confession_sent',
        target_id: resolvedTarget,
        source: 'websent',
      }).catch(() => {});
      form.reset();
      countEl.textContent = '0';
      if (progressEl) progressEl.style.width = '0%';
      confessionState.connection = null;
      confessionState.gender = null;
      chips.forEach((c) => {
        c.classList.remove('is-selected');
        c.setAttribute('aria-pressed', 'false');
      });
      showConfState('success');
    } catch (err) {
      errEl.textContent = err.message || 'Failed to send message.';
      errEl.hidden = false;
    } finally {
      confessionState.isSubmitting = false;
      submitBtn.disabled = false;
      submitLabel.textContent = 'Send Anonymous Message';
    }
  });

  document.getElementById('conf-retry-btn')?.addEventListener('click', () => {
    if (confessionState.targetParam) initConfessionMode(confessionState.targetParam);
  });

  document.getElementById('conf-another-btn')?.addEventListener('click', () => {
    showConfState('form');
    msgEl.focus();
  });
}

/* ============================================================
   APP BOOTSTRAP & EVENT WIRING
   ============================================================ */
function bindNavigationEvents() {
  // Modal close buttons & backdrop click close
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
  });

  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop && backdrop.id !== 'modal-welcome') {
        closeModal(backdrop.id);
      }
    });
  });

  // Top Header Hamburger & Drawer Controls
  document.getElementById('topbar-menu-btn')?.addEventListener('click', () => toggleDrawer());
  document.getElementById('drawer-close-btn')?.addEventListener('click', () => toggleDrawer(false));
  document.getElementById('drawer-backdrop')?.addEventListener('click', () => toggleDrawer(false));

  // Drawer Menu Navigation Items
  document.querySelectorAll('.sidebar .nav-item[data-module]').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchModule(btn.dataset.module);
    });
  });

  document.getElementById('drawer-recharge-btn')?.addEventListener('click', () => {
    switchModule('shop', 'coins');
  });

  document.getElementById('header-coins-btn')?.addEventListener('click', () => {
    switchModule('shop', 'coins');
  });

  document.getElementById('header-avatar-btn')?.addEventListener('click', () => {
    switchModule('profile');
  });

  // Studio Modal Triggers
  document.getElementById('sidebar-studio-btn')?.addEventListener('click', () => {
    if (window.innerWidth < 1024) toggleDrawer(false);
    openModal('modal-studio');
  });
  document.getElementById('footer-studio-btn')?.addEventListener('click', () => {
    openModal('modal-studio');
  });

  // Welcome Gift Claim
  document.getElementById('claim-welcome-btn')?.addEventListener('click', () => {
    const s = appState.session;
    if (!s.welcome_claimed) {
      s.coins += 10;
      s.welcome_claimed = true;
      saveSession();
    }
    closeModal('modal-welcome');
    notifyStateChange();
    showToast('10 Free Welcome Coins credited!');
  });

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

  // Profile & OTP Modals
  document
    .getElementById('telegram-connect-form')
    ?.addEventListener('submit', handleTelegramConnectSubmit);
  document.getElementById('request-unlink-btn')?.addEventListener('click', handleRequestUnlink);
  document.getElementById('sync-tg-profile-btn')?.addEventListener('click', async () => {
    await checkBrainWebhook();
    await syncTelegramProfile();
    await syncInboxFromBrain();
    showToast('Profile synced with @MesglyBot.');
  });
  document.getElementById('ping-webhook-btn')?.addEventListener('click', async () => {
    const meta = await checkBrainWebhook();
    if (appState.session?.is_connected) {
      await syncTelegramProfile();
    }
    showToast(
      appState.brainOnline
        ? `Brain Webhook Connected (${meta?.service || 'mesgly-bot'}: ready)`
        : 'Brain Webhook offline — retrying...'
    );
  });
  document.getElementById('otp-modal-form')?.addEventListener('submit', handleOtpModalSubmit);
}

function initDashboardMode() {
  document.getElementById('confession-app').hidden = true;
  document.getElementById('dashboard-app').hidden = false;

  const { session, isFirstVisit } = loadSession();
  appState.session = session;

  registerRouter(switchModule);
  registerOtpModal(openOtpModal);
  onStateChange(renderGlobalChrome);

  bindNavigationEvents();
  initHome();
  initMessages();
  initChat();
  initShop();
  initTransfer();
  initAdmin();

  renderGlobalChrome();
  switchModule('home');
  checkBrainWebhook();

  window.setInterval(() => {
    checkBrainWebhook();
    if (appState.session?.is_connected && appState.session?.telegram_uid) {
      syncTelegramProfile();
    }
  }, 30000);

  if (isFirstVisit) {
    openModal('modal-welcome');
  } else if (session.is_connected && session.telegram_uid) {
    syncTelegramProfile();
    syncInboxFromBrain();
  }
}

function init() {
  bindConfessionEvents();
  const params = new URLSearchParams(window.location.search);
  const targetUser = (params.get('u') || params.get('user') || '').trim();

  if (targetUser) {
    checkBrainWebhook();
    initConfessionMode(targetUser);
  } else {
    initDashboardMode();
  }
}

init();
