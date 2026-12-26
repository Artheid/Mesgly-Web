import {
  appState,
  PREF_COMPACT_KEY,
  PREF_TOAST_KEY,
  getEffectiveUid,
  formatDateTime,
  showToast,
  openModal,
  closeModal,
} from './config.js';
import { fetchLiveMessages, unlockMessageClue, sendMessageReply } from './api.js';
import { saveSession } from './state.js';

let activeReplyMessageId = null;
let activeClueMessageId = null;
let isUnlockingClue = false;
let messagesErrorMsg = '';

const CLUE_SVG_MAP = {
  username: `<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/></svg>`,
  gender: `<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`,
  relation: `<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
  location: `<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>`,
  device: `<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="2" width="14" height="20" rx="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>`,
};

const CLUE_CATALOG = [
  {
    id: 'username',
    apiKeys: ['username', 'sender_username', 'name', 'sender_name', 'full_name', 'sender_full_name'],
    aliases: ['username', 'sender_username', 'name', 'sender_name', 'full_name', 'sender_full_name'],
    label: 'Username',
    desc: 'Reveal sender profile name or @username',
    cost: 30,
    featured: true,
    extract: (src) => {
      const uname = String(src.sender_username || src.username || '').replace(/^@/, '').trim();
      const nameVal = String(
        src.sender_full_name || src.full_name || src.sender_name || src.name || ''
      ).trim();
      if (nameVal && uname) return `${nameVal} (@${uname})`;
      if (nameVal) return nameVal;
      return uname ? `@${uname}` : '';
    },
  },
  {
    id: 'gender',
    apiKeys: ['gender'],
    aliases: ['gender', 'tag_gender'],
    label: 'Gender',
    cost: 10,
    extract: (src) => src.gender || src.tag_gender,
  },
  {
    id: 'relation',
    apiKeys: ['relation'],
    aliases: ['relation', 'tag_relation'],
    label: 'Relation',
    cost: 10,
    extract: (src) => src.relation || src.tag_relation,
  },
  {
    id: 'location',
    apiKeys: ['location', 'city'],
    aliases: ['location', 'city', 'ip_city', 'country'],
    label: 'Location',
    cost: 20,
    extract: (src) => src.location || src.city || src.ip_city || src.country,
  },
  {
    id: 'device',
    apiKeys: ['device'],
    aliases: ['device', 'os', 'platform'],
    label: 'Device',
    cost: 15,
    extract: (src) => src.device || src.os || src.platform,
  },
];

function getMessageId(msg) {
  return String(msg?.msg_id || msg?.id || msg?.message_id || msg?._id || '').trim();
}

function getMessageText(msg) {
  return String(msg?.text ?? msg?.message_text ?? msg?.message ?? msg?.body ?? msg?.content ?? '').trim();
}

function getMessageReplyText(msg) {
  return String(msg?.reply_text ?? msg?.reply ?? '').trim();
}

function getUnlockedHintSet(msg) {
  const set = new Set();
  if (Array.isArray(msg?.unlocked_hints)) {
    msg.unlocked_hints.forEach((k) => {
      const clean = String(k || '').trim().toLowerCase();
      if (clean) set.add(clean);
    });
  }
  if (msg?.unlocked && typeof msg.unlocked === 'object' && !Array.isArray(msg.unlocked)) {
    Object.entries(msg.unlocked).forEach(([k, v]) => {
      if (v === true) set.add(String(k).trim().toLowerCase());
    });
  }
  return set;
}

