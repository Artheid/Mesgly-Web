import {
  appState,
  BOT_COMMANDS,
  CONFESSION_STARTER_PROMPTS,
  getEffectiveUid,
  getSecretLink,
  formatChatTimestamp,
  copyText,
  showToast,
  navigateTo,
} from './config.js';
import { sendChatCommand, sendWebhookEvent, updateWebProfile } from './api.js';
import { saveSession, syncLiveProfileFromBrain } from './state.js';
import { syncMessagesFromBrain } from './messages.js';

let profileEditStep = null; // null | 'name' | 'age'
let pendingProfileName = '';
let isSheetOpen = false;

function scrollChatToBottom() {
  const feed = document.getElementById('chat-feed');
  if (!feed) return;
  feed.scrollTop = feed.scrollHeight;
}

function appendBubble(role, text, buttons = [], timestamp = Date.now()) {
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
      const rowEl = document.createElement('div');
      rowEl.className = 'chat-inline-row';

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

function handleInlineAction(btnCfg) {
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
    const replyText = res?.reply || res?.text || res?.message || 'Done.';
    appendBubble('bot', replyText, res?.buttons || res?.reply_markup?.inline_keyboard || []);
  } catch (err) {
    typing?.remove();
    appendBubble('bot', err?.message || 'Could not process action.');
  }
}

async function handleProfileCommandFlow(text) {
  const uid = getEffectiveUid();
  if (!uid) {
    appendBubble('bot', 'Create your web profile from Home first before editing.');
    return true;
  }

  const trimmed = text.trim();

  if (trimmed === '/profile') {
    profileEditStep = 'name';
    pendingProfileName = '';
    appendBubble(
      'bot',
      `Current profile:\n• Name: ${appState.session?.name || 'Not set'}\n• Age: ${appState.session?.age || 'Not set'}\n\nSend your new display name now (or tap Skip Name to keep current).`,
      [
        [
          { text: 'Skip Name', fill: appState.session?.name || 'Guest' },
          { text: 'Cancel', command: '/cancel' },
        ],
      ]
    );
    return true;
  }

  if (trimmed === '/cancel' && profileEditStep) {
    profileEditStep = null;
    pendingProfileName = '';
    appendBubble('bot', 'Profile update cancelled.');
    return true;
  }

  if (profileEditStep === 'name') {
    pendingProfileName = trimmed;
    profileEditStep = 'age';
    appendBubble(
      'bot',
      `Got it! New name: "${pendingProfileName}".\nNow enter your age (e.g. 20), or tap Save Without Age:`,
      [
        [
          { text: '18', fill: '18' },
          { text: '21', fill: '21' },
          { text: 'Save Without Age', command: '/skip-age' },
        ],
      ]
    );
    return true;
  }

  if (profileEditStep === 'age') {
    const skipAge = trimmed === '/skip-age' || trimmed.toLowerCase() === 'skip';
    const ageVal = skipAge ? null : Number(trimmed);
    if (!skipAge && (Number.isNaN(ageVal) || ageVal < 13 || ageVal > 99)) {
      appendBubble('bot', 'Please enter a valid age between 13 and 99, or tap /skip-age.');
      return true;
    }

    const typing = appendTypingIndicator();
    try {
      const res = await updateWebProfile(uid, {
        name: pendingProfileName,
        age: ageVal,
      });
      typing?.remove();
      const updatedUser = res?.user || {};
      saveSession({
        name: updatedUser.name || pendingProfileName,
        age: updatedUser.age ?? ageVal,
      });
      profileEditStep = null;
      pendingProfileName = '';
      appendBubble(
        'bot',
        `✅ Profile updated!\n• Name: ${appState.session.name}\n• Age: ${appState.session.age || 'Hidden'}`
      );
    } catch (err) {
      typing?.remove();
      profileEditStep = null;
      appendBubble('bot', err?.message || 'Failed to update profile.');
    }
    return true;
  }

  return false;
}

export async function dispatchChatInput(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return;

  appendBubble('user', text);

  if (await handleProfileCommandFlow(text)) {
    return;
  }

  const uid = getEffectiveUid();
  if (text === '/link') {
    const link = getSecretLink();
    if (!link) {
      appendBubble('bot', 'Activate your profile from Home to generate your secret link.');
      return;
    }
    appendBubble('bot', `Your anonymous confession link:\n${link}`, [
      [{ text: '📋 Copy Secret Link', copy: link }],
    ]);
    return;
  }

  if (text === '/help') {
    appendBubble(
      'bot',
      'Available MesglyBot commands:\n• /link — Get your confession link\n• /messages — View anonymous messages\n• /profile — Edit display name & age\n• /spin — Daily lucky coin spin\n• /coins — Check wallet & VIP status',
      [
        [
          { text: '🔗 My Link', command: '/link' },
          { text: '✏️ Edit Profile', command: '/profile' },
        ],
        CONFESSION_STARTER_PROMPTS.slice(0, 2).map((p) => ({
          text: `Fill: ${p.slice(0, 22)}...`,
          fill: p,
        })),
      ]
    );
    return;
  }

  const typing = appendTypingIndicator();
  try {
    const res = await sendChatCommand(uid, text);
    typing?.remove();
    const reply = res?.reply || res?.text || res?.message || 'Command processed.';
    const buttons = res?.buttons || res?.reply_markup?.inline_keyboard || [];
    if (res?.coins !== undefined) {
      saveSession({ coins: Number(res.coins) });
    }
    appendBubble('bot', reply, buttons);
  } catch (err) {
    typing?.remove();
    if (err?.status === 404) {
      await handleFallbackBotCommand(text);
      return;
    }
    appendBubble('bot', err?.message || 'MesglyBot could not reach the server right now.');
  }
}

