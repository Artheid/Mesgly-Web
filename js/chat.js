import {
  appState,
  BOT_COMMANDS,
  BOT_URL,
  SUPPORT_URL,
  getEffectiveUid,
  getSecretLink,
  formatChatTimestamp,
  navigateTo,
  copyText,
  showToast,
} from './config.js';
import {
  sendChatCommand,
  sendWebhookEvent,
  fetchLiveProfile,
  executeDailySpin,
} from './api.js';
import { saveSession, syncLiveProfileFromBrain } from './state.js';

let initialized = false;
let isSending = false;

function scrollChatToBottom() {
  const feed = document.getElementById('chat-feed');
  if (!feed) return;
  feed.scrollTop = feed.scrollHeight;
}

function appendChatMessage(sender, text, inlineRows = []) {
  const feed = document.getElementById('chat-feed');
  if (!feed) return;

  const group = document.createElement('div');
  group.className = `chat-msg-group ${sender}`;

  const bubble = document.createElement('div');
  bubble.className = 'chat-bubble';

  const bodySpan = document.createElement('span');
  bodySpan.className = 'chat-text allow-copy';
  bodySpan.textContent = text;

  const timeSpan = document.createElement('span');
  timeSpan.className = 'chat-time';
  timeSpan.textContent = formatChatTimestamp();

  bubble.append(bodySpan, timeSpan);
  group.appendChild(bubble);

  if (sender === 'bot' && Array.isArray(inlineRows) && inlineRows.length > 0) {
    const kb = document.createElement('div');
    kb.className = 'chat-inline-keyboard';

    inlineRows.forEach((row) => {
      const buttons = Array.isArray(row) ? row : [row];
      const rowEl = document.createElement('div');
      rowEl.className = 'chat-inline-row';

      buttons.forEach((btnSpec) => {
        if (btnSpec.href || btnSpec.url) {
          const a = document.createElement('a');
          a.className = 'chat-inline-btn';
          a.href = btnSpec.href || btnSpec.url;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.textContent = btnSpec.label || btnSpec.text || 'Open';
          rowEl.appendChild(a);
        } else {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'chat-inline-btn';
          b.textContent = btnSpec.label || btnSpec.text || 'Action';
          b.addEventListener('click', () => {
            if (typeof btnSpec.onClick === 'function') {
              btnSpec.onClick();
            } else if (btnSpec.command) {
              dispatchChatInput(btnSpec.command);
            }
          });
          rowEl.appendChild(b);
        }
      });

      kb.appendChild(rowEl);
    });

    group.appendChild(kb);
  }

  feed.appendChild(group);
  scrollChatToBottom();
}

function appendTypingIndicator() {
  const feed = document.getElementById('chat-feed');
  if (!feed) return null;
  const row = document.createElement('div');
  row.className = 'chat-msg-group bot';
  const bubble = document.createElement('div');
  bubble.className = 'chat-bubble chat-typing-bubble';
  bubble.innerHTML =
    '<span class="typing-dot"></span><span class="typing-dot"></span><span class="typing-dot"></span>';
  row.appendChild(bubble);
  feed.appendChild(row);
  scrollChatToBottom();
  return row;
}

function mapSingleButton(btn) {
  if (btn.url || btn.href) {
    return { label: btn.text || btn.label, href: btn.url || btn.href };
  }
  if (btn.navigate || btn.module) {
    return {
      label: btn.text || btn.label,
      onClick: () => navigateTo(btn.navigate || btn.module),
    };
  }
  if (btn.copy) {
    return {
      label: btn.text || btn.label || 'Copy',
      onClick: () => copyText(btn.copy, 'Copied!'),
    };
  }
  return {
    label: btn.text || btn.label || 'Run',
    command: btn.callback_data || btn.command || '',
  };
}

function mapBrainInlineButtons(rawButtons) {
  if (!Array.isArray(rawButtons) || rawButtons.length === 0) return [];
  return rawButtons.map((item) => {
    if (Array.isArray(item)) {
      return item.map((btn) => mapSingleButton(btn));
    }
    return [mapSingleButton(item)];
  });
}