function collectUnlockedClueLines(msg) {
  if (!msg || typeof msg !== 'object') return [];
  const lines = [];
  const pushUnique = (label, value) => {
    if (value === null || value === undefined) return;
    const clean = String(value).trim();
    if (!clean || clean === 'null' || clean === 'undefined') return;
    const text = label ? `${label}: ${clean}` : clean;
    if (!lines.includes(text)) lines.push(text);
  };

  if (typeof msg.hint === 'string') pushUnique('', msg.hint);
  if (typeof msg.clue_text === 'string') pushUnique('', msg.clue_text);

  const nested = [msg.hints, msg.clues, msg.clue, msg.metadata].filter(
    (v) => v && typeof v === 'object'
  );

  const sources = [msg, ...nested];
  sources.forEach((src) => {
    if (Array.isArray(src)) {
      src.forEach((entry) => {
        if (typeof entry === 'string') pushUnique('', entry);
        else if (entry && typeof entry === 'object') {
          if (entry.label && entry.value) pushUnique(entry.label, entry.value);
          else if (entry.text) pushUnique('', entry.text);
        }
      });
      return;
    }
    pushUnique('Gender', src.gender || src.tag_gender);
    pushUnique('Device', src.device || src.os || src.platform);
    pushUnique('Relation', src.relation || src.tag_relation);
    pushUnique('Connection', src.connection);
    pushUnique('City', src.city || src.ip_city || src.location);
    pushUnique('Country', src.country);
    pushUnique('Nickname', src.sender_nickname || src.nickname);
    pushUnique('First Letter', src.first_letter);
    const lenVal = src.char_count || src.length;
    pushUnique('Length', lenVal ? `${lenVal} chars` : '');
    pushUnique('Sender Name', src.sender_full_name || src.sender_name || src.full_name || src.name);
    const unameVal = src.sender_username || src.username;
    pushUnique('Username', unameVal ? `@${String(unameVal).replace(/^@/, '')}` : '');
    pushUnique('Time', src.sent_at_local || src.timezone || src.time);
  });

  return lines;
}

function isMessageUnlocked(msg) {
  if (!msg || typeof msg !== 'object') return false;
  if (msg.is_unlocked === true || msg.clues_unlocked === true || msg.unlocked === true) {
    return true;
  }
  if (getUnlockedHintSet(msg).size > 0) {
    return true;
  }
  return collectUnlockedClueLines(msg).length > 0;
}

function renderReplyStarterChips() {
  const wrap = document.getElementById('reply-starter-chips');
  if (!wrap) return;
  wrap.innerHTML = '';
  wrap.hidden = true;
}

function getClueOptionValue(clueCfg, msg) {
  if (!clueCfg || !msg || typeof msg !== 'object') return '';
  const nested = [msg, msg.hints, msg.clues, msg.clue, msg.metadata].filter(
    (v) => v && typeof v === 'object'
  );
  for (const src of nested) {
    const val = clueCfg.extract(src);
    if (val !== null && val !== undefined && String(val).trim() !== '') {
      return String(val).trim();
    }
  }
  return '';
}

function isClueOptionUnlocked(clueCfg, msg, unlockedSet) {
  if (!clueCfg) return false;
  if (unlockedSet.has('full')) return true;
  if (clueCfg.aliases.some((alias) => unlockedSet.has(alias))) return true;
  return Boolean(getClueOptionValue(clueCfg, msg));
}

