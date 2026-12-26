import {
  appState,
  registerRouter,
  navigateTo,
  onStateChange,
  initErrorCopySystem,
  isAdminSession,
  getEffectiveUid,
  isDefaultPlaceholderName,
  WEB_UID_KEY,
  getInitial,
  openModal,
  closeModal,
  showToast,
} from './config.js';
import {
  fetchRecipientForm,
  sendAnonymousConfession,
  fetchLeaderboards,
} from './api.js';
import {
  ensureWebSessionRegistered,
  loadPersistedSession,
  resolveTelegramMiniAppSession,
  syncLiveProfileFromBrain,
} from './state.js';
import { initHome, renderHome, maybePromptQuickProfile } from './home.js';
import { initMessages, syncMessagesFromBrain } from './messages.js';
import { initChat, closeCommandSheet, onChatModuleOpened } from './chat.js';
import { initShop, loadShopData } from './shop.js';
import { initAuth, renderAuthView } from './auth.js';
import { initAdmin, loadAdminCenter } from './admin.js';
import { initAdsgram, loadAdConfig } from './adsgram.js';
import { initFirestoreClient } from './firebase.js';
import {
  initNotifications,
  syncNotificationsFromBrain,
  renderNotificationsList,
  renderNotificationDetail,
} from './notifications.js';

const MODULE_META = {
  home: { title: 'Dashboard', subtitle: 'Manage your secret confession link, inbox, and rewards.' },
  messages: { title: 'Secret Inbox', subtitle: 'Unlock clues or reply anonymously.' },
  chat: { title: 'MesglyBot', subtitle: 'Commands, /profile editor, and instant updates.' },
  shop: { title: 'Coins & VIP Store', subtitle: 'Choose a coin pack or VIP pass via bKash or Nagad.' },
  spin: { title: 'Daily Lucky Spin', subtitle: 'Spin once every 24h for up to 500 coins.' },
  leaderboard: { title: 'Leaderboard', subtitle: 'Top community creators and coin balances.' },
  auth: { title: 'Settings & Telegram Link', subtitle: 'Session profile, 6-digit OTP verification, and legal.' },
  admin: { title: 'Master Admin Panel', subtitle: 'Orders, user controls, packages, and AdsGram config.' },
  notifications: { title: 'Notifications', subtitle: 'Announcements, coin & VIP updates, and account alerts.' },
  'notification-detail': { title: 'Notification', subtitle: '' },
};

function getModuleElement(name) {
  if (name === 'notifications') return document.getElementById('view-notifications');
  if (name === 'notification-detail') return document.getElementById('view-notification-detail');
  return document.getElementById(`module-${name}`);
}

let realtimeSyncTimer = null;
let selectedRelation = 'Friend';
let selectedGender = 'Hidden';
let resolvedTargetUid = '';

function setDrawerOpen(open) {
  const sidebar = document.getElementById('app-sidebar');
  const backdrop = document.getElementById('drawer-backdrop');
  if (!sidebar || !backdrop) return;
  const isOpen = Boolean(open);
  sidebar.classList.toggle('is-open', isOpen);
  backdrop.hidden = !isOpen;
  document.body.classList.toggle('is-drawer-open', isOpen);
}

function syncDrawerAccordionForTarget(target) {
  const activeBtn = document.querySelector(`.drawer-accordion-panel [data-nav="${target}"]`);
  const accordion = activeBtn?.closest('.drawer-accordion');
  if (!accordion) return;
  const trigger = accordion.querySelector('.drawer-accordion-trigger');
  const panel = accordion.querySelector('.drawer-accordion-panel');
  accordion.classList.add('is-open');
  if (trigger) trigger.setAttribute('aria-expanded', 'true');
  if (panel) panel.hidden = false;
}