async function handleFallbackBotCommand(text) {
  const cmd = text.trim().toLowerCase();
  const uid = getEffectiveUid();

  if (cmd === '/start') {
    const link = getSecretLink();
    appendBubble(
      'bot',
      uid
        ? `Welcome back${appState.session?.name ? `, ${appState.session.name}` : ''}! Your wallet has ${Number(appState.session?.coins ?? 0)} coins.`
        : 'Welcome to MesglyBot! Connect your Telegram account in Settings or create a profile on Home.',
      [
        link
          ? [{ text: '📋 Copy Secret Link', copy: link }]
          : [{ text: '🔗 Connect Telegram OTP', command: '/connect' }],
        [
          { text: '📥 Secret Inbox', command: '/messages' },
          { text: '🎡 Lucky Spin', command: '/spin' },
        ],
      ]
    );
    return;
  }

  if (cmd === '/connect') {
    navigateTo('auth');
    appendBubble('bot', 'Opened Settings & Telegram Link for 6-digit OTP verification.');
    return;
  }

  if (cmd === '/coins') {
    if (!uid) {
      appendBubble('bot', 'Connect your account in Settings to check your coin wallet.');
      return;
    }
    const fresh = await syncLiveProfileFromBrain();
    const session = fresh || appState.session;
    const vipText = session?.is_vip ? `VIP (${session.vip_tier || 'Active'})` : 'Standard';
    appendBubble(
      'bot',
      `Wallet Balance: ${Number(session?.coins ?? 0)} Coins\nMembership: ${vipText}`
    );
    return;
  }

  if (cmd === '/messages') {
    if (!uid) {
      appendBubble('bot', 'Connect your account in Settings to view your Secret Inbox.');
      return;
    }
    const msgs = await syncMessagesFromBrain();
    appendBubble(
      'bot',
      `You have ${Array.isArray(msgs) ? msgs.length : 0} anonymous message(s) in your Secret Inbox.`
    );
    navigateTo('messages');
    return;
  }

  if (cmd === '/spin') {
    navigateTo('spin');
    appendBubble('bot', 'Opened your Daily Lucky Spin reel!');
    return;
  }

  appendBubble(
    'bot',
    'Try one of these commands: /link, /messages, /profile, /spin, /coins, or /help.',
    [
      [
        { text: '📥 Messages', command: '/messages' },
        { text: '🪙 Coins', command: '/coins' },
      ],
    ]
  );
}

export function openCommandSheet() {
  const sheet = document.getElementById('chat-command-sheet');
  const backdrop = document.getElementById('chat-sheet-backdrop');
  if (!sheet || !backdrop) return;
  isSheetOpen = true;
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
  if (!sheet || !backdrop) return;
  isSheetOpen = false;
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
  document.getElementById('chat-input')?.focus();
}

function renderCommandSheetList() {
  const list = document.getElementById('chat-command-list');
  if (!list) return;
  list.innerHTML = '';
  BOT_COMMANDS.forEach((item) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cmd-sheet-item';
    btn.innerHTML = `
      <span class="cmd-sheet-name">${item.command}</span>
      <span class="cmd-sheet-desc">${item.description}</span>
    `;
    btn.addEventListener('click', () => {
      closeCommandSheet();
      void dispatchChatInput(item.command);
    });
    list.appendChild(btn);
  });
}

export function initChat() {
  renderCommandSheetList();

  appendBubble(
    'bot',
    'Welcome to MesglyBot! Tap the / button for quick commands, or type /profile anytime to update your display name & age.',
    [
      [
        { text: '🔗 My Secret Link', command: '/link' },
        { text: '✏️ Edit Profile', command: '/profile' },
      ],
    ]
  );

  document.getElementById('chat-cmd-btn')?.addEventListener('click', () => {
    if (isSheetOpen) closeCommandSheet();
    else openCommandSheet();
  });

  document.getElementById('chat-sheet-close')?.addEventListener('click', closeCommandSheet);
  document.getElementById('chat-sheet-backdrop')?.addEventListener('click', closeCommandSheet);

  document.getElementById('chat-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const input = document.getElementById('chat-input');
    const value = input?.value.trim() || '';
    if (!value) return;
    input.value = '';
    closeCommandSheet();
    await dispatchChatInput(value);
  });
}