function renderClueModalState(preserveError = false) {
  const msg = (appState.messages || []).find((m) => getMessageId(m) === activeClueMessageId);
  const preview = document.getElementById('clue-msg-preview');
  const walletPill = document.getElementById('clue-wallet-pill');
  const optionsList = document.getElementById('clue-options-list');
  const errEl = document.getElementById('clue-modal-error');

  if (errEl && !preserveError) {
    errEl.hidden = true;
    errEl.textContent = '';
  }

  if (walletPill) {
    walletPill.textContent = `${Number(appState.session?.coins ?? 0).toLocaleString()} Coins`;
  }

  if (preview) {
    preview.textContent = msg ? getMessageText(msg) || 'Secret message' : '';
  }

  if (optionsList) {
    const unlockedSet = getUnlockedHintSet(msg);
    optionsList.innerHTML = '';
    CLUE_CATALOG.forEach((clue) => {
      const revealedVal = getClueOptionValue(clue, msg);
      const unlocked = isClueOptionUnlocked(clue, msg, unlockedSet);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `clue-option-btn${clue.featured ? ' is-featured' : ''}${
        unlocked ? ' is-unlocked' : ''
      }`;
      btn.disabled = unlocked || isUnlockingClue;

      const top = document.createElement('div');
      top.className = 'clue-option-top';

      const iconEl = document.createElement('span');
      iconEl.className = 'clue-option-icon';
      iconEl.innerHTML = CLUE_SVG_MAP[clue.id] || CLUE_SVG_MAP.gender;

      const metaEl = document.createElement('div');
      metaEl.className = 'clue-option-meta';
      const titleEl = document.createElement('strong');
      titleEl.textContent = clue.label;
      metaEl.appendChild(titleEl);

      if (clue.featured) {
        const descEl = document.createElement('span');
        descEl.textContent = unlocked && revealedVal ? revealedVal : clue.desc;
        metaEl.appendChild(descEl);
      }

      top.append(iconEl, metaEl);

      const displayCost = Number(
        msg?.hint_costs?.[clue.id] ?? msg?.hint_costs?.[clue.apiKeys[0]] ?? clue.cost
      );
      const costEl = document.createElement('span');
      costEl.className = 'clue-option-cost tabular-nums';
      costEl.textContent = unlocked
        ? clue.featured || !revealedVal
          ? '✓ Unlocked'
          : `✓ ${revealedVal}`
        : `${displayCost} Coins`;

      btn.append(top, costEl);
      if (!unlocked) {
        btn.addEventListener('click', () => void handleUnlockHintOption(clue, btn));
      }
      optionsList.appendChild(btn);
    });
  }
}

export function openClueModal(msg) {
  activeClueMessageId = getMessageId(msg);
  renderClueModalState();
  openModal('modal-clues');
}

