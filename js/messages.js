import {
  appState,
  getEffectiveUid,
  formatDateTime,
  openModal,
  closeModal,
  showToast,
  createErrorCopyButton,
} from './config.js';
import { fetchLiveMessages, unlockMessageClue, sendMessageReply } from './api.js';
import { saveSession } from './state.js';

function getMessageClues(msg) {
  return msg.clues && typeof msg.clues === 'object' ? msg.clues : msg;
}

function isClueUnlocked(msg) {
  if (typeof msg.is_unlocked === 'boolean') return msg.is_unlocked;
  const c = getMessageClues(msg);
  return Boolean(c.gender || c.tag_gender || c.device || c.city || c.relation || c.tag_relation);
}

function renderMessagesSkeleton(container) {
  container.innerHTML = '';
  for (let i = 0; i < 3; i += 1) {
    const card = document.createElement('div');
    card.className = 'console-card skeleton-pack';
    card.innerHTML =
      '<div class="skeleton-bar w-45 shimmer"></div><div class="skeleton-bar w-75 shimmer"></div><div class="skeleton-btn shimmer"></div>';
    container.appendChild(card);
  }
}

function updateDrawerInboxBadge() {
  const countEl = document.getElementById('nav-msg-count');
  if (countEl) {
    countEl.textContent = String(appState.messages.length);
  }
}

export function renderMessages(errorMsg = '') {
  const listEl = document.getElementById('messages-list');
  if (!listEl) return;

  updateDrawerInboxBadge();

  if (appState.messagesLoading) {
    renderMessagesSkeleton(listEl);
    return;
  }

  listEl.innerHTML = '';

  if (errorMsg) {
    const card = document.createElement('div');
    card.className = 'console-card empty-state';
    const title = document.createElement('h3');
    title.className = 'state-title';
    title.textContent = 'Unable to load messages';
    const desc = document.createElement('p');
    desc.className = 'state-desc allow-copy';
    desc.textContent = errorMsg;
    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'btn-tonal btn-sm';
    retryBtn.textContent = 'Retry';
    retryBtn.addEventListener('click', syncMessagesFromBrain);
    const copyBtn = createErrorCopyButton(errorMsg);
    card.append(title, desc, retryBtn, copyBtn);
    listEl.appendChild(card);
    return;
  }

  const filter = appState.msgFilter || 'all';
  const filtered = appState.messages.filter((msg) => {
    const unlocked = isClueUnlocked(msg);
    if (filter === 'unlocked') return unlocked;
    if (filter === 'locked') return !unlocked;
    return true;
  });

  if (filtered.length === 0) {
    const card = document.createElement('div');
    card.className = 'console-card empty-state';
    const title = document.createElement('h3');
    title.className = 'state-title';
    title.textContent =
      filter === 'all' ? 'No messages yet' : `No ${filter} messages found`;
    const desc = document.createElement('p');
    desc.className = 'state-desc';
    desc.textContent =
      'Share your 8-digit secret link from Home to start receiving anonymous confessions.';
    card.append(title, desc);
    listEl.appendChild(card);
    return;
  }

  filtered.forEach((msg) => {
    const unlocked = isClueUnlocked(msg);
    const clues = getMessageClues(msg);
    const card = document.createElement('article');
    card.className = 'console-card message-card';

    const topRow = document.createElement('div');
    topRow.className = 'message-top';

    const statusBadge = document.createElement('span');
    statusBadge.className = 'mono-code';
    statusBadge.textContent = unlocked ? 'Clues Unlocked' : 'Anonymous Message';

    const timeSpan = document.createElement('span');
    timeSpan.textContent = formatDateTime(msg.createdAt || msg.created_at || msg.timestamp);

    topRow.append(statusBadge, timeSpan);
    card.appendChild(topRow);

    if (msg.prompt) {
      const promptEl = document.createElement('p');
      promptEl.className = 'message-prompt-label';
      promptEl.textContent = msg.prompt;
      card.appendChild(promptEl);
    }

    const bodyEl = document.createElement('p');
    bodyEl.className = 'message-body-text allow-copy';
    bodyEl.textContent = msg.message || msg.text || '';
    card.appendChild(bodyEl);

    if (unlocked) {
      const clueBox = document.createElement('div');
      clueBox.className = 'clue-box';
      const parts = [];
      const genderVal = clues.gender || clues.tag_gender || msg.tag_gender || msg.gender;
      const relationVal =
        clues.relation || clues.tag_relation || clues.connection || msg.tag_relation || msg.connection;
      if (clues.nickname || msg.nickname) parts.push(`Nickname: ${clues.nickname || msg.nickname}`);
      if (genderVal) parts.push(`Gender: ${genderVal}`);
      if (relationVal) parts.push(`Relation: ${relationVal}`);
      if (clues.device) parts.push(`Device: ${clues.device}`);
      if (clues.city) parts.push(`City: ${clues.city}`);
      clueBox.textContent =
        parts.length > 0 ? parts.join(' · ') : 'No clue metadata attached.';
      card.appendChild(clueBox);
    }

    if (msg.reply) {
      const replyBox = document.createElement('div');
      replyBox.className = 'reply-preview allow-copy';
      replyBox.textContent = `Reply: ${msg.reply}`;
      card.appendChild(replyBox);
    }

    const actions = document.createElement('div');
    actions.className = 'message-actions';

    if (!unlocked) {
      const unlockBtn = document.createElement('button');
      unlockBtn.type = 'button';
      unlockBtn.className = 'btn-tonal btn-sm';
      unlockBtn.textContent = appState.session?.is_vip ? 'Unlock Clues (VIP)' : 'Unlock Clues';
      unlockBtn.addEventListener('click', () => handleUnlockClues(msg, unlockBtn));
      actions.appendChild(unlockBtn);
    }

    if (!msg.reply) {
      const replyBtn = document.createElement('button');
      replyBtn.type = 'button';
      replyBtn.className = 'btn-secondary btn-sm';
      replyBtn.textContent = 'Reply';
      replyBtn.addEventListener('click', () => openReplyModal(msg));
      actions.appendChild(replyBtn);
    }

    if (actions.children.length > 0) {
      card.appendChild(actions);
    }

    listEl.appendChild(card);
  });
}

