import {
  appState,
  CONFESSION_STARTER_PROMPTS,
  getEffectiveUid,
  getInitial,
  isAdminSession,
  isDefaultPlaceholderName,
  registerRouter,
  onStateChange,
  openModal,
  closeModal,
  showToast,
  initErrorCopySystem,
  createErrorCopyButton,
} from './config.js';
import {
  fetchRecipientForm,
  sendAnonymousConfession,
  fetchLeaderboards,
} from './api.js';
import { ensureWebSessionRegistered, syncLiveProfileFromBrain } from './state.js';
import { initHome, renderHome, renderSpin, maybePromptQuickProfile } from './home.js';
import { initMessages, syncMessagesFromBrain, renderMessages } from './messages.js';
import { initChat, focusChatInput, closeCommandSheet } from './chat.js';
import { initShop, loadShopData } from './shop.js';
import { initAuth, renderAuthView } from './auth.js';
import { initAdmin, loadAdminCenter } from './admin.js';
import { initFirestoreClient } from './firebase.js';
import { initAdsgram, loadAdConfig } from './adsgram.js';

const MODULE_META = {
  home: {
    title: 'Home Dashboard',
    subtitle: 'Your 8-digit secret link, live stats & daily spin',
  },
  messages: {
    title: 'Secret Messages',
    subtitle: 'Anonymous confessions, clue unlocker & replies',
  },
  chat: {
    title: 'Mesgly Chatbot',
    subtitle: '@MesglyBot',
  },
  shop: {
    title: 'Coins & VIP Store',
    subtitle: 'Coin Packs, VIP Passes & bKash / Nagad checkout',
  },
  spin: {
    title: '0–500 Lucky Spin',
    subtitle: 'Daily reward wheel (0–500 Coins)',
  },
  leaderboard: {
    title: 'Leaderboards',
    subtitle: 'Most Messages & Rich List rankings',
  },
  auth: {
    title: 'Settings & Recovery',
    subtitle: 'Web ID, Telegram OTP linking & legal docs',
  },
  admin: {
    title: 'Master Admin Panel',
    subtitle: 'System switches, user directory & order queue',
  },
};

function closeDrawer() {
  const sidebar = document.getElementById('app-sidebar');
  const backdrop = document.getElementById('drawer-backdrop');
  const menuBtn = document.getElementById('topbar-menu-btn');
  if (!sidebar) return;
  sidebar.classList.remove('is-open');
  if (backdrop) backdrop.hidden = true;
  if (menuBtn) menuBtn.setAttribute('aria-expanded', 'false');
}

function openDrawer() {
  const sidebar = document.getElementById('app-sidebar');
  const backdrop = document.getElementById('drawer-backdrop');
  const menuBtn = document.getElementById('topbar-menu-btn');
  if (!sidebar) return;
  sidebar.classList.add('is-open');
  if (backdrop) backdrop.hidden = false;
  if (menuBtn) menuBtn.setAttribute('aria-expanded', 'true');
}

function toggleDrawer() {
  const sidebar = document.getElementById('app-sidebar');
  if (!sidebar) return;
  if (window.innerWidth >= 1024) {
    sidebar.classList.toggle('is-collapsed');
    return;
  }
  if (sidebar.classList.contains('is-open')) {
    closeDrawer();
  } else {
    openDrawer();
  }
}

function renderShellState() {
  const s = appState.session;
  const webId = appState.webUid || s?.user_id || s?.web_uid || '—';
  const hasRealName = Boolean(s?.name && !isDefaultPlaceholderName(s.name));
  const displayName = hasRealName ? s.name : `Web #${webId}`;
  const subId = s?.is_connected && s?.telegram_uid ? `TG UID: ${s.telegram_uid}` : `Web ID: ${webId}`;
  const initial = hasRealName ? getInitial(displayName) : 'M';
  const coinsVal = typeof s?.coins === 'number' ? String(s.coins) : appState.isRegistering ? '—' : '0';

  const headerCoins = document.getElementById('header-coins-value');
  const drawerCoins = document.getElementById('drawer-coins-value');
  const headerInitial = document.getElementById('header-avatar-initial');
  const drawerInitial = document.getElementById('drawer-avatar-initial');
  const drawerName = document.getElementById('drawer-user-name');
  const drawerId = document.getElementById('drawer-user-id');
  const verifiedBadge = document.getElementById('drawer-verified-badge');

  if (headerCoins) headerCoins.textContent = coinsVal;
  if (drawerCoins) drawerCoins.textContent = `${coinsVal} Coins`;
  if (headerInitial) headerInitial.textContent = initial;
  if (drawerInitial) drawerInitial.textContent = initial;
  if (drawerName) drawerName.textContent = displayName;
  if (drawerId) drawerId.textContent = subId;
  if (verifiedBadge) verifiedBadge.hidden = !Boolean(s?.is_connected);

  const isAdmin = isAdminSession(s);
  const adminGroup = document.getElementById('drawer-admin-group');
  if (adminGroup) adminGroup.hidden = !isAdmin;

  renderHome();
  renderSpin();
  renderAuthView();
}