async function resolveCommandLive(rawText) {
  const cmd = rawText.trim().toLowerCase();
  const uid = getEffectiveUid();

  sendWebhookEvent(rawText, { command: cmd }).catch(() => {});

  try {
    const res = await sendChatCommand(uid, rawText);
    const reply = res.reply || res.message || res.text;
    if (reply) {
      const buttons = mapBrainInlineButtons(res.inline_keyboard || res.buttons);
      appendChatMessage('bot', reply, buttons);
      if (cmd === '/spin' || cmd === '/wallet' || cmd === '/start') {
        syncLiveProfileFromBrain();
      }
      return;
    }
  } catch (err) {
    if (cmd === '/link') {
      const link = getSecretLink();
      appendChatMessage('bot', `Your Personal Secret Link:\n${link}`, [
        [
          { label: 'Copy Link', onClick: () => copyText(link, 'Secret link copied!') },
          { label: 'Open @MesglyBot', href: BOT_URL },
        ],
      ]);
      return;
    }

    if (cmd === '/start') {
      const link = getSecretLink();
      const cachedCoins = typeof appState.session?.coins === 'number' ? appState.session.coins : 0;
      try {
        const profile = await fetchLiveProfile(uid);
        const u = profile.user || profile.profile || profile;
        const coins = typeof u.coins === 'number' ? u.coins : cachedCoins;
        if (appState.session && typeof u.coins === 'number') {
          saveSession({ ...appState.session, coins });
        }
        appendChatMessage(
          'bot',
          `Web ID: ${appState.webUid}\nCoins: ${coins}\nSecret Link:\n${link}`,
          [
            [
              { label: 'Copy Link', onClick: () => copyText(link, 'Secret link copied!') },
              { label: 'Check Wallet', command: '/wallet' },
            ],
            [{ label: 'Open @MesglyBot', href: BOT_URL }],
          ]
        );
      } catch {
        appendChatMessage(
          'bot',
          `Web ID: ${appState.webUid}\nCoins: ${cachedCoins}\nSecret Link:\n${link}`,
          [
            [
              { label: 'Copy Link', onClick: () => copyText(link, 'Secret link copied!') },
              { label: 'Open @MesglyBot', href: BOT_URL },
            ],
          ]
        );
      }
      return;
    }

    if (cmd === '/wallet') {
      const cachedCoins = typeof appState.session?.coins === 'number' ? appState.session.coins : 0;
      const cachedVip = Boolean(appState.session?.is_vip);
      try {
        const profile = await fetchLiveProfile(uid);
        const u = profile.user || profile.profile || profile;
        const coins = typeof u.coins === 'number' ? u.coins : cachedCoins;
        const isVip = typeof u.is_vip === 'boolean' ? u.is_vip : cachedVip;
        if (appState.session && typeof u.coins === 'number') {
          saveSession({ ...appState.session, coins: u.coins });
        }
        appendChatMessage(
          'bot',
          `Wallet Balance: ${coins} Coins\nVIP: ${isVip ? 'Active' : 'Standard'}`,
          [
            [
              { label: 'Recharge Coins', onClick: () => navigateTo('shop') },
              { label: 'Daily Spin', command: '/spin' },
            ],
          ]
        );
      } catch {
        appendChatMessage(
          'bot',
          `Wallet Balance: ${cachedCoins} Coins\nVIP: ${cachedVip ? 'Active' : 'Standard'}`,
          [
            [
              { label: 'Recharge Coins', onClick: () => navigateTo('shop') },
              { label: 'Daily Spin', command: '/spin' },
            ],
          ]
        );
      }
      return;
    }

    if (cmd === '/spin') {
      try {
        const spinRes = await executeDailySpin(uid);
        const reward = spinRes.reward ?? spinRes.coins_won ?? 0;
        if (appState.session) {
          const nextCoins =
            typeof spinRes.coins === 'number'
              ? spinRes.coins
              : typeof spinRes.balance === 'number'
                ? spinRes.balance
                : (appState.session.coins || 0) + reward;
          saveSession({ ...appState.session, coins: nextCoins, last_spin_at: Date.now() });
        }
        appendChatMessage('bot', `Lucky Spin Result: +${reward} Coins!`, [
          [{ label: 'Check Wallet', command: '/wallet' }],
        ]);
      } catch (spinErr) {
        appendChatMessage(
          'bot',
          spinErr.isNotFound
            ? 'Daily Spin is unavailable right now. Try /spin in @MesglyBot.'
            : `Daily Spin: ${spinErr.message}`,
          [[{ label: 'Open @MesglyBot', href: BOT_URL }]]
        );
      }
      return;
    }

    if (cmd === '/help') {
      appendChatMessage(
        'bot',
        'Available Commands:\n/start — Start bot & get link\n/link — Get your secret link\n/wallet — Check coins & recharge\n/spin — Daily 0-500 Lucky Spin\n/help — Rules & Official Support',
        [
          [
            { label: 'Official Support', href: SUPPORT_URL },
            { label: 'Open @MesglyBot', href: BOT_URL },
          ],
        ]
      );
      return;
    }

    const isMissingChat = err.status === 404 || err.isNotFound;
    if (!isMissingChat) showToast(err.message || 'Chat response unavailable.', true);
    appendChatMessage(
      'bot',
      isMissingChat
        ? 'Message sent to @MesglyBot. Try /start, /link, /help or open Telegram.'
        : `Could not process message: ${err.message}`,
      [
        [
          { label: '/help', command: '/help' },
          { label: 'Open @MesglyBot', href: BOT_URL },
        ],
      ]
    );
  }
}

