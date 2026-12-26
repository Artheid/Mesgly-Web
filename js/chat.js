import {
  appState,
  BOT_COMMANDS,
  DAILY_SPIN_COOLDOWN_MS,
  getEffectiveUid,
  formatChatTimestamp,
  formatDateTime,
  toMillis,
  copyText,
  showToast,
  navigateTo,
} from './config.js';
import {
  sendChatCommand,
  sendWebhookEvent,
  updateWebProfile,
} from './api.js';
import { saveSession } from './state.js';
import { syncMessagesFromBrain } from './messages.js';
import { openQuickProfileModal } from './home.js';
import { generateQrSvg } from './qr.js';

let profileEditStep = null; // null | 'name' | 'age'
let isSheetOpen = false;
let hasLoadedServerWelcome = false;
let isLoadingServerWelcome = false;

function scrollChatToBottom() {
  const feed = document.getElementById('chat-feed');
  if (!feed) return;
  feed.scrollTop = feed.scrollHeight;
}

function appendBubble(
  role,
  text,
  buttons = [],
  timestamp = Date.now(),
  extraNode = null
) {
  const feed = document.getElementById('chat-feed');
  if (!feed) return null;

  const group = document.createElement('div');
  group.className = `chat-msg-group ${role}`;

  const bubble = document.createElement('div');
  bubble.className = 'chat-bubble';

  const textSpan = document.createElement('span');
  textSpan.className = 'chat-text allow-copy';
  textSpan.textContent = String(text || '');
  bubble.appendChild(textSpan);

  if (extraNode) {
    bubble.appendChild(extraNode);
  }

  const timeSpan = document.createElement('span');
  timeSpan.className = 'chat-time';
  timeSpan.textContent = formatChatTimestamp(timestamp);
  bubble.appendChild(timeSpan);

  group.appendChild(bubble);

  if (Array.isArray(buttons) && buttons.length > 0) {
    const kb = document.createElement('div');
    kb.className = 'chat-inline-keyboard';

    const rows = Array.isArray(buttons[0]) ? buttons : [buttons];
    rows.forEach((row) => {
      if (!Array.isArray(row) || row.length === 0) return;
      const rowEl = document.createElement('div');
      rowEl.className = 'chat-inline-row';
      rowEl.style.setProperty('--btn-cols', String(Math.min(3, row.length)));

      row.forEach((btnCfg) => {
        if (btnCfg.url) {
          const link = document.createElement('a');
          link.className = 'chat-inline-btn';
          link.href = btnCfg.url;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.textContent = btnCfg.text || 'Open';
          rowEl.appendChild(link);
        } else {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'chat-inline-btn';
          btn.textContent = btnCfg.text || 'Action';
          btn.addEventListener('click', () => handleInlineAction(btnCfg));
          rowEl.appendChild(btn);
        }
      });

      kb.appendChild(rowEl);
    });

    group.appendChild(kb);
  }

  feed.appendChild(group);
  scrollChatToBottom();
  return group;
}

function appendTypingIndicator() {
  const feed = document.getElementById('chat-feed');
  if (!feed) return null;
  const group = document.createElement('div');
  group.className = 'chat-msg-group bot';
  group.innerHTML = `
    <div class="chat-bubble chat-typing-bubble">
      <span class="typing-dot"></span>
      <span class="typing-dot"></span>
      <span class="typing-dot"></span>
    </div>
  `;
  feed.appendChild(group);
  scrollChatToBottom();
  return group;
}

function syncSessionFromServerResponse(res) {
  if (!res || typeof res !== 'object') return;
  const patch = {};
  if (res.coins !== undefined && !Number.isNaN(Number(res.coins))) {
    patch.coins = Number(res.coins);
  }
  if (res.new_balance !== undefined && !Number.isNaN(Number(res.new_balance))) {
    patch.coins = Number(res.new_balance);
  }
  if (typeof res.name === 'string' && res.name.trim()) {
    patch.name = res.name.trim();
  }
  if (res.age !== undefined) {
    patch.age = res.age;
  }
  if (res.is_vip !== undefined) {
    patch.is_vip = Boolean(res.is_vip);
  }
  if (typeof res.vip_tier === 'string') {
    patch.vip_tier = res.vip_tier;
    if (res.vip_tier) patch.is_vip = true;
  }
  if (res.total_received !== undefined && !Number.isNaN(Number(res.total_received))) {
    patch.total_received = Number(res.total_received);
  }
  if (res.last_spin) {
    patch.last_spin = toMillis(res.last_spin);
  }
  if (res.next_spin_at) {
    patch.next_spin_at = toMillis(res.next_spin_at);
  } else if (res.command === '/spin' && res.success) {
    const now = Date.now();
    patch.last_spin = patch.last_spin || now;
    patch.next_spin_at = now + DAILY_SPIN_COOLDOWN_MS;
  }

  if (Object.keys(patch).length > 0) {
    saveSession(patch);
  }
}

