import {
  appState,
  apiRequest,
  checkBrainWebhook,
  sendWebhookEvent,
  getEffectiveUid,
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

async function respondToInput(rawInput) {
  const cmd = rawInput.trim().toLowerCase();
  const s = appState.session;
  const uid = getEffectiveUid();

  let webhookAck = false;
  try {
    await sendWebhookEvent(rawInput, { command: cmd, uid });
    webhookAck = true;
  } catch {
    webhookAck = false;
  }

  if (cmd === '/ping' || cmd === '/status') {
    const meta = await checkBrainWebhook();
    if (appState.brainOnline && meta) {
      appendMessage(
        'bot',
        `Brain Webhook Online\nService: ${meta.service || 'mesgly-bot'}\nStatus: ${meta.status || 'ready'}\nProject: ${meta.projectId || 'mesgly'}\nWebhook Bridge: ${webhookAck ? 'OK' : 'Active'}`,
        [
          { label: 'Sync Profile', onClick: () => navigateTo('profile') },
          { label: 'Open @MesglyBot', href: 'https://t.me/MesglyBot' },
        ]
      );
    } else {
      appendMessage(
        'bot',
        'Brain Webhook is currently unreachable. Retrying connection automatically...',
        [{ label: 'Retry /ping', onClick: () => respondToInput('/ping') }]
      );
    }
    return;
  }

  if (cmd === '/prompts') {
    if (!s.is_connected || !s.telegram_uid) {
      appendMessage(
        'bot',
        'Connect your Telegram UID first to fetch live @MesglyBot confession prompts from The Brain.',
        [
          { label: 'Connect Telegram', onClick: () => navigateTo('profile') },
          { label: 'Open @MesglyBot', href: 'https://t.me/MesglyBot' },
        ]
      );
      return;
    }

    try {
      const formRes = await apiRequest(`/api/form?u=${encodeURIComponent(s.telegram_uid)}`, {
        method: 'GET',
      });
      const prompts = formRes.prompts || formRes.questions || formRes.suggestions || [];
      const promptLines =
        Array.isArray(prompts) && prompts.length > 0
          ? prompts
              .slice(0, 5)
              .map((p, idx) => `${idx + 1}. ${typeof p === 'string' ? p : p?.text || p?.prompt || ''}`)
              .join('\n')
          : 'No custom prompts returned yet — default confession prompts active.';
      appendMessage('bot', `Live Brain Prompts for ${s.name}:\n${promptLines}`, [
        { label: 'Copy Secret Link', onClick: () => copyText(getSecretLink(), 'Secret link copied!') },
      ]);
    } catch (err) {
      appendMessage(
        'bot',
        `Brain lookup: ${err.message || 'Profile not registered in @MesglyBot yet.'}\nSend /start to @MesglyBot on Telegram to activate your live profile.`,
        [{ label: 'Open @MesglyBot', href: 'https://t.me/MesglyBot' }]
      );
    }
    return;
  }

  if (cmd === '/start') {
    appendMessage(
      'bot',
      `Welcome to @MesglyBot Interactive Console!\nWebhook: ${
        webhookAck ? 'Connected (OK)' : appState.brainOnline ? 'Ready' : 'Syncing'
      }\nWallet: ${s.coins} Coins · Messages: ${s.messages.length}\nTap an inline action below to manage your account.`,
      [
        { label: 'Copy Secret Link', onClick: () => copyText(getSecretLink(), 'Link copied!') },
        { label: 'Ping Brain', onClick: () => respondToInput('/ping') },
        { label: 'Open @MesglyBot', href: 'https://t.me/MesglyBot' },
      ]
    );
    return;
  }

  if (cmd === '/link') {
    let brainStatusNote = s.is_connected ? '1-to-1 Locked' : 'Guest Session';
    if (s.is_connected && s.telegram_uid) {
      try {
        await apiRequest(`/api/form?u=${encodeURIComponent(s.telegram_uid)}`, { method: 'GET' });
        brainStatusNote = '1-to-1 Locked · Live on Brain';
      } catch {
        brainStatusNote = '1-to-1 Locked (Send /start on @MesglyBot if not registered)';
      }
    }
    appendMessage(
      'bot',
      `Your Secret Confession Link:\n${getSecretLink()}\n\nBinding: ${brainStatusNote}`,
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
      'Commands supported:\n/start — Account summary & webhook sync\n/ping — Check live Brain webhook health\n/prompts — Fetch live Brain prompts\n/link — View & copy confession URL\n/balance — Check coins & VIP status\n/otp — Security & 1-to-1 lock info',
      [
        { label: 'View Inbox', onClick: () => navigateTo('messages') },
        { label: 'Leaderboards', onClick: () => navigateTo('leaderboard') },
      ]
    );
    return;
  }

  appendMessage(
    'bot',
    `@MesglyBot Webhook ${webhookAck ? 'dispatched' : 'queued'}: "${rawInput}"\nUse /ping, /prompts, /link, /balance, or /otp for instant commands.`,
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
      'Hello! I am @MesglyBot connected via Brain Webhook.\nUse the slash commands or inline buttons below to ping the webhook, fetch live prompts, and manage your account.',
      [
        { label: 'Ping Webhook', onClick: () => respondToInput('/ping') },
        { label: 'Get Secret Link', onClick: () => respondToInput('/link') },
        { label: 'Check Balance', onClick: () => respondToInput('/balance') },
        { label: 'Open @MesglyBot', href: 'https://t.me/MesglyBot' },
      ]
    );
  }

  document.querySelectorAll('.quick-cmd').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cmd = btn.dataset.cmd;
      appendMessage('user', cmd);
      window.setTimeout(() => respondToInput(cmd), 150);
    });
  });

  document.getElementById('chat-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('chat-input');
    const text = input.value.trim();
    if (!text) return;
    appendMessage('user', text);
    input.value = '';
    window.setTimeout(() => respondToInput(text), 180);
  });
}