export async function dispatchChatInput(rawText) {
  const text = String(rawText || '').trim();
  if (!text || isSending) return;

  isSending = true;
  appendChatMessage('user', text);
  const typingNode = appendTypingIndicator();

  try {
    await resolveCommandLive(text);
  } finally {
    typingNode?.remove();
    isSending = false;
  }
}

export function openCommandSheet() {
  const sheet = document.getElementById('chat-command-sheet');
  const backdrop = document.getElementById('chat-sheet-backdrop');
  const btn = document.getElementById('chat-cmd-btn');
  if (!sheet || !backdrop) return;
  backdrop.hidden = false;
  sheet.hidden = false;
  window.requestAnimationFrame(() => {
    backdrop.classList.add('is-open');
    sheet.classList.add('is-open');
  });
  if (btn) btn.setAttribute('aria-expanded', 'true');
}

export function closeCommandSheet() {
  const sheet = document.getElementById('chat-command-sheet');
  const backdrop = document.getElementById('chat-sheet-backdrop');
  const btn = document.getElementById('chat-cmd-btn');
  if (!sheet || !backdrop) return;
  backdrop.classList.remove('is-open');
  sheet.classList.remove('is-open');
  if (btn) btn.setAttribute('aria-expanded', 'false');
  window.setTimeout(() => {
    if (!sheet.classList.contains('is-open')) {
      sheet.hidden = true;
      backdrop.hidden = true;
    }
  }, 220);
}

function renderCommandSheetList() {
  const listEl = document.getElementById('chat-command-list');
  if (!listEl) return;
  listEl.innerHTML = '';

  BOT_COMMANDS.forEach((item) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cmd-sheet-item';

    const cmdCode = document.createElement('span');
    cmdCode.className = 'cmd-sheet-name';
    cmdCode.textContent = item.command;

    const descSpan = document.createElement('span');
    descSpan.className = 'cmd-sheet-desc';
    descSpan.textContent = item.description;

    btn.append(cmdCode, descSpan);
    btn.addEventListener('click', () => {
      closeCommandSheet();
      dispatchChatInput(item.command);
    });

    listEl.appendChild(btn);
  });
}

export function focusChatInput() {
  scrollChatToBottom();
  document.getElementById('chat-input')?.focus();
}

export function initChat() {
  renderCommandSheetList();

  if (!initialized) {
    initialized = true;
    appendChatMessage(
      'bot',
      'Welcome to @MesglyBot.\nTap the [/] button below or type a command.',
      [
        [
          { label: '/start', command: '/start' },
          { label: '/link', command: '/link' },
        ],
        [
          { label: '/wallet', command: '/wallet' },
          { label: 'Open Telegram', href: BOT_URL },
        ],
      ]
    );
  }

  document.getElementById('chat-cmd-btn')?.addEventListener('click', () => {
    const sheet = document.getElementById('chat-command-sheet');
    if (sheet?.classList.contains('is-open')) {
      closeCommandSheet();
    } else {
      openCommandSheet();
    }
  });

  document.getElementById('chat-sheet-backdrop')?.addEventListener('click', closeCommandSheet);
  document.getElementById('chat-sheet-close')?.addEventListener('click', closeCommandSheet);

  document.getElementById('chat-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('chat-input');
    const text = input ? input.value.trim() : '';
    if (!text) return;
    if (input) input.value = '';
    closeCommandSheet();
    dispatchChatInput(text);
  });
}