function handleInlineAction(btnCfg) {
  if (btnCfg.action) {
    const act = String(btnCfg.action);
    if (act === 'profile:edit-name') {
      const uid = getEffectiveUid();
      if (!uid) {
        openQuickProfileModal();
        return;
      }
      profileEditStep = 'name';
      appendBubble(
        'bot',
        `Current Name: ${appState.session?.name || 'Not set'}\nSend your new display name below:`,
        [[{ text: 'Cancel', action: 'profile:cancel' }]]
      );
      return;
    }
    if (act === 'profile:edit-age') {
      const uid = getEffectiveUid();
      if (!uid) {
        openQuickProfileModal();
        return;
      }
      profileEditStep = 'age';
      appendBubble(
        'bot',
        `Current Age: ${appState.session?.age || 'Hidden'}\nSend a number (13–99) or tap a choice:`,
        [
          [
            { text: '18', action: 'profile:set-age:18' },
            { text: '21', action: 'profile:set-age:21' },
            { text: 'Hide Age', action: 'profile:set-age:null' },
          ],
          [{ text: 'Cancel', action: 'profile:cancel' }],
        ]
      );
      return;
    }
    if (act.startsWith('profile:set-age:')) {
      const rawAge = act.replace('profile:set-age:', '');
      void saveUpdatedAge(rawAge === 'null' ? null : Number(rawAge));
      return;
    }
    if (act === 'profile:cancel') {
      profileEditStep = null;
      appendBubble('bot', 'Profile update cancelled.');
      return;
    }
    if (act === 'nav:messages') {
      navigateTo('messages');
      return;
    }
    if (act === 'nav:onboarding') {
      openQuickProfileModal();
      return;
    }
  }

  if (btnCfg.fill) {
    const input = document.getElementById('chat-input');
    if (input) {
      input.value = String(btnCfg.fill);
      input.focus();
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return;
  }

  if (btnCfg.copy) {
    copyText(btnCfg.copy).then((ok) => {
      showToast(ok ? 'Copied to clipboard!' : 'Copy failed.', !ok);
    });
    return;
  }

  if (btnCfg.command) {
    void dispatchChatInput(btnCfg.command);
    return;
  }

  if (btnCfg.callback_data) {
    void sendCallbackAction(btnCfg.callback_data, btnCfg.text);
  }
}

async function sendCallbackAction(callbackData, label) {
  const uid = getEffectiveUid();
  if (label) appendBubble('user', label);
  const typing = appendTypingIndicator();
  try {
    const res = await sendWebhookEvent({
      user_id: uid,
      callback_data: callbackData,
    });
    typing?.remove();
    syncSessionFromServerResponse(res);
    const replyText = res?.reply || res?.text || res?.message || 'Done.';
    appendBubble('bot', replyText, res?.buttons || res?.reply_markup?.inline_keyboard || []);
  } catch (err) {
    typing?.remove();
    appendBubble('bot', err?.message || 'Could not process action.');
  }
}

async function saveUpdatedName(newName) {
  const uid = getEffectiveUid();
  const cleanName = String(newName || '').trim();
  if (!uid || !cleanName) return;

  const typing = appendTypingIndicator();
  try {
    const res = await updateWebProfile(uid, { name: cleanName });
    typing?.remove();
    const updatedUser = res?.user || {};
    saveSession({ name: updatedUser.name || cleanName });
    profileEditStep = null;
    appendBubble(
      'bot',
      res?.message || `Name updated to "${appState.session.name}".`,
      [[{ text: '🎂 Update Age', action: 'profile:edit-age' }]]
    );
  } catch (err) {
    typing?.remove();
    profileEditStep = null;
    appendBubble('bot', err?.message || 'Could not update display name.');
  }
}

async function saveUpdatedAge(ageVal) {
  const uid = getEffectiveUid();
  if (!uid) return;

  if (ageVal !== null && (Number.isNaN(ageVal) || ageVal < 13 || ageVal > 99)) {
    appendBubble('bot', 'Please enter a valid age between 13 and 99.');
    return;
  }

  const typing = appendTypingIndicator();
  try {
    const res = await updateWebProfile(uid, { age: ageVal });
    typing?.remove();
    const updatedUser = res?.user || {};
    saveSession({
      age: updatedUser.age !== undefined ? updatedUser.age : ageVal,
    });
    profileEditStep = null;
    appendBubble(
      'bot',
      res?.message || `Age updated (${appState.session.age || 'Hidden'}).`,
      [[{ text: '✏️ Change Name', action: 'profile:edit-name' }]]
    );
  } catch (err) {
    typing?.remove();
    profileEditStep = null;
    appendBubble('bot', err?.message || 'Could not update age.');
  }
}

async function handlePendingProfileStep(trimmed) {
  if (!profileEditStep) return false;

  if (trimmed === '/cancel') {
    profileEditStep = null;
    appendBubble('bot', 'Profile update cancelled.');
    return true;
  }

  if (trimmed.startsWith('/')) {
    profileEditStep = null;
    return false;
  }

  if (profileEditStep === 'name') {
    await saveUpdatedName(trimmed);
    return true;
  }

  if (profileEditStep === 'age') {
    const skipAge = trimmed.toLowerCase() === 'skip';
    await saveUpdatedAge(skipAge ? null : Number(trimmed));
    return true;
  }

  return false;
}

function buildServerExtras(res, lowerCmd) {
  let buttons = res?.buttons || res?.reply_markup?.inline_keyboard || [];
  if (!Array.isArray(buttons)) buttons = [];
  let extraNode = null;
  let replyText = res?.reply || res?.text || res?.message || 'Command processed.';

  if (res?.web_link) {
    const qrBox = document.createElement('div');
    qrBox.className = 'chat-qr-wrap';
    qrBox.setAttribute('aria-label', 'Secret confession link QR code');
    qrBox.innerHTML = generateQrSvg(res.web_link);
    extraNode = qrBox;

    const linkRow = [{ text: '📋 Copy Web Link', copy: res.web_link }];
    if (res.bot_link) {
      linkRow.push({ text: '🤖 Bot Link', url: res.bot_link });
    }
    if (buttons.length === 0) {
      buttons = [linkRow];
    }
  }

  if (res?.command === '/profile') {
    buttons = [
      [
        { text: '✏️ Change Name', action: 'profile:edit-name' },
        { text: '🎂 Update Age', action: 'profile:edit-age' },
      ],
    ];
  }

  if (
    res?.command === '/messages' ||
    res?.command === '/inbox' ||
    lowerCmd === '/messages' ||
    lowerCmd === '/inbox'
  ) {
    const serverMsgs = Array.isArray(res?.messages) ? res.messages.slice(0, 3) : null;
    if (serverMsgs && serverMsgs.length > 0) {
      const lines = serverMsgs.map((m, idx) => {
        const msgText = String(m.text || m.message_text || m.message || '').trim();
        const timeStr = formatDateTime(m.created_at || m.timestamp);
        const replyTxt = String(m.reply_text || m.reply || '').trim();
        return `${idx + 1}. "${msgText}"\n   ${timeStr}${
          replyTxt ? `\n   Replied: "${replyTxt}"` : ''
        }`;
      });
      replyText = `${replyText}\n\n${lines.join('\n\n')}`;
    }
    void syncMessagesFromBrain();
    if (buttons.length === 0) {
      buttons = [[{ text: '📥 Open Full Inbox', action: 'nav:messages' }]];
    }
  }

  return { replyText, buttons, extraNode };
}

export async function dispatchChatInput(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return;

  appendBubble('user', text);

  if (await handlePendingProfileStep(text)) {
    return;
  }

  const uid = getEffectiveUid();
  if (!uid || appState.needsOnboarding) {
    appendBubble(
      'bot',
      'Activate your Mesgly profile first to connect live with MesglyBot.',
      [[{ text: 'Activate Profile', action: 'nav:onboarding' }]]
    );
    return;
  }

  const typing = appendTypingIndicator();
  try {
    const res = await sendChatCommand(uid, text);
    typing?.remove();
    syncSessionFromServerResponse(res);
    const { replyText, buttons, extraNode } = buildServerExtras(res, text.toLowerCase());
    appendBubble('bot', replyText, buttons, Date.now(), extraNode);
  } catch (err) {
    typing?.remove();
    appendBubble('bot', err?.message || 'MesglyBot server error. Please try again.');
  }
}

export async function onChatModuleOpened() {
  if (hasLoadedServerWelcome || isLoadingServerWelcome) return;
  const uid = getEffectiveUid();
  const feed = document.getElementById('chat-feed');
  if (!uid || appState.needsOnboarding) {
    if (feed && feed.children.length === 0) {
      appendBubble(
        'bot',
        'Activate your Mesgly profile first to use live server commands.',
        [[{ text: 'Activate Profile', action: 'nav:onboarding' }]]
      );
    }
    return;
  }

  isLoadingServerWelcome = true;
  if (feed) feed.innerHTML = '';
  const typing = appendTypingIndicator();
  try {
    const res = await sendChatCommand(uid, '/start');
    typing?.remove();
    hasLoadedServerWelcome = true;
    syncSessionFromServerResponse(res);
    const { replyText, buttons, extraNode } = buildServerExtras(res, '/start');
    appendBubble('bot', replyText, buttons, Date.now(), extraNode);
  } catch (err) {
    typing?.remove();
    appendBubble('bot', err?.message || 'Could not connect to MesglyBot server.');
  } finally {
    isLoadingServerWelcome = false;
  }
}

function renderCommandSheetList(filterQuery = '') {
  const list = document.getElementById('chat-command-list');
  const inputEl = document.getElementById('chat-input');
  if (!list) return 0;

  const q = String(filterQuery || '').trim().toLowerCase();
  const filtered = q
    ? BOT_COMMANDS.filter(
        (item) =>
          item.command.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q)
      )
    : BOT_COMMANDS;

  list.innerHTML = '';
  filtered.forEach((item) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cmd-sheet-item';
    btn.innerHTML = `
      <span class="cmd-sheet-name">${item.command}</span>
      <span class="cmd-sheet-desc">${item.description}</span>
    `;
    btn.addEventListener('click', () => {
      if (inputEl && inputEl.value.trim().startsWith('/')) {
        inputEl.value = '';
      }
      closeCommandSheet();
      void dispatchChatInput(item.command);
    });
    list.appendChild(btn);
  });

  return filtered.length;
}