async function handleUnlockClues(msg, btn) {
  const uid = getEffectiveUid();
  if (!uid || !msg.id) return;

  const originalLabel = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Unlocking...';

  try {
    const res = await unlockMessageClue(uid, msg.id);
    const target = appState.messages.find((item) => item.id === msg.id);
    if (target) {
      target.is_unlocked = true;
      target.clues = res.clues || res;
    }

    if (appState.session && typeof res.balance === 'number') {
      saveSession({ ...appState.session, coins: res.balance });
    }

    renderMessages();
    showToast('Sender clues unlocked!');
  } catch (err) {
    btn.disabled = false;
    btn.textContent = originalLabel;
    showToast(err.message || 'Could not unlock sender clues.', true);
  }
}

const QUICK_REPLY_STARTERS = [
  'Thanks! Appreciate it ✨',
  'Haha, tell me who you are! 👀',
  'That really made my day 💛',
  'Wait, really?! Let us talk 💬',
];

function openReplyModal(msg) {
  appState.replyMessageId = msg.id;
  const preview = document.getElementById('reply-context-preview');
  const input = document.getElementById('reply-text-input');
  const chipsWrap = document.getElementById('reply-starter-chips');
  const errEl = document.getElementById('reply-modal-error');
  if (preview) {
    preview.textContent = `"${msg.message || msg.text || ''}"`;
  }
  if (chipsWrap) {
    chipsWrap.innerHTML = '';
    QUICK_REPLY_STARTERS.forEach((starter) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'prompt-tap-chip';
      btn.textContent = starter;
      btn.addEventListener('click', () => {
        if (!input) return;
        input.value = starter;
        input.focus();
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      chipsWrap.appendChild(btn);
    });
  }
  if (input) input.value = '';
  if (errEl) {
    errEl.textContent = '';
    errEl.hidden = true;
  }
  openModal('modal-reply');
}

async function handleReplySubmit(e) {
  e.preventDefault();
  const uid = getEffectiveUid();
  const msgId = appState.replyMessageId;
  const input = document.getElementById('reply-text-input');
  const errEl = document.getElementById('reply-modal-error');
  const submitBtn = document.getElementById('reply-submit-btn');
  const replyText = input ? input.value.trim() : '';

  if (errEl) errEl.hidden = true;
  if (!uid || !msgId || !replyText) {
    if (errEl) {
      errEl.textContent = 'Write a reply message before sending.';
      errEl.hidden = false;
    }
    return;
  }

  if (submitBtn) submitBtn.disabled = true;

  try {
    const res = await sendMessageReply(uid, msgId, replyText);
    const target = appState.messages.find((item) => item.id === msgId);
    if (target) {
      target.reply = res.reply || replyText;
    }

    if (appState.session && typeof res.balance === 'number') {
      saveSession({ ...appState.session, coins: res.balance });
    }

    closeModal('modal-reply');
    renderMessages();
    showToast('Reply sent!');
  } catch (err) {
    const msg = err.message || 'Failed to send reply.';
    if (errEl) {
      errEl.textContent = msg;
      errEl.hidden = false;
    }
    showToast(msg, true);
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

export async function syncMessagesFromBrain() {
  const uid = getEffectiveUid();
  if (!uid || !appState.authToken) {
    appState.messages = [];
    renderMessages();
    return;
  }

  appState.messagesLoading = true;
  renderMessages();

  try {
    const res = await fetchLiveMessages(uid);
    appState.messages = Array.isArray(res.messages) ? res.messages : [];
    appState.messagesLoading = false;
    if (appState.session) {
      const count = typeof res.count === 'number' ? res.count : appState.messages.length;
      if (count !== appState.session.message_count) {
        saveSession({ ...appState.session, message_count: count });
      }
    }
    renderMessages();
  } catch (err) {
    appState.messagesLoading = false;
    if (err.isNotFound) {
      appState.messages = [];
      renderMessages();
      return;
    }
    const msg = err.message || 'Could not load inbox messages.';
    showToast(msg, true);
    renderMessages(msg);
  }
}

export function initMessages() {
  document.querySelectorAll('[data-msg-filter]').forEach((tab) => {
    tab.addEventListener('click', () => {
      appState.msgFilter = tab.getAttribute('data-msg-filter') || 'all';
      document.querySelectorAll('[data-msg-filter]').forEach((el) => {
        el.classList.toggle('is-active', el === tab);
      });
      renderMessages();
    });
  });

  document.getElementById('reply-modal-form')?.addEventListener('submit', handleReplySubmit);
}