export function switchModule(moduleName) {
  const isScrollToSpin = moduleName === 'spin';
  let target = isScrollToSpin ? 'home' : MODULE_META[moduleName] ? moduleName : 'home';
  if (target === 'admin' && !isAdminSession()) {
    target = 'home';
  }
  if (target === 'notification-detail' && !appState.selectedNotificationId) {
    target = 'notifications';
  }

  appState.currentModule = target;
  setDrawerOpen(false);
  closeCommandSheet();

  Object.keys(MODULE_META).forEach((name) => {
    const el = getModuleElement(name);
    if (el) el.hidden = name !== target;
  });

  const activeNavKey = isScrollToSpin ? 'spin' : target;
  document.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.getAttribute('data-nav') === activeNavKey);
  });
  document
    .getElementById('header-notifications-btn')
    ?.classList.toggle('is-active', target === 'notifications' || target === 'notification-detail');
  syncDrawerAccordionForTarget(activeNavKey);

  const shell = document.getElementById('dashboard-app');
  if (shell) {
    shell.classList.toggle('is-chat-mode', target === 'chat');
    shell.classList.toggle('is-notif-detail-mode', target === 'notification-detail');
  }

  const meta = MODULE_META[target];
  const viewTitle = document.getElementById('view-title');
  const viewSubtitle = document.getElementById('view-subtitle');
  if (viewTitle) viewTitle.textContent = meta.title;
  if (viewSubtitle) viewSubtitle.textContent = meta.subtitle;

  const targetHash = isScrollToSpin ? '#spin' : `#${target}`;
  if (window.location.hash !== targetHash) {
    try {
      window.history.replaceState(null, '', targetHash);
    } catch {
      // ignore hash update failure
    }
  }

  if (target === 'home') {
    renderHome();
    if (isScrollToSpin) {
      requestAnimationFrame(() => {
        document
          .getElementById('home-spin-card')
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    }
  }
  if (target === 'messages') void syncMessagesFromBrain();
  if (target === 'chat') void onChatModuleOpened();
  if (target === 'shop') {
    void loadShopData();
  }
  if (target === 'leaderboard') void loadLeaderboardsData();
  if (target === 'auth') renderAuthView();
  if (target === 'admin') void loadAdminCenter();
  if (target === 'notifications') {
    renderNotificationsList();
    void syncNotificationsFromBrain();
  }
  if (target === 'notification-detail') {
    renderNotificationDetail();
  }
}

export function renderShellState() {
  const session = appState.session;
  const uid = getEffectiveUid(session);
  const name = session?.name || 'Guest';
  const coins = String(Number(session?.coins ?? 0));
  const initial = getInitial(name);

  const headerCoins = document.getElementById('header-coins-value');
  const drawerCoins = document.getElementById('drawer-coins-value');
  const drawerInitial = document.getElementById('drawer-avatar-initial');
  const drawerName = document.getElementById('drawer-user-name');
  const drawerUid = document.getElementById('drawer-user-id');
  const drawerVerified = document.getElementById('drawer-verified-badge');
  const adminGroup = document.getElementById('drawer-admin-group');

  if (headerCoins) headerCoins.textContent = coins;
  if (drawerCoins) drawerCoins.textContent = coins;
  if (drawerInitial) drawerInitial.textContent = initial;
  if (drawerName) drawerName.textContent = name;
  if (drawerUid) {
    drawerUid.textContent = uid
      ? `${session?.username ? `@${session.username} • ` : ''}ID: ${uid}`
      : 'Profile setup needed';
  }
  if (drawerVerified) drawerVerified.hidden = !session?.is_connected;
  if (adminGroup) adminGroup.hidden = !isAdminSession(session);
}

let isLoadingLeaderboards = false;
let leaderboardErrorMsg = '';

export function renderLeaderboardView() {
  const container = document.getElementById('leaderboard-list');
  if (!container) return;

  const tab = appState.leaderboardTab || 'messages';
  const rows = (appState.leaderboards[tab] || []).slice(0, 10);

  if (isLoadingLeaderboards && rows.length === 0) {
    container.innerHTML = `
      <div class="loading-stack" style="padding: 12px 4px">
        <div class="skeleton-bar w-75 shimmer"></div>
        <div class="skeleton-bar w-45 shimmer"></div>
        <div class="skeleton-bar w-75 shimmer"></div>
      </div>
    `;
    return;
  }

  if (leaderboardErrorMsg && rows.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <p class="state-title">Could not load leaderboard</p>
        <p class="state-desc">${escapeHtml(leaderboardErrorMsg)}</p>
        <button type="button" id="lb-retry-btn" class="btn-tonal btn-sm">Retry</button>
      </div>
    `;
    container.querySelector('#lb-retry-btn')?.addEventListener('click', () => {
      void loadLeaderboardsData();
    });
    return;
  }

  if (rows.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon" aria-hidden="true">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
            <path d="M8 21h8" />
            <path d="M12 17v4" />
            <path d="M7 4h10v6a5 5 0 0 1-10 0V4z" />
            <path d="M7 6H4a2 2 0 0 0 0 4h3" />
            <path d="M17 6h3a2 2 0 0 1 0 4h-3" />
          </svg>
        </div>
        <h3>No leaderboard rankings yet</h3>
        <p>Community rankings will appear here as activity grows.</p>
      </div>
    `;
    return;
  }

  const metricLabel = tab === 'rich' ? 'Coins' : 'Messages';
  container.innerHTML = `
    <table class="tg-table lb-table">
      <thead>
        <tr>
          <th>#</th>
          <th>Creator</th>
          <th class="num-col">${metricLabel}</th>
        </tr>
      </thead>
      <tbody>
        ${rows
          .map((item, idx) => {
            const rankNum = Number(item.rank || idx + 1);
            const val =
              tab === 'rich'
                ? Number(item.coins ?? 0)
                : Number(item.total_received ?? item.messages_count ?? 0);
            const display = item.name || item.username || `User ${item.user_id || rankNum}`;
            const handle = item.username ? `@${String(item.username).replace(/^@/, '')}` : '';
            const vipMark = item.is_vip || item.vip_tier ? '<span class="lb-vip-mark" title="VIP">⭐</span>' : '';
            const rankCls = rankNum <= 3 ? ` is-top-${rankNum}` : '';
            return `
              <tr>
                <td class="tabular-nums"><span class="lb-rank-badge${rankCls}">${rankNum}</span></td>
                <td class="lb-creator-cell">
                  <strong>${escapeHtml(display)}</strong>${vipMark}
                  ${handle ? `<span class="lb-handle"> (${escapeHtml(handle)})</span>` : ''}
                </td>
                <td class="num-col">${val.toLocaleString()}</td>
              </tr>
            `;
          })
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

export async function loadLeaderboardsData() {
  isLoadingLeaderboards = true;
  leaderboardErrorMsg = '';
  renderLeaderboardView();
  try {
    const data = await fetchLeaderboards();
    appState.leaderboards = {
      messages: Array.isArray(data.messages) ? data.messages.slice(0, 10) : [],
      rich: Array.isArray(data.rich) ? data.rich.slice(0, 10) : [],
    };
  } catch (err) {
    leaderboardErrorMsg = err?.message || 'Unable to sync community rankings.';
  } finally {
    isLoadingLeaderboards = false;
  }
  renderLeaderboardView();
}

let activeConfessionPrompts = [];
let confCharLimit = 500;
let isSendingConfession = false;

function selectConfessionPrompt(promptStr) {
  const clean = String(promptStr || '').trim();
  if (!clean) return;
  const promptEl = document.getElementById('conf-prompt-text');
  if (promptEl) promptEl.textContent = clean;
}

function applyPromptToConfessionTextarea(promptStr) {
  const clean = String(promptStr || '').trim();
  const textarea = document.getElementById('conf-message');
  if (!textarea || !clean) return;
  textarea.value = clean;
  textarea.focus();
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
}

function renderConfessionPrompts(prompts) {
  activeConfessionPrompts = Array.isArray(prompts) ? prompts.filter(Boolean) : [];
  const card = document.querySelector('#conf-send-form .prompt-card');
  const initialPrompt = activeConfessionPrompts[0] || '';
  if (card) card.hidden = !initialPrompt;
  if (initialPrompt) {
    selectConfessionPrompt(initialPrompt);
  }
}

function renderConfessionTagGroup(containerId, items, attrName, onSelect, includeHiddenDefault = false) {
  const wrap = document.getElementById(containerId);
  if (!wrap || !Array.isArray(items) || items.length === 0) return;

  wrap.innerHTML = '';
  const list = includeHiddenDefault
    ? [{ label: 'Keep Hidden', value: 'Hidden' }, ...items]
    : items;

  list.forEach((item, idx) => {
    const label = String(item?.label || item?.name || item || '').trim();
    const val = String(item?.value || item?.id || label).trim();
    if (!label) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `tag-chip${idx === 0 ? ' is-selected' : ''}`;
    btn.setAttribute(attrName, val);
    btn.textContent = label;
    btn.addEventListener('click', () => {
      onSelect(val);
      wrap.querySelectorAll('.tag-chip').forEach((c) => {
        c.classList.toggle('is-selected', c === btn);
      });
    });
    wrap.appendChild(btn);
    if (idx === 0) onSelect(val);
  });
}

async function loadRecipientForm(targetParam) {
  const loadingEl = document.getElementById('conf-loading');
  const errorEl = document.getElementById('conf-error');
  const errorDesc = document.getElementById('conf-error-desc');
  const formWrap = document.getElementById('conf-form-wrap');
  const successEl = document.getElementById('conf-success');

  if (loadingEl) loadingEl.hidden = false;
  if (errorEl) errorEl.hidden = true;
  if (formWrap) formWrap.hidden = true;
  if (successEl) successEl.hidden = true;

  try {
    const res = await fetchRecipientForm(targetParam);
    const user = res?.user || res?.recipient || res?.target || res;
    resolvedTargetUid = String(
      res?.resolved_uid || res?.target_id || user?.user_id || targetParam
    ).trim();
    const displayName = user?.name || user?.full_name || user?.username || `User ${resolvedTargetUid}`;

    const nameEl = document.getElementById('conf-target-name');
    const avatarEl = document.getElementById('conf-target-avatar');
    const badgeEl = document.getElementById('conf-target-badge');

    if (nameEl) nameEl.textContent = displayName;
    if (avatarEl) avatarEl.textContent = getInitial(displayName);
    if (badgeEl) {
      badgeEl.textContent =
        user?.is_vip || user?.vip_tier ? 'VIP Verified Inbox ✓' : 'Anonymous Inbox Active';
    }

    if (Number(res?.char_limit) > 0) {
      confCharLimit = Number(res.char_limit);
      const msgInput = document.getElementById('conf-message');
      if (msgInput) {
        msgInput.setAttribute('maxlength', String(confCharLimit));
        msgInput.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }

    if (Array.isArray(res?.prompts)) {
      renderConfessionPrompts(res.prompts);
    } else {
      renderConfessionPrompts([]);
    }
    const relWrap = document.getElementById('conf-relation-chips');
    const relGroup = relWrap?.closest('.tag-group');
    if (Array.isArray(res?.tags?.relations) && res.tags.relations.length > 0) {
      if (relGroup) relGroup.hidden = false;
      renderConfessionTagGroup(
        'conf-relation-chips',
        res.tags.relations,
        'data-relation',
        (val) => {
          selectedRelation = val;
        }
      );
    } else if (relGroup) {
      relGroup.hidden = true;
    }

    const genWrap = document.getElementById('conf-gender-chips');
    const genGroup = genWrap?.closest('.tag-group');
    if (Array.isArray(res?.tags?.genders) && res.tags.genders.length > 0) {
      if (genGroup) genGroup.hidden = false;
      renderConfessionTagGroup(
        'conf-gender-chips',
        res.tags.genders,
        'data-gender',
        (val) => {
          selectedGender = val;
        },
        true
      );
    } else if (genGroup) {
      genGroup.hidden = true;
    }

    if (loadingEl) loadingEl.hidden = true;
    if (formWrap) formWrap.hidden = false;
  } catch (err) {
    if (loadingEl) loadingEl.hidden = true;
    if (errorDesc) {
      errorDesc.textContent =
        err?.message || 'User does not exist or their link is inactive.';
    }
    if (errorEl) errorEl.hidden = false;
  }
}

async function initConfessionMode(targetParam) {
  const confApp = document.getElementById('confession-app');
  const dashApp = document.getElementById('dashboard-app');
  if (dashApp) dashApp.hidden = true;
  if (confApp) confApp.hidden = false;

  const promptEl = document.getElementById('conf-prompt-text');
  const msgInput = document.getElementById('conf-message');
  const countEl = document.getElementById('conf-char-count');
  const progressEl = document.getElementById('conf-char-progress');

  promptEl?.addEventListener('click', () => {
    applyPromptToConfessionTextarea(promptEl.textContent || '');
  });

  promptEl?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      applyPromptToConfessionTextarea(promptEl.textContent || '');
    }
  });

  document.getElementById('conf-dice-btn')?.addEventListener('click', () => {
    if (activeConfessionPrompts.length === 0) return;
    const current = promptEl?.textContent?.trim() || '';
    const pool = activeConfessionPrompts.filter((p) => p !== current);
    const next = pool[Math.floor(Math.random() * pool.length)] || activeConfessionPrompts[0];
    selectConfessionPrompt(next);
  });

  msgInput?.addEventListener('input', () => {
    const len = msgInput.value.length;
    if (countEl) countEl.textContent = `${len} / ${confCharLimit}`;
    if (progressEl) progressEl.style.width = `${Math.min(100, (len / confCharLimit) * 100)}%`;
  });

  document.getElementById('conf-retry-btn')?.addEventListener('click', () => {
    void loadRecipientForm(targetParam);
  });

  const goHome = () => {
    window.location.href = window.location.pathname;
  };
  document.getElementById('conf-go-home-btn')?.addEventListener('click', goHome);
  document.getElementById('conf-create-own-btn')?.addEventListener('click', goHome);

  document.getElementById('conf-send-another-btn')?.addEventListener('click', () => {
    const successEl = document.getElementById('conf-success');
    const formWrap = document.getElementById('conf-form-wrap');
    if (successEl) successEl.hidden = true;
    if (formWrap) formWrap.hidden = false;
    if (msgInput) {
      msgInput.value = '';
      msgInput.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });

  document.getElementById('conf-send-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (isSendingConfession) return;

    const errEl = document.getElementById('conf-submit-error');
    const submitBtn = document.getElementById('conf-submit-btn');

    const messageText = msgInput?.value.trim() || '';
    if (!messageText) return;

    isSendingConfession = true;
    const submitLabel = submitBtn?.querySelector('.btn-label');
    if (errEl) {
      errEl.hidden = true;
      errEl.textContent = '';
    }
    if (submitBtn) {
      submitBtn.disabled = true;
      if (submitLabel) submitLabel.textContent = 'Sending...';
      else submitBtn.textContent = 'Sending...';
    }

    try {
      const activePrompt = promptEl?.textContent?.trim() || '';
      let storedWebUid = '';
      try {
        storedWebUid = String(localStorage.getItem(WEB_UID_KEY) || '').trim();
      } catch {
        storedWebUid = '';
      }
      const senderUid =
        getEffectiveUid() ||
        storedWebUid ||
        String(window.Telegram?.WebApp?.initDataUnsafe?.user?.id || '').trim();
      const tmaUser = window.Telegram?.WebApp?.initDataUnsafe?.user;
      const rawProfileName = String(
        appState.session?.name ||
          [tmaUser?.first_name, tmaUser?.last_name].filter(Boolean).join(' ') ||
          ''
      ).trim();
      const rawProfileUsername = String(
        appState.session?.username || tmaUser?.username || ''
      )
        .replace(/^@/, '')
        .trim();

      const confessionPayload = {
        target_id: resolvedTargetUid || targetParam,
        message: messageText,
        tag_relation: String(selectedRelation || 'friend').toLowerCase(),
      };
      if (senderUid) {
        confessionPayload.sender_id = senderUid;
        confessionPayload.sender_uid = senderUid;
      }
      if (rawProfileName && !isDefaultPlaceholderName(rawProfileName)) {
        confessionPayload.sender_name = rawProfileName;
        confessionPayload.sender_full_name = rawProfileName;
        confessionPayload.name = rawProfileName;
      }
      if (rawProfileUsername) {
        confessionPayload.sender_username = rawProfileUsername;
        confessionPayload.username = rawProfileUsername;
      }
      if (activePrompt && activePrompt !== messageText) {
        confessionPayload.prompt = activePrompt;
      }
      if (selectedGender && selectedGender !== 'Hidden') {
        confessionPayload.tag_gender = String(selectedGender).toLowerCase();
      }
      await sendAnonymousConfession(confessionPayload);

      if (msgInput) {
        msgInput.value = '';
        msgInput.dispatchEvent(new Event('input', { bubbles: true }));
      }
      const formWrap = document.getElementById('conf-form-wrap');
      const successEl = document.getElementById('conf-success');
      if (formWrap) formWrap.hidden = true;
      if (successEl) successEl.hidden = false;
    } catch (err) {
      if (errEl) {
        errEl.textContent = err?.message || 'Failed to send anonymous confession.';
        errEl.hidden = false;
      }
    } finally {
      isSendingConfession = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        if (submitLabel) submitLabel.textContent = 'Send Anonymously';
        else submitBtn.textContent = 'Send Anonymously';
      }
    }
  });

  await Promise.allSettled([
    (async () => {
      await resolveTelegramMiniAppSession();
      if (!getEffectiveUid()) {
        await loadPersistedSession();
      }
      if (getEffectiveUid()) {
        await syncLiveProfileFromBrain();
      }
    })(),
    loadRecipientForm(targetParam),
  ]);
}

export async function syncFullWorkspace() {
  if (!getEffectiveUid()) {
    renderShellState();
    renderHome();
    await Promise.allSettled([loadShopData(), loadLeaderboardsData()]);
    return;
  }

  await syncLiveProfileFromBrain();
  renderShellState();
  renderHome();

  await Promise.allSettled([
    syncMessagesFromBrain(),
    syncNotificationsFromBrain({ silent: true }),
    loadShopData(),
    loadAdConfig(),
    loadLeaderboardsData(),
  ]);

  if (appState.currentModule === 'chat') {
    void onChatModuleOpened();
  }
  if (isAdminSession() && appState.currentModule === 'admin') {
    await loadAdminCenter();
  }
}

function startRealtimeWorkspaceSync() {
  if (realtimeSyncTimer) clearInterval(realtimeSyncTimer);
  realtimeSyncTimer = setInterval(() => {
    if (document.visibilityState === 'visible' && getEffectiveUid() && !appState.needsOnboarding) {
      void syncLiveProfileFromBrain().then(() => {
        renderShellState();
        renderHome();
      });
      void syncNotificationsFromBrain({ silent: appState.currentModule !== 'notifications' });
      if (appState.currentModule === 'messages') {
        void syncMessagesFromBrain();
      }
    }
  }, 30000);
}

async function initDashboardMode() {
  const confApp = document.getElementById('confession-app');
  const dashApp = document.getElementById('dashboard-app');
  if (confApp) confApp.hidden = true;
  if (dashApp) dashApp.hidden = false;

  registerRouter(switchModule);

  onStateChange(() => {
    renderShellState();
    renderHome();
    if (appState.currentModule === 'auth') renderAuthView();
  });

  // Topbar & Drawer controls
  document.getElementById('topbar-menu-btn')?.addEventListener('click', () => {
    const sidebar = document.getElementById('app-sidebar');
    const isDesktop = window.innerWidth >= 1024;
    if (isDesktop && sidebar) {
      sidebar.classList.toggle('is-collapsed');
    } else if (sidebar) {
      setDrawerOpen(!sidebar.classList.contains('is-open'));
    }
  });

  document.getElementById('drawer-close-btn')?.addEventListener('click', () => setDrawerOpen(false));
  document.getElementById('drawer-backdrop')?.addEventListener('click', () => setDrawerOpen(false));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && document.body.classList.contains('is-drawer-open')) {
      setDrawerOpen(false);
    }
  });

  document.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mod = btn.getAttribute('data-nav');
      if (mod) navigateTo(mod);
    });
  });

  document.getElementById('header-coins-btn')?.addEventListener('click', () => navigateTo('shop'));
  document.getElementById('drawer-recharge-btn')?.addEventListener('click', () => navigateTo('shop'));
  document.getElementById('drawer-profile-btn')?.addEventListener('click', () => {
    setDrawerOpen(false);
    navigateTo('auth');
  });
  document.querySelectorAll('.drawer-accordion-trigger').forEach((trigger) => {
    trigger.addEventListener('click', () => {
      const accordion = trigger.closest('.drawer-accordion');
      const panel = accordion?.querySelector('.drawer-accordion-panel');
      if (!accordion || !panel) return;
      const nextOpen = !accordion.classList.contains('is-open');
      accordion.classList.toggle('is-open', nextOpen);
      trigger.setAttribute('aria-expanded', String(nextOpen));
      panel.hidden = !nextOpen;
    });
  });
  document.getElementById('sidebar-studio-btn')?.addEventListener('click', () => {
    setDrawerOpen(false);
    openModal('modal-studio');
  });

  // Quick Target Form (supports User ID, @username, or full link)
  document.querySelectorAll('.quick-target-form-js').forEach((form) => {
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const input = form.querySelector('#quick-target-input');
      let raw = input?.value.trim() || '';
      if (!raw) return;
      if (raw.includes('?u=')) {
        const m = raw.match(/[?&]u=([^&#]+)/i);
        if (m?.[1]) raw = decodeURIComponent(m[1]).trim();
      }
      raw = raw.replace(/^@/, '').trim();
      if (!raw) {
        showToast('Enter a valid User ID or @username.', true);
        return;
      }
      window.location.href = `${window.location.pathname}?u=${encodeURIComponent(raw)}`;
    });
  });

  // Leaderboard segment tabs
  document.querySelectorAll('[data-lb-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      const next = tab.getAttribute('data-lb-tab') || 'messages';
      appState.leaderboardTab = next;
      document.querySelectorAll('[data-lb-tab]').forEach((b) => {
        b.classList.toggle('is-active', b === tab);
      });
      renderLeaderboardView();
    });
  });

  // Global modal close handlers
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-close-modal');
      if (id) closeModal(id);
    });
  });

  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop && backdrop.id) {
        closeModal(backdrop.id);
      }
    });
  });

  initHome({ onProfileCreated: syncFullWorkspace });
  initMessages();
  initChat();
  initShop();
  initAdsgram();
  initAuth({ onAuthenticatedSync: syncFullWorkspace });
  initAdmin();
  initNotifications();

  await ensureWebSessionRegistered();
  renderShellState();
  renderHome();
  maybePromptQuickProfile();

  const initialHash = window.location.hash.replace(/^#/, '').trim();
  switchModule(MODULE_META[initialHash] ? initialHash : 'home');

  await syncFullWorkspace();
  startRealtimeWorkspaceSync();
}

async function bootstrap() {
  initErrorCopySystem();
  void initFirestoreClient();

  const params = new URLSearchParams(window.location.search);
  const targetUser = params.get('u');

  if (targetUser && targetUser.trim()) {
    await initConfessionMode(targetUser.trim());
  } else {
    await initDashboardMode();
  }
}

void bootstrap();
