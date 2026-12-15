import {
  appState,
  apiRequest,
  sendWebhookEvent,
  saveSession,
  notifyStateChange,
  navigateTo,
  getEffectiveUid,
  formatDateTime,
  openModal,
  closeModal,
  showToast,
  CLUE_UNLOCK_COST,
  REPLY_COST,
} from './config.js';

export async function syncInboxFromBrain() {
  const s = appState.session;
  if (!s) return;

  try {
    const res = await apiRequest(`/api/messages?u=${encodeURIComponent(getEffectiveUid())}`, {
      method: 'GET',
    });
    if (Array.isArray(res.messages)) {
      s.messages = res.messages.map((m, i) => ({
        id: m.id || `msg_${i}_${Date.now()}`,
        prompt: m.prompt || 'Secret Confession',
        message: m.message || m.text || '',
        nickname: m.nickname || '',
        connection: m.connection || '',
        gender: m.gender || '',
        device: m.device || 'Mobile Web',
        city: m.city || 'Dhaka',
        createdAt: m.createdAt || m.timestamp || Date.now(),
        clueUnlocked: Boolean(m.clueUnlocked || s.is_vip),
        replyText: m.replyText || '',
      }));
      saveSession();
      notifyStateChange();
    }
  } catch {
    // Retain cached messages when API has no messages or offline
  }

  renderMessages();
}

export function renderMessages() {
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
    empty.className = 'console-card empty-state';
    const title = document.createElement('h3');
    title.className = 'state-title';
    title.textContent = 'No confessions in this view yet';
    const desc = document.createElement('p');
    desc.className = 'state-desc';
    desc.textContent =
      'Share your secret link from Home Dashboard or click "Test Confession" to preview incoming clues and replies.';
    empty.append(title, desc);
    container.appendChild(empty);
    return;
  }

  filtered.forEach((msg) => {
    const card = document.createElement('article');
    card.className = 'console-card message-card';

    const top = document.createElement('div');
    top.className = 'message-top';
    const status = document.createElement('span');
    status.textContent = msg.clueUnlocked || s.is_vip ? 'Clue Unlocked' : 'Clue Locked';
    const time = document.createElement('span');
    time.textContent = formatDateTime(msg.createdAt);
    top.append(status, time);

    const promptEl = document.createElement('p');
    promptEl.className = 'message-prompt-label';
    promptEl.textContent = msg.prompt || 'Secret Confession';

    const bodyEl = document.createElement('p');
    bodyEl.className = 'message-body-text';
    bodyEl.textContent = msg.message;

    const clueBox = document.createElement('div');
    clueBox.className = 'clue-box';

    if (msg.clueUnlocked || s.is_vip) {
      const line1 = document.createElement('span');
      line1.textContent = `Gender: ${msg.gender || 'Unspecified'} · Device: ${
        msg.device || 'Mobile Browser'
      }`;
      const line2 = document.createElement('span');
      line2.textContent = `City: ${msg.city || 'Unknown'} · Connection: ${
        msg.connection || 'Anonymous'
      }${msg.nickname ? ' · Nickname: ' + msg.nickname : ''}`;
      clueBox.append(line1, line2);
    } else {
      const lockedText = document.createElement('span');
      lockedText.textContent = `Gender, Device & City clues are hidden. Unlock for ${CLUE_UNLOCK_COST} Coins (Free with VIP).`;
      clueBox.appendChild(lockedText);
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
      unlockBtn.textContent = `Unlock Clue (${CLUE_UNLOCK_COST} Coins)`;
      unlockBtn.addEventListener('click', () => unlockClue(msg.id));
      actions.appendChild(unlockBtn);
    }

    const replyBtn = document.createElement('button');
    replyBtn.type = 'button';
    replyBtn.className = 'btn-tonal btn-sm';
    replyBtn.textContent = `Reply (${REPLY_COST} Coins)`;
    replyBtn.addEventListener('click', () => openReplyModal(msg));
    actions.appendChild(replyBtn);

    card.appendChild(actions);
    container.appendChild(card);
  });
}

function unlockClue(msgId) {
  const s = appState.session;
  const msg = s.messages.find((m) => m.id === msgId);
  if (!msg) return;

  if (s.coins < CLUE_UNLOCK_COST) {
    showToast(`Need ${CLUE_UNLOCK_COST} Coins to unlock sender clues.`);
    navigateTo('shop');
    return;
  }

  s.coins -= CLUE_UNLOCK_COST;
  msg.clueUnlocked = true;
  saveSession();
  notifyStateChange();
  renderMessages();
  showToast('Sender clues (Gender, Device, City) unlocked!');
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
    errEl.textContent = 'Write a reply message before sending.';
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
    await sendWebhookEvent(`/reply ${replyText}`, {
      event: 'web_reply',
      uid: getEffectiveUid(),
      messageId: appState.replyMessageId,
    }).catch(() => {});
  }

  s.coins -= REPLY_COST;
  const target = s.messages.find((m) => m.id === appState.replyMessageId);
  if (target) target.replyText = replyText;
  saveSession();
  notifyStateChange();
  renderMessages();
  closeModal('modal-reply');
  showToast(`Reply delivered (${REPLY_COST} Coins deducted).`);
}

function addTestConfession() {
  const s = appState.session;
  const samples = [
    {
      prompt: 'তোর ক্রাশ কে রে? 🤫',
      message: 'তোমাকে ক্লাসে প্রথম দেখার পর থেকেই অনেক ভালো লাগে, কখনো বলতে পারিনি!',
      connection: 'Crush',
      gender: 'Girl',
      device: 'iPhone Safari',
      city: 'Dhaka',
      nickname: 'Blue Sky',
    },
    {
      prompt: 'একটা সত্যি কথা বল যা কাউকে বলিসনি 🤐',
      message: 'তুই যখন হাসিস, তখন পুরো আড্ডাটা জমে যায়। সবসময় ভালো থাকিস।',
      connection: 'Close Friend',
      gender: 'Boy',
      device: 'Android Chrome',
      city: 'Chattogram',
      nickname: '',
    },
  ];
  const pick = samples[Math.floor(Math.random() * samples.length)];
  s.messages.unshift({
    id: `msg_${Date.now()}`,
    ...pick,
    createdAt: Date.now(),
    clueUnlocked: false,
    replyText: '',
  });
  saveSession();
  notifyStateChange();
  renderMessages();
  showToast('Sample confession added to inbox.');
}

export function initMessages() {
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
  document.getElementById('simulate-msg-btn')?.addEventListener('click', addTestConfession);
  document.getElementById('reply-modal-form')?.addEventListener('submit', handleReplySubmit);
}
