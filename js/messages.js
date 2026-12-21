import {
  appState,
  PREF_COMPACT_KEY,
  REPLY_STARTER_CHIPS,
  getEffectiveUid,
  formatDateTime,
  showToast,
  openModal,
  closeModal,
} from './config.js';
import { fetchLiveMessages, unlockMessageClue, sendMessageReply } from './api.js';
import { saveSession } from './state.js';

let activeReplyMessageId = null;

function isMessageUnlocked(msg) {
  return Boolean(msg?.is_unlocked || msg?.unlocked || msg?.clues_unlocked);
}

function renderReplyStarterChips() {
  const wrap = document.getElementById('reply-starter-chips');
  const input = document.getElementById('reply-text-input');
  if (!wrap || !input) return;

  wrap.innerHTML = '';
  REPLY_STARTER_CHIPS.forEach((chipText) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'prompt-tap-chip';
    btn.textContent = chipText;
    btn.addEventListener('click', () => {
      input.value = chipText;
      input.focus();
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    wrap.appendChild(btn);
  });
}

export function renderMessages() {
  const listEl = document.getElementById('messages-list');
  const navCountEl = document.getElementById('nav-msg-count');

  const allMessages = Array.isArray(appState.messages) ? appState.messages : [];
  if (navCountEl) {
    navCountEl.textContent = String(allMessages.length);
    navCountEl.hidden = allMessages.length === 0;
  }

  if (!listEl) return;
  listEl.classList.toggle('is-compact-inbox', localStorage.getItem(PREF_COMPACT_KEY) === 'true');

  const filter = appState.messageFilter || 'all';
  const filtered = allMessages.filter((m) => {
    if (filter === 'unlocked') return isMessageUnlocked(m);
    if (filter === 'locked') return !isMessageUnlocked(m);
    return true;
  });

  if (filtered.length === 0) {
    const emptyMsg =
      filter === 'all'
        ? 'No messages yet. Share your link to start!'
        : `No ${filter} messages yet. Switch tabs or share your link to receive more.`;
    listEl.innerHTML = `
      <div class="console-card empty-state">
        <div class="empty-state-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="5" width="18" height="14" rx="2" />
            <path d="m3 7 9 6 9-6" />
          </svg>
        </div>
        <p class="state-title">Inbox is empty</p>
        <p class="state-desc">${emptyMsg}</p>
      </div>
    `;
    return;
  }

  listEl.innerHTML = '';
  filtered.forEach((msg) => {
    const unlocked = isMessageUnlocked(msg);
    const msgId = String(msg.id || msg.message_id || msg._id || '');
    const card = document.createElement('article');
    card.className = 'console-card message-card';

    const top = document.createElement('div');
    top.className = 'message-top';
    top.innerHTML = `
      <span>${unlocked ? '🔓 Clue Unlocked' : '🔒 Clues Locked'}</span>
      <span>${formatDateTime(msg.created_at)}</span>
    `;
    card.appendChild(top);

    if (msg.prompt) {
      const promptEl = document.createElement('p');
      promptEl.className = 'message-prompt-label';
      promptEl.textContent = String(msg.prompt);
      card.appendChild(promptEl);
    }

    const bodyEl = document.createElement('p');
    bodyEl.className = 'message-body-text allow-copy';
    bodyEl.textContent = String(msg.message || msg.text || '');
    card.appendChild(bodyEl);

    if (unlocked) {
      const clueBox = document.createElement('div');
      clueBox.className = 'clue-box';
      const parts = [];
      if (msg.nickname) parts.push(`Hint: ${msg.nickname}`);
      if (msg.tag_relation) parts.push(`Relation: ${msg.tag_relation}`);
      if (msg.tag_gender) parts.push(`Gender: ${msg.tag_gender}`);
      clueBox.textContent = parts.length ? parts.join(' • ') : 'Sender provided no extra tags.';
      card.appendChild(clueBox);
    }

    if (msg.reply) {
      const replyBox = document.createElement('div');
      replyBox.className = 'reply-preview';
      replyBox.textContent = `Your Reply: ${msg.reply}`;
      card.appendChild(replyBox);
    }

    const actions = document.createElement('div');
    actions.className = 'message-actions';

    const LOCK_SVG = `<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></svg>`;
    const REPLY_SVG = `<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`;

    if (!unlocked && msgId) {
      const unlockBtn = document.createElement('button');
      unlockBtn.type = 'button';
      unlockBtn.className = 'btn-tonal';
      unlockBtn.innerHTML = `${LOCK_SVG}<span>Unlock Clues (50)</span>`;
      unlockBtn.addEventListener('click', () => handleUnlockClues(msgId, unlockBtn));
      actions.appendChild(unlockBtn);
    }

    if (msgId) {
      const replyBtn = document.createElement('button');
      replyBtn.type = 'button';
      replyBtn.className = 'btn-secondary';
      replyBtn.innerHTML = `${REPLY_SVG}<span>${msg.reply ? 'Edit Reply' : 'Reply'}</span>`;
      replyBtn.addEventListener('click', () => openReplyModal(msg));
      actions.appendChild(replyBtn);
    }

    card.appendChild(actions);
    listEl.appendChild(card);
  });
}

export async function handleUnlockClues(messageId, btnEl) {
  const uid = getEffectiveUid();
  if (!uid) return;

  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = 'Unlocking...';
  }

  try {
    const res = await unlockMessageClue(uid, messageId);
    const updated = res?.message || res?.clue || {};
    appState.messages = appState.messages.map((m) => {
      const id = String(m.id || m.message_id || m._id || '');
      if (id !== String(messageId)) return m;
      return {
        ...m,
        ...updated,
        is_unlocked: true,
      };
    });

    if (res?.coins !== undefined) {
      saveSession({ coins: Number(res.coins) });
    }
    showToast('Sender clues unlocked!');
    renderMessages();
  } catch (err) {
    showToast(err?.message || 'Not enough coins or unlock failed.', true);
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.textContent = 'Unlock Clues (50)';
    }
  }
}