function renderLeaderboardView(errorMsg = '') {
  const container = document.getElementById('leaderboard-list');
  if (!container) return;

  if (appState.leaderboardLoading) {
    container.innerHTML =
      '<div class="skeleton-pack"><div class="skeleton-bar w-75 shimmer"></div><div class="skeleton-bar w-45 shimmer"></div><div class="skeleton-bar w-75 shimmer"></div></div>';
    return;
  }

  container.innerHTML = '';

  if (errorMsg) {
    const wrap = document.createElement('div');
    wrap.className = 'empty-state';
    const p = document.createElement('p');
    p.className = 'state-desc allow-copy';
    p.textContent = errorMsg;
    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'btn-tonal btn-sm';
    retryBtn.textContent = 'Retry';
    retryBtn.addEventListener('click', loadLeaderboardsData);
    const copyBtn = createErrorCopyButton(errorMsg);
    wrap.append(p, retryBtn, copyBtn);
    container.appendChild(wrap);
    return;
  }

  const tab = appState.lbTab === 'rich' ? 'rich' : 'messages';
  const rawRows = Array.isArray(appState.leaderboardData[tab]) ? appState.leaderboardData[tab] : [];
  const rows = rawRows.filter(
    (entry) => !isDefaultPlaceholderName(entry.name || entry.username) || Boolean(entry.username)
  );

  if (rows.length === 0) {
    const p = document.createElement('p');
    p.className = 'panel-subtitle';
    p.textContent = 'No named ranking entries available right now.';
    container.appendChild(p);
    return;
  }

  const table = document.createElement('table');
  table.className = 'tg-table';

  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  ['#', 'Player', tab === 'rich' ? 'Coins' : 'Messages'].forEach((col, i) => {
    const th = document.createElement('th');
    th.textContent = col;
    if (i === 2) th.className = 'num-col';
    headRow.appendChild(th);
  });
  thead.appendChild(headRow);

  const tbody = document.createElement('tbody');
  rows.forEach((entry, idx) => {
    const tr = document.createElement('tr');
    const tdRank = document.createElement('td');
    tdRank.className = 'mono-code';
    tdRank.textContent = `#${entry.rank || idx + 1}`;

    const tdName = document.createElement('td');
    const uidTail = String(entry.user_id || entry.uid || '').slice(-4);
    tdName.textContent = entry.name || entry.username || `User ${uidTail}`;

    const tdVal = document.createElement('td');
    tdVal.className = 'num-col';
    tdVal.textContent = String(
      tab === 'rich'
        ? entry.coins ?? 0
        : entry.total_received ?? entry.message_count ?? entry.messages ?? 0
    );

    tr.append(tdRank, tdName, tdVal);
    tbody.appendChild(tr);
  });

  table.append(thead, tbody);
  container.appendChild(table);
}

async function loadLeaderboardsData() {
  appState.leaderboardLoading = true;
  renderLeaderboardView();

  try {
    const res = await fetchLeaderboards();
    appState.leaderboardData = {
      messages: Array.isArray(res.most_messages || res.messages)
        ? res.most_messages || res.messages
        : [],
      rich: Array.isArray(res.rich_list || res.rich || res.coins)
        ? res.rich_list || res.rich || res.coins
        : [],
    };
    appState.leaderboardLoading = false;
    renderLeaderboardView();
  } catch (err) {
    appState.leaderboardLoading = false;
    const msg = err.message || 'Could not load leaderboards.';
    showToast(msg, true);
    renderLeaderboardView(msg);
  }
}