async function requestClueWithAliasFallback(uid, msgId, apiKeys) {
  let lastErr = null;
  for (let i = 0; i < apiKeys.length; i++) {
    const key = apiKeys[i];
    try {
      const res = await unlockMessageClue(uid, msgId, key);
      return { res, usedKey: key };
    } catch (err) {
      lastErr = err;
      const errMsg = String(err?.message || '').toLowerCase();
      const isAuthOrBalanceErr =
        err?.status === 401 ||
        err?.status === 402 ||
        err?.status === 403 ||
        errMsg.includes('coin') ||
        errMsg.includes('balance') ||
        errMsg.includes('insufficient') ||
        errMsg.includes('token');
      const isUnknownType =
        !isAuthOrBalanceErr &&
        (err?.status === 400 || err?.status === 404 || err?.status === 422 || !err?.status) &&
        (errMsg.includes('invalid') ||
          errMsg.includes('unknown') ||
          errMsg.includes('unsupported') ||
          errMsg.includes('hint_type') ||
          errMsg.includes('hint'));
      if (i < apiKeys.length - 1 && isUnknownType) {
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

async function handleUnlockHintOption(clueCfg, btnEl) {
  const uid = getEffectiveUid();
  if (!uid || !activeClueMessageId || isUnlockingClue) return;

  const errEl = document.getElementById('clue-modal-error');
  if (errEl) {
    errEl.hidden = true;
    errEl.textContent = '';
  }

  isUnlockingClue = true;
  if (btnEl) btnEl.classList.add('is-loading');
  document.querySelectorAll('#clue-options-list .clue-option-btn').forEach((el) => {
    el.disabled = true;
  });

  try {
    const { res, usedKey } = await requestClueWithAliasFallback(
      uid,
      activeClueMessageId,
      clueCfg.apiKeys
    );
    const revealedVal = res?.revealed_value ?? res?.value ?? null;
    const hintKey = String(res?.hint_type || usedKey).trim().toLowerCase();
    const mergedHintData = {
      ...(res?.message && typeof res.message === 'object' ? res.message : {}),
      ...(res?.clue && typeof res.clue === 'object' ? res.clue : {}),
      ...(res?.hint && typeof res.hint === 'object' ? res.hint : {}),
      ...(res?.clues && typeof res.clues === 'object' ? res.clues : {}),
      ...(res?.data && typeof res.data === 'object' ? res.data : {}),
    };
    ['name', 'sender_name', 'full_name', 'sender_full_name', 'username', 'sender_username'].forEach(
      (k) => {
        if (typeof res?.[k] === 'string' && res[k].trim()) {
          mergedHintData[k] = res[k].trim();
        }
      }
    );
    if (typeof res?.hint === 'string') mergedHintData.hint = res.hint;
    if (typeof res?.clue === 'string') mergedHintData.clue_text = res.clue;
    if (typeof res?.text === 'string' && !mergedHintData.hint) mergedHintData.hint = res.text;
    if (Array.isArray(res?.unlocked_hints)) mergedHintData.unlocked_hints = res.unlocked_hints;

    appState.messages = appState.messages.map((m) => {
      if (getMessageId(m) !== activeClueMessageId) return m;
      const nextHints = {
        ...(m.hints && typeof m.hints === 'object' ? m.hints : {}),
        ...(mergedHintData.hints && typeof mergedHintData.hints === 'object' ? mergedHintData.hints : {}),
      };
      if (revealedVal !== null && revealedVal !== undefined) {
        if (typeof revealedVal === 'object' && !Array.isArray(revealedVal)) {
          Object.assign(nextHints, revealedVal);
        } else if (hintKey && hintKey !== 'full') {
          nextHints[hintKey] = revealedVal;
        } else if (typeof revealedVal === 'string') {
          mergedHintData.clue_text = revealedVal;
        }
      }
      const nextUnlockedMap = {
        ...(m.unlocked && typeof m.unlocked === 'object' && !Array.isArray(m.unlocked) ? m.unlocked : {}),
        [hintKey]: true,
        [clueCfg.id]: true,
      };
      const prevHintList = Array.isArray(m.unlocked_hints) ? m.unlocked_hints : [];
      const nextHintList = Array.isArray(mergedHintData.unlocked_hints)
        ? mergedHintData.unlocked_hints
        : Array.from(new Set([...prevHintList, hintKey, clueCfg.id]));

      return {
        ...m,
        ...mergedHintData,
        hints: nextHints,
        unlocked: nextUnlockedMap,
        unlocked_hints: nextHintList,
        is_unlocked: true,
      };
    });

    const nextCoins =
      res?.new_balance ??
      res?.coins ??
      res?.balance ??
      (clueCfg.cost > 0 ? Math.max(0, Number(appState.session?.coins ?? 0) - clueCfg.cost) : undefined);

    if (nextCoins !== undefined && !Number.isNaN(Number(nextCoins))) {
      saveSession({ coins: Number(nextCoins) });
    }

    renderClueModalState();
    renderMessages();
    showToast(`${clueCfg.label} unlocked!`);
  } catch (err) {
    if (errEl) {
      errEl.textContent = err?.message || 'Not enough coins or clue unavailable.';
      errEl.hidden = false;
    }
    showToast(err?.message || 'Could not unlock clue.', true);
  } finally {
    isUnlockingClue = false;
    if (btnEl) btnEl.classList.remove('is-loading');
    renderClueModalState(true);
  }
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

  if (messagesErrorMsg && allMessages.length === 0) {
    listEl.innerHTML = `
      <div class="console-card empty-state">
        <p class="state-title">Could not load Secret Inbox</p>
        <p class="state-desc"></p>
        <button type="button" id="inbox-retry-btn" class="btn-tonal btn-sm">Retry</button>
      </div>
    `;
    const descEl = listEl.querySelector('.state-desc');
    if (descEl) descEl.textContent = messagesErrorMsg;
    listEl.querySelector('#inbox-retry-btn')?.addEventListener('click', () => {
      void syncMessagesFromBrain();
    });
    return;
  }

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
    const msgId = getMessageId(msg);
    const msgText = getMessageText(msg);
    const replyStr = getMessageReplyText(msg);
    const clueLines = collectUnlockedClueLines(msg);
    const card = document.createElement('article');
    card.className = 'console-card message-card';

    const top = document.createElement('div');
    top.className = 'message-top';
    top.innerHTML = `
      <span>${unlocked ? '🔓 Clue Unlocked' : '🔒 Clues Locked'}</span>
      <span>${formatDateTime(msg.created_at || msg.timestamp)}</span>
    `;
    card.appendChild(top);

    const promptStr = msg.prompt || msg.question;
    if (promptStr && String(promptStr).trim() !== msgText) {
      const promptEl = document.createElement('p');
      promptEl.className = 'message-prompt-label';
      promptEl.textContent = String(promptStr);
      card.appendChild(promptEl);
    }

    const bodyEl = document.createElement('p');
    bodyEl.className = 'message-body-text allow-copy';
    bodyEl.textContent = msgText || 'Anonymous confession received.';
    card.appendChild(bodyEl);

    if (unlocked) {
      const clueBox = document.createElement('div');
      clueBox.className = 'clue-box';
      clueBox.textContent = clueLines.length
        ? clueLines.join(' • ')
        : 'Clue unlocked (sender left this tag hidden).';
      card.appendChild(clueBox);
    }

    if (replyStr) {
      const replyBox = document.createElement('div');
      replyBox.className = 'reply-preview';
      replyBox.textContent = `Your Reply: ${replyStr}`;
      card.appendChild(replyBox);
    }

    const actions = document.createElement('div');
    actions.className = 'message-actions';

    const SEARCH_SVG = `<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>`;
    const REPLY_SVG = `<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`;

    if (msgId) {
      const cluesBtn = document.createElement('button');
      cluesBtn.type = 'button';
      cluesBtn.className = 'btn-tonal';
      cluesBtn.innerHTML = `${SEARCH_SVG}<span>Clues</span>`;
      cluesBtn.addEventListener('click', () => openClueModal(msg));
      actions.appendChild(cluesBtn);

      const replyBtn = document.createElement('button');
      replyBtn.type = 'button';
      replyBtn.className = 'btn-secondary';
      replyBtn.innerHTML = `${REPLY_SVG}<span>Reply (20 Coins)</span>`;
      replyBtn.addEventListener('click', () => openReplyModal(msg));
      actions.appendChild(replyBtn);
    }

    card.appendChild(actions);
    listEl.appendChild(card);
  });
}

export function openReplyModal(msg) {
  activeReplyMessageId = getMessageId(msg);
  const preview = document.getElementById('reply-context-preview');
  const input = document.getElementById('reply-text-input');
  const errEl = document.getElementById('reply-modal-error');

  if (preview) preview.textContent = getMessageText(msg);
  if (input) input.value = getMessageReplyText(msg);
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
    const res = await sendMessageReply(uid, activeReplyMessageId, replyText);
    appState.messages = appState.messages.map((m) =>
      getMessageId(m) === activeReplyMessageId
        ? { ...m, reply: replyText, reply_text: replyText }
        : m
    );

    const nextCoins =
      res?.new_balance ??
      res?.coins ??
      res?.balance ??
      Math.max(0, Number(appState.session?.coins ?? 0) - 20);
    saveSession({ coins: Number(nextCoins) });

    closeModal('modal-reply');
    showToast('Reply sent! (-20 Coins)');
    renderMessages();
  } catch (err) {
    if (errEl) {
      errEl.textContent = err?.message || 'Could not send reply.';
      errEl.hidden = false;
    }
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Send Reply (20 Coins)';
    }
  }
}

export async function syncMessagesFromBrain() {
  const uid = getEffectiveUid();
  if (!uid || appState.needsOnboarding) return [];
  messagesErrorMsg = '';
  try {
    const list = await fetchLiveMessages(uid);
    appState.messages = Array.isArray(list) ? list : [];
    renderMessages();
    return appState.messages;
  } catch (err) {
    messagesErrorMsg = err?.message || 'Unable to sync inbox from server.';
    renderMessages();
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