export function openReplyModal(msg) {
  activeReplyMessageId = String(msg.id || msg.message_id || msg._id || '');
  const preview = document.getElementById('reply-context-preview');
  const input = document.getElementById('reply-text-input');
  const errEl = document.getElementById('reply-modal-error');

  if (preview) preview.textContent = String(msg.message || msg.text || '');
  if (input) input.value = String(msg.reply || '');
  if (errEl) {
    errEl.hidden = true;
    errEl.textContent = '';
  }

  renderReplyStarterChips();
  openModal('modal-reply');
  setTimeout(() => input?.focus(), 60);
}

async function handleReplySubmit(event) {
  event.preventDefault();
  const uid = getEffectiveUid();
  const input = document.getElementById('reply-text-input');
  const errEl = document.getElementById('reply-modal-error');
  const submitBtn = document.getElementById('reply-submit-btn');

  const replyText = input?.value.trim() || '';
  if (!uid || !activeReplyMessageId || !replyText) return;

  if (errEl) {
    errEl.hidden = true;
    errEl.textContent = '';
  }
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Sending...';
  }

  try {
    await sendMessageReply(uid, activeReplyMessageId, replyText);
    appState.messages = appState.messages.map((m) => {
      const id = String(m.id || m.message_id || m._id || '');
      return id === activeReplyMessageId ? { ...m, reply: replyText } : m;
    });
    closeModal('modal-reply');
    showToast('Reply sent!');
    renderMessages();
  } catch (err) {
    if (errEl) {
      errEl.textContent = err?.message || 'Could not send reply.';
      errEl.hidden = false;
    }
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Send Reply';
    }
  }
}

export async function syncMessagesFromBrain() {
  const uid = getEffectiveUid();
  if (!uid || appState.needsOnboarding) return [];
  try {
    const list = await fetchLiveMessages(uid);
    appState.messages = Array.isArray(list) ? list : [];
    renderMessages();
    return appState.messages;
  } catch {
    return appState.messages;
  }
}

export function initMessages() {
  document.querySelectorAll('[data-msg-filter]').forEach((tab) => {
    tab.addEventListener('click', () => {
      const filter = tab.getAttribute('data-msg-filter') || 'all';
      appState.messageFilter = filter;
      document.querySelectorAll('[data-msg-filter]').forEach((btn) => {
        btn.classList.toggle('is-active', btn === tab);
      });
      renderMessages();
    });
  });

  document
    .getElementById('reply-modal-form')
    ?.addEventListener('submit', handleReplySubmit);

  renderMessages();
}