export function switchModule(moduleId) {
  let target = MODULE_META[moduleId] ? moduleId : 'home';
  if (target === 'admin' && !isAdminSession(appState.session)) {
    target = 'home';
  }
  appState.activeModule = target;

  document.querySelectorAll('.module-view').forEach((sec) => {
    sec.hidden = sec.id !== `module-${target}`;
  });

  document.querySelectorAll('.nav-item[data-module]').forEach((item) => {
    item.classList.toggle('is-active', item.getAttribute('data-module') === target);
  });

  const meta = MODULE_META[target];
  const titleEl = document.getElementById('active-module-title');
  const subEl = document.getElementById('active-module-subtitle');
  if (titleEl) titleEl.textContent = meta.title;
  if (subEl) subEl.textContent = meta.subtitle;

  const shell = document.getElementById('dashboard-app');
  if (shell) shell.classList.toggle('is-chat-mode', target === 'chat');

  closeDrawer();
  closeCommandSheet();

  if (target === 'home') {
    renderHome();
    loadAdConfig();
  }
  if (target === 'messages') syncMessagesFromBrain();
  if (target === 'shop') {
    loadShopData();
    loadAdConfig();
  }
  if (target === 'spin') renderSpin();
  if (target === 'leaderboard') loadLeaderboardsData();
  if (target === 'auth') renderAuthView();
  if (target === 'admin') loadAdminCenter();
  if (target === 'chat') focusChatInput();
}

function bindModalClosers() {
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.getAttribute('data-close-modal')));
  });

  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeModal(backdrop.id);
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal-backdrop:not([hidden])').forEach((m) => closeModal(m.id));
      closeDrawer();
      closeCommandSheet();
    }
  });
}

/* ============================================================
   MODE 1: SEND PAGE RESOLVER (/?u=TARGET_ID)
   ============================================================ */
function renderDynamicTagChips(containerId, items, groupName) {
  const wrap = document.getElementById(containerId);
  if (!wrap || !Array.isArray(items) || items.length === 0) return;
  wrap.innerHTML = '';
  items.forEach((item) => {
    const val = typeof item === 'string' ? item : item.value;
    const label = typeof item === 'string' ? item : item.label || item.value;
    if (!val) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tag-chip';
    btn.setAttribute('data-group', groupName);
    btn.setAttribute('data-value', val);
    btn.setAttribute('aria-pressed', 'false');
    btn.textContent = label;
    wrap.appendChild(btn);
  });
}