export function openCommandSheet(filterQuery = '') {
  const sheet = document.getElementById('chat-command-sheet');
  const backdrop = document.getElementById('chat-sheet-backdrop');
  const cmdBtn = document.getElementById('chat-cmd-btn');
  if (!sheet || !backdrop) return;

  const matchCount = renderCommandSheetList(filterQuery);
  if (matchCount === 0) {
    closeCommandSheet();
    return;
  }

  isSheetOpen = true;
  cmdBtn?.classList.add('is-active');
  backdrop.hidden = false;
  sheet.hidden = false;
  requestAnimationFrame(() => {
    backdrop.classList.add('is-open');
    sheet.classList.add('is-open');
  });
}

export function closeCommandSheet() {
  const sheet = document.getElementById('chat-command-sheet');
  const backdrop = document.getElementById('chat-sheet-backdrop');
  const cmdBtn = document.getElementById('chat-cmd-btn');
  if (!sheet || !backdrop) return;

  isSheetOpen = false;
  cmdBtn?.classList.remove('is-active');
  backdrop.classList.remove('is-open');
  sheet.classList.remove('is-open');
  setTimeout(() => {
    if (!isSheetOpen) {
      backdrop.hidden = true;
      sheet.hidden = true;
    }
  }, 190);
}

export function focusChatInput() {
  // Intentionally do NOT auto-focus on view switch to prevent auto-opening mobile keyboard.
}

export function initChat() {
  renderCommandSheetList();

  document.getElementById('chat-cmd-btn')?.addEventListener('click', () => {
    if (isSheetOpen) closeCommandSheet();
    else openCommandSheet('');
  });

  document.getElementById('chat-sheet-close')?.addEventListener('click', closeCommandSheet);
  document.getElementById('chat-sheet-backdrop')?.addEventListener('click', closeCommandSheet);

  const chatInput = document.getElementById('chat-input');
  chatInput?.addEventListener('input', () => {
    const val = chatInput.value;
    if (val.startsWith('/') && !val.includes(' ')) {
      openCommandSheet(val);
    } else if (isSheetOpen) {
      closeCommandSheet();
    }
  });

  document.querySelectorAll('#chat-quick-chips [data-chat-cmd]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const cmd = chip.getAttribute('data-chat-cmd');
      if (!cmd) return;
      closeCommandSheet();
      void dispatchChatInput(cmd);
    });
  });

  document.getElementById('chat-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const value = chatInput?.value.trim() || '';
    if (!value) return;
    if (chatInput) chatInput.value = '';
    closeCommandSheet();
    await dispatchChatInput(value);
  });
}
