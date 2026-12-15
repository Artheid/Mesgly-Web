import {
  appState,
  getSecretLink,
  navigateTo,
  copyText,
} from './config.js';

let initialized = false;

function formatChatTime() {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function appendMessage(sender, text, inlineButtons = []) {
  const feed = document.getElementById('chat-feed');
  if (!feed) return;

  const group = document.createElement('div');
  group.className = `chat-msg-group ${sender}`;

  const bubble = document.createElement('div');
  bubble.className = 'chat-bubble';
  const textNode = document.createTextNode(text);
  const timeEl = document.createElement('span');
  timeEl.className = 'chat-time';
  timeEl.textContent = formatChatTime();
  bubble.append(textNode, timeEl);
  group.appendChild(bubble);

  if (sender === 'bot' && inlineButtons.length > 0) {
    const kb = document.createElement('div');
    kb.className = 'chat-inline-keyboard';

    inlineButtons.forEach((btnSpec) => {
      if (btnSpec.href) {
        const a = document.createElement('a');
        a.className = 'chat-inline-btn';
        a.href = btnSpec.href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = btnSpec.label;
        kb.appendChild(a);
      } else {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'chat-inline-btn';
        b.textContent = btnSpec.label;
        b.addEventListener('click', btnSpec.onClick);
        kb.appendChild(b);
      }
    });

    group.appendChild(kb);
  }

  feed.appendChild(group);
  feed.scrollTop = feed.scrollHeight;
}

function respondToInput(rawInput) {
  const cmd = rawInput.trim().toLowerCase();
  const s = appState.session;

  if (cmd === '/start') {
    appendMessage(
      'bot',
      `Welcome to @MesglyBot Interactive Console!\nWallet: ${s.coins} Coins · Messages: ${s.messages.length}\nTap an inline action below to manage your account.`,
      [
        { label: 'Copy Secret Link', onClick: () => copyText(getSecretLink(), 'Link copied!') },
        { label: 'Open @MesglyBot', href: 'https://t.me/MesglyBot' },
      ]
    );
    return;
  }

  if (cmd === '/link') {
    appendMessage(
      'bot',
      `Your Secret Confession Link:\n${getSecretLink()}\n\nBinding: ${
        s.is_connected ? '1-to-1 Locked' : 'Guest Session'
      }`,
      [
        { label: 'Copy Link', onClick: () => copyText(getSecretLink(), 'Secret link copied!') },
        { label: 'Connect Telegram', onClick: () => navigateTo('profile') },
      ]
    );
    return;
  }

  if (cmd === '/balance') {
    appendMessage(
      'bot',
      `Current Balance: ${s.coins} Coins\nTier: ${
        s.is_vip ? s.vip_tier || 'VIP Active' : 'Free Tier'
      }`,
      [
        { label: 'Recharge Coins', onClick: () => navigateTo('shop', 'coins') },
        { label: 'Transfer Coins', onClick: () => navigateTo('transfer') },
      ]
    );
    return;
  }

  if (cmd === '/otp') {
    appendMessage(
      'bot',
      '6-digit security OTP codes for 1-to-1 Telegram Binding, Ownership Transfer, and Coin Transfers are delivered directly inside @MesglyBot on Telegram.',
      [
        { label: 'Go to Profile Binding', onClick: () => navigateTo('profile') },
        { label: 'Launch @MesglyBot', href: 'https://t.me/MesglyBot' },
      ]
    );
    return;
  }

  if (cmd === '/help') {
    appendMessage(
      'bot',
      'Commands supported:\n/start — Account summary\n/link — View & copy confession URL\n/balance — Check coins & VIP status\n/otp — Security & 1-to-1 lock info',
      [
        { label: 'View Inbox', onClick: () => navigateTo('messages') },
        { label: 'Leaderboards', onClick: () => navigateTo('leaderboard') },
      ]
    );
    return;
  }

  appendMessage(
    'bot',
    `@MesglyBot received: "${rawInput}"\nUse /link, /balance, or /otp for instant commands, or launch the live Telegram bot.`,
    [
      { label: 'Open @MesglyBot', href: 'https://t.me/MesglyBot' },
      { label: 'Go to Shop', onClick: () => navigateTo('shop', 'coins') },
    ]
  );
}

export function initChat() {
  if (!initialized) {
    initialized = true;
    appendMessage(
      'bot',
      'Hello! I am @MesglyBot.\nUse the slash commands or inline buttons below to manage your anonymous link, coins, and Telegram verification.',
      [
        { label: 'Get Secret Link', onClick: () => respondToInput('/link') },
        { label: 'Check Balance', onClick: () => respondToInput('/balance') },
        { label: 'Open @MesglyBot', href: 'https://t.me/MesglyBot' },
        { label: 'VIP Store', onClick: () => navigateTo('shop', 'vip') },
      ]
    );
  }

  document.querySelectorAll('.quick-cmd').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cmd = btn.dataset.cmd;
      appendMessage('user', cmd);
      window.setTimeout(() => respondToInput(cmd), 200);
    });
  });

  document.getElementById('chat-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('chat-input');
    const text = input.value.trim();
    if (!text) return;
    appendMessage('user', text);
    input.value = '';
    window.setTimeout(() => respondToInput(text), 220);
  });
}