async function initConfessionMode(targetUser) {
  const confApp = document.getElementById('confession-app');
  const dashApp = document.getElementById('dashboard-app');
  if (dashApp) dashApp.hidden = true;
  if (confApp) confApp.hidden = false;

  const loadingEl = document.getElementById('conf-loading');
  const errorEl = document.getElementById('conf-error');
  const errorText = document.getElementById('conf-error-text');
  const formWrap = document.getElementById('conf-form-wrap');
  const successEl = document.getElementById('conf-success');

  let promptsList = [...CONFESSION_STARTER_PROMPTS];
  let promptIdx = 0;
  let activePrompt = '';
  let resolvedRecipientUid = targetUser;
  let selectedRelation = '';
  let selectedGender = '';

  function fillConfessionPrompt(promptText) {
    const textarea = document.getElementById('conf-message');
    if (!textarea || !promptText) return;
    textarea.value = promptText;
    textarea.focus();
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function renderPromptChips() {
    const wrap = document.getElementById('conf-prompt-chips');
    if (!wrap) return;
    wrap.innerHTML = '';
    promptsList.forEach((promptText) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'prompt-tap-chip';
      btn.textContent = promptText;
      btn.addEventListener('click', () => {
        activePrompt = promptText;
        showActivePrompt();
        fillConfessionPrompt(promptText);
      });
      wrap.appendChild(btn);
    });
  }

  function showActivePrompt() {
    const promptTextEl = document.getElementById('conf-prompt-text');
    const promptSep = document.getElementById('conf-prompt-sep');
    if (promptTextEl && activePrompt) {
      promptTextEl.textContent = activePrompt;
      promptTextEl.hidden = false;
      if (promptSep) promptSep.hidden = false;
    }
  }

  function bindTagChipHandlers() {
    document.querySelectorAll('.tag-chip[data-group]').forEach((chip) => {
      chip.addEventListener('click', () => {
        const group = chip.getAttribute('data-group');
        const val = chip.getAttribute('data-value') || '';
        const already = chip.classList.contains('is-selected');

        document.querySelectorAll(`.tag-chip[data-group="${group}"]`).forEach((c) => {
          c.classList.remove('is-selected');
          c.setAttribute('aria-pressed', 'false');
        });

        if (!already) {
          chip.classList.add('is-selected');
          chip.setAttribute('aria-pressed', 'true');
          if (group === 'relation') selectedRelation = val;
          if (group === 'gender') selectedGender = val;
        } else {
          if (group === 'relation') selectedRelation = '';
          if (group === 'gender') selectedGender = '';
        }
      });
    });
  }

  async function loadRecipient() {
    if (loadingEl) loadingEl.hidden = false;
    if (errorEl) errorEl.hidden = true;
    if (formWrap) formWrap.hidden = true;
    if (successEl) successEl.hidden = true;

    try {
      const data = await fetchRecipientForm(targetUser);
      const user = data.user || data.recipient || data;
      resolvedRecipientUid = String(
        data.target_id || user.user_id || user.uid || user.telegram_uid || targetUser
      );

      const displayName = data.name || user.name || user.first_name || targetUser;
      const nameEl = document.getElementById('conf-recipient-name');
      const initialEl = document.getElementById('conf-initial');
      const handleEl = document.getElementById('conf-recipient-handle');
      if (nameEl) nameEl.textContent = displayName;
      if (initialEl) initialEl.textContent = getInitial(displayName);
      if (handleEl && user.username) {
        handleEl.textContent = `@${String(user.username).replace(/^@+/, '')}`;
        handleEl.hidden = false;
      }

      if (Array.isArray(data.prompts) && data.prompts.length > 0) {
        promptsList = data.prompts;
      } else {
        promptsList = [...CONFESSION_STARTER_PROMPTS];
      }

      if (data.tags?.relations) {
        renderDynamicTagChips('conf-relation-chips', data.tags.relations, 'relation');
      }
      if (data.tags?.genders) {
        renderDynamicTagChips('conf-gender-chips', data.tags.genders, 'gender');
      }
      bindTagChipHandlers();

      promptIdx = Math.floor(Math.random() * promptsList.length);
      activePrompt = promptsList[promptIdx] || '';
      showActivePrompt();
      renderPromptChips();

      const diceBtn = document.getElementById('conf-dice-btn');
      if (diceBtn) diceBtn.hidden = false;

      if (loadingEl) loadingEl.hidden = true;
      if (formWrap) formWrap.hidden = false;
    } catch (err) {
      if (loadingEl) loadingEl.hidden = true;
      if (errorText) {
        errorText.textContent = err.isNotFound
          ? 'User does not exist or their link is inactive.'
          : err.message || 'Recipient could not be loaded.';
      }
      if (errorEl) errorEl.hidden = false;
    }
  }

  document.getElementById('conf-dice-btn')?.addEventListener('click', () => {
    if (promptsList.length === 0) return;
    promptIdx = (promptIdx + 1) % promptsList.length;
    activePrompt = promptsList[promptIdx];
    showActivePrompt();
    fillConfessionPrompt(activePrompt);
  });

  document.getElementById('conf-prompt-text')?.addEventListener('click', () => {
    if (activePrompt) fillConfessionPrompt(activePrompt);
  });

  const msgTextarea = document.getElementById('conf-message');
  const charCountEl = document.getElementById('conf-char-count');
  const charProgress = document.getElementById('conf-char-progress');

  msgTextarea?.addEventListener('input', () => {
    const len = msgTextarea.value.length;
    if (charCountEl) charCountEl.textContent = String(len);
    if (charProgress) charProgress.style.width = `${Math.min(100, (len / 500) * 100)}%`;
  });

  bindTagChipHandlers();

  document.getElementById('conf-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = msgTextarea ? msgTextarea.value.trim() : '';
    const nickname = document.getElementById('conf-nickname')?.value.trim() || '';
    const errEl = document.getElementById('conf-submit-error');
    const btn = document.getElementById('conf-submit-btn');

    if (errEl) errEl.hidden = true;
    if (!text) {
      if (errEl) {
        errEl.textContent = 'Write a message first.';
        errEl.hidden = false;
      }
      return;
    }

    if (btn) btn.disabled = true;
    try {
      await sendAnonymousConfession({
        target_id: resolvedRecipientUid,
        message: text,
        tag_gender: selectedGender || null,
        tag_relation: selectedRelation || null,
        nickname: nickname || undefined,
        prompt: activePrompt || undefined,
        source: 'websent',
      });

      if (formWrap) formWrap.hidden = true;
      if (successEl) successEl.hidden = false;
      showToast('Message delivered anonymously!');
    } catch (err) {
      const msg = err.message || 'Failed to deliver message.';
      if (errEl) {
        errEl.textContent = msg;
        errEl.hidden = false;
      }
      showToast(msg, true);
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  document.getElementById('conf-another-btn')?.addEventListener('click', () => {
    if (msgTextarea) msgTextarea.value = '';
    if (charCountEl) charCountEl.textContent = '0';
    if (charProgress) charProgress.style.width = '0%';
    if (successEl) successEl.hidden = true;
    if (formWrap) formWrap.hidden = false;
  });

  document.getElementById('conf-retry-btn')?.addEventListener('click', loadRecipient);
  await loadRecipient();
}

/* ============================================================
   MODE 2: CLEAN TELEGRAM WEB WORKSPACE
   ============================================================ */
let workspaceSyncInFlight = false;
let realtimeSyncStarted = false;

async function syncFullWorkspace() {
  if (workspaceSyncInFlight) return;
  workspaceSyncInFlight = true;
  try {
    await Promise.allSettled([
      syncLiveProfileFromBrain(),
      syncMessagesFromBrain(),
      loadAdConfig(),
    ]);
    renderShellState();
  } finally {
    workspaceSyncInFlight = false;
  }
}

function startRealtimeWorkspaceSync() {
  if (realtimeSyncStarted) return;
  realtimeSyncStarted = true;
  window.addEventListener('focus', () => {
    if (getEffectiveUid()) syncFullWorkspace();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && getEffectiveUid()) syncFullWorkspace();
  });
  window.setInterval(() => {
    if (!document.hidden && getEffectiveUid()) syncFullWorkspace();
  }, 20000);
}

async function initDashboardMode() {
  const confApp = document.getElementById('confession-app');
  const dashApp = document.getElementById('dashboard-app');
  if (confApp) confApp.hidden = true;
  if (dashApp) dashApp.hidden = false;

  registerRouter(switchModule);
  onStateChange(() => {
    renderShellState();
    renderMessages();
  });

  document.getElementById('topbar-menu-btn')?.addEventListener('click', toggleDrawer);
  document.getElementById('drawer-close-btn')?.addEventListener('click', closeDrawer);
  document.getElementById('drawer-backdrop')?.addEventListener('click', closeDrawer);

  document.querySelectorAll('.nav-item[data-module]').forEach((item) => {
    item.addEventListener('click', () => switchModule(item.getAttribute('data-module')));
  });

  document.querySelectorAll('[data-jump-module]').forEach((card) => {
    card.addEventListener('click', () => switchModule(card.getAttribute('data-jump-module')));
  });

  document.querySelectorAll('[data-lb-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      appState.lbTab = tab.getAttribute('data-lb-tab') === 'rich' ? 'rich' : 'messages';
      document.querySelectorAll('[data-lb-tab]').forEach((el) => {
        el.classList.toggle('is-active', el === tab);
      });
      renderLeaderboardView();
    });
  });

  document.getElementById('header-coins-btn')?.addEventListener('click', () => switchModule('shop'));
  document.getElementById('drawer-recharge-btn')?.addEventListener('click', () => switchModule('shop'));
  document.getElementById('header-avatar-btn')?.addEventListener('click', () => switchModule('auth'));
  document.getElementById('sidebar-studio-btn')?.addEventListener('click', () => {
    closeDrawer();
    openModal('modal-studio');
  });

  initHome({
    onRetryRegistration: syncFullWorkspace,
    onOnboardingComplete: syncFullWorkspace,
  });
  initMessages();
  initChat();
  initShop();
  initAuth({ onAuthenticatedSync: syncFullWorkspace });
  initAdmin();
  initAdsgram();

  renderShellState();
  await ensureWebSessionRegistered();
  renderShellState();
  maybePromptQuickProfile();
  startRealtimeWorkspaceSync();

  if (getEffectiveUid()) {
    syncFullWorkspace();
  }
}

async function bootstrap() {
  bindModalClosers();
  initErrorCopySystem();
  initFirestoreClient().catch(() => {});
  const params = new URLSearchParams(window.location.search);
  const targetUser = (params.get('u') || '').trim();
  if (targetUser) {
    await initConfessionMode(targetUser);
  } else {
    await initDashboardMode();
  }
}

bootstrap();
