import {
  appState,
  CONFESSION_STARTER_PROMPTS,
  getEffectiveUid,
  getInitial,
  registerRouter,
  onStateChange,
  openModal,
  closeModal,
  showToast,
} from './config.js';
import { fetchRecipientForm, sendAnonymousConfession } from './api.js';
import { loadStoredSession, syncLiveProfileFromBrain } from './state.js';
import { initHome, renderHome } from './home.js';
import { initMessages, syncMessagesFromBrain, renderMessages } from './messages.js';
import { initChat, focusChatInput, closeCommandSheet } from './chat.js';
import { initShop, loadShopData } from './shop.js';
import { initAuth, renderAuthView } from './auth.js';
import { initAdmin, loadAdminCenter } from './admin.js';

const MODULE_META = {
  home: {
    title: 'Home',
    subtitle: 'Your 8-digit secret link, live stats & daily spin',
  },
  messages: {
    title: 'Messages',
    subtitle: 'Anonymous confessions, clue unlocker & replies',
  },
  chat: {
    title: 'Live Chatbot',
    subtitle: '@MesglyBot',
  },
  shop: {
    title: 'Store',
    subtitle: 'Coin Packs, VIP Passes & bKash / Nagad checkout',
  },
  auth: {
    title: 'Settings',
    subtitle: 'Web ID, Telegram OTP verification & legal docs',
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
  const webId = appState.webUid || s?.web_uid || '—';
  const displayName = s?.is_connected && s?.name ? s.name : `Web #${webId}`;
  const subId = s?.is_connected && s?.telegram_uid ? `TG UID: ${s.telegram_uid}` : `Web ID: ${webId}`;
  const initial = s?.is_connected ? getInitial(displayName) : 'M';
  const coinsVal = typeof s?.coins === 'number' ? String(s.coins) : '0';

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

  const isAdmin = Boolean(s?.is_connected && s?.is_admin === true);
  const adminGroup = document.getElementById('drawer-admin-group');
  if (adminGroup) adminGroup.hidden = !isAdmin;

  renderHome();
  renderAuthView();
}

export function switchModule(moduleId) {
  let target = MODULE_META[moduleId] ? moduleId : 'home';
  if (target === 'admin' && !(appState.session?.is_connected && appState.session?.is_admin === true)) {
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

  if (target === 'home') renderHome();
  if (target === 'messages') syncMessagesFromBrain();
  if (target === 'shop') loadShopData();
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
   MODE 1: CLEAN ANONYMOUS CONFESSION SEND CARD (/?u=TARGET_ID)
   ============================================================ */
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

  function showActivePrompt() {
    const promptTextEl = document.getElementById('conf-prompt-text');
    const promptSep = document.getElementById('conf-prompt-sep');
    if (promptTextEl && activePrompt) {
      promptTextEl.textContent = activePrompt;
      promptTextEl.hidden = false;
      if (promptSep) promptSep.hidden = false;
    }
  }

  async function loadRecipient() {
    if (loadingEl) loadingEl.hidden = false;
    if (errorEl) errorEl.hidden = true;
    if (formWrap) formWrap.hidden = true;
    if (successEl) successEl.hidden = true;

    try {
      const data = await fetchRecipientForm(targetUser);
      const user = data.user || data.recipient || data;
      resolvedRecipientUid = String(user.uid || user.telegram_uid || user.web_uid || targetUser);

      const displayName = user.name || user.first_name || targetUser;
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

      promptIdx = Math.floor(Math.random() * promptsList.length);
      activePrompt = promptsList[promptIdx] || '';
      showActivePrompt();

      const diceBtn = document.getElementById('conf-dice-btn');
      if (diceBtn) diceBtn.hidden = false;

      if (loadingEl) loadingEl.hidden = true;
      if (formWrap) formWrap.hidden = false;
    } catch (err) {
      if (loadingEl) loadingEl.hidden = true;
      if (errorText) errorText.textContent = err.message || 'Recipient could not be loaded.';
      if (errorEl) errorEl.hidden = false;
      showToast(err.message || 'Could not load recipient.', true);
    }
  }

  document.getElementById('conf-dice-btn')?.addEventListener('click', () => {
    if (promptsList.length === 0) return;
    promptIdx = (promptIdx + 1) % promptsList.length;
    activePrompt = promptsList[promptIdx];
    showActivePrompt();
  });

  const msgTextarea = document.getElementById('conf-message');
  const charCountEl = document.getElementById('conf-char-count');
  const charProgress = document.getElementById('conf-char-progress');

  msgTextarea?.addEventListener('input', () => {
    const len = msgTextarea.value.length;
    if (charCountEl) charCountEl.textContent = String(len);
    if (charProgress) charProgress.style.width = `${Math.min(100, (len / 500) * 100)}%`;
  });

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
async function syncFullWorkspace() {
  await Promise.allSettled([
    syncLiveProfileFromBrain(),
    syncMessagesFromBrain(),
  ]);
  renderShellState();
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

  document.getElementById('header-coins-btn')?.addEventListener('click', () => switchModule('shop'));
  document.getElementById('drawer-recharge-btn')?.addEventListener('click', () => switchModule('shop'));
  document.getElementById('header-avatar-btn')?.addEventListener('click', () => switchModule('auth'));
  document.getElementById('sidebar-studio-btn')?.addEventListener('click', () => {
    closeDrawer();
    openModal('modal-studio');
  });

  loadStoredSession();
  initHome();
  initMessages();
  initChat();
  initShop();
  initAuth({ onAuthenticatedSync: syncFullWorkspace });
  initAdmin();

  renderShellState();

  if (getEffectiveUid()) {
    syncFullWorkspace();
  }
}

async function bootstrap() {
  bindModalClosers();
  const params = new URLSearchParams(window.location.search);
  const targetUser = (params.get('u') || '').trim();
  if (targetUser) {
    await initConfessionMode(targetUser);
  } else {
    await initDashboardMode();
  }
}

bootstrap();
