import {
  appState,
  PREF_COMPACT_KEY,
  PREF_TOAST_KEY,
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
let activeClueMessageId = null;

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
    pushUnique('Length', src.char_count ? `${src.char_count} chars` : '');
    pushUnique('Sender Name', src.sender_full_name);
    pushUnique('Username', src.sender_username ? `@${String(src.sender_username).replace(/^@/, '')}` : '');
    pushUnique('Time', src.sent_at_local || src.timezone);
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

function isClueOptionUnlocked(level, unlockedSet) {
  if (unlockedSet.has('full') || unlockedSet.has(level)) return true;
  if (level === 'gender_device') {
    return unlockedSet.has('gender') && unlockedSet.has('device');
  }
  if (level === 'relation_city') {
    return unlockedSet.has('relation') && unlockedSet.has('city');
  }
  return false;
}

function resolveApiHintType(level, unlockedSet) {
  if (level === 'gender_device') {
    return unlockedSet.has('gender') ? 'device' : 'gender';
  }
  if (level === 'relation_city') {
    return unlockedSet.has('relation') ? 'city' : 'relation';
  }
  if (level === 'full_metadata') {
    return 'full';
  }
  return level || 'gender';
}

function renderClueModalState(preserveError = false) {
  const msg = (appState.messages || []).find((m) => getMessageId(m) === activeClueMessageId);
  const preview = document.getElementById('clue-msg-preview');
  const revealedBox = document.getElementById('clue-revealed-box');
  const revealedList = document.getElementById('clue-revealed-list');
  const errEl = document.getElementById('clue-modal-error');

  if (errEl && !preserveError) {
    errEl.hidden = true;
    errEl.textContent = '';
  }

  if (preview) {
    preview.textContent = msg ? getMessageText(msg) || 'Secret message' : '';
  }

  const lines = collectUnlockedClueLines(msg);
  if (revealedBox && revealedList) {
    if (lines.length > 0) {
      revealedList.innerHTML = '';
      lines.forEach((line) => {
        const row = document.createElement('div');
        row.textContent = line;
        revealedList.appendChild(row);
      });
      revealedBox.hidden = false;
    } else {
      revealedList.innerHTML = '';
      revealedBox.hidden = true;
    }
  }

  const unlockedSet = getUnlockedHintSet(msg);
  document.querySelectorAll('#clue-options-list .clue-option-btn').forEach((btn) => {
    const level = String(btn.getAttribute('data-hint-level') || '').toLowerCase();
    const cost = btn.getAttribute('data-hint-cost') || '10';
    const costEl = btn.querySelector('.clue-option-cost');
    const isAlready = isClueOptionUnlocked(level, unlockedSet);
    btn.disabled = isAlready;
    if (costEl) {
      costEl.textContent = isAlready ? 'Unlocked ✓' : `${cost} Coins`;
    }
  });
}

export function openClueModal(msg) {
  activeClueMessageId = getMessageId(msg);
  renderClueModalState();
  openModal('modal-clues');
}

async function handleUnlockHintOption(btn) {
  const uid = getEffectiveUid();
  if (!uid || !activeClueMessageId) return;

  const currentMsg = (appState.messages || []).find(
    (m) => getMessageId(m) === activeClueMessageId
  );
  const unlockedSet = getUnlockedHintSet(currentMsg);
  const level = String(btn.getAttribute('data-hint-level') || 'gender_device').toLowerCase();
  const apiHintType = resolveApiHintType(level, unlockedSet);
  const cost = Number(btn.getAttribute('data-hint-cost') || 0);
  const errEl = document.getElementById('clue-modal-error');
  const optionBtns = Array.from(document.querySelectorAll('#clue-options-list .clue-option-btn'));

  if (errEl) {
    errEl.hidden = true;
    errEl.textContent = '';
  }

  optionBtns.forEach((el) => {
    el.disabled = true;
  });

  try {
    const res = await unlockMessageClue(uid, activeClueMessageId, apiHintType);
    const revealedVal = res?.revealed_value ?? res?.value ?? null;
    const hintKey = String(res?.hint_type || apiHintType).trim().toLowerCase();
    const mergedHintData = {
      ...(res?.message && typeof res.message === 'object' ? res.message : {}),
      ...(res?.clue && typeof res.clue === 'object' ? res.clue : {}),
      ...(res?.hint && typeof res.hint === 'object' ? res.hint : {}),
      ...(res?.clues && typeof res.clues === 'object' ? res.clues : {}),
      ...(res?.data && typeof res.data === 'object' ? res.data : {}),
    };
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
      };
      const prevHintList = Array.isArray(m.unlocked_hints) ? m.unlocked_hints : [];
      const nextHintList = Array.isArray(mergedHintData.unlocked_hints)
        ? mergedHintData.unlocked_hints
        : Array.from(new Set([...prevHintList, hintKey]));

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
      (cost > 0 ? Math.max(0, Number(appState.session?.coins ?? 0) - cost) : undefined);

    if (nextCoins !== undefined && !Number.isNaN(Number(nextCoins))) {
      saveSession({ coins: Number(nextCoins) });
    }

    renderClueModalState();
    renderMessages();
    showToast('Clue unlocked!');
  } catch (err) {
    if (errEl) {
      errEl.textContent = err?.message || 'Not enough coins or clue unavailable.';
      errEl.hidden = false;
    }
    showToast(err?.message || 'Could not unlock clue.', true);
  } finally {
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

  document.querySelectorAll('#clue-options-list .clue-option-btn').forEach((btn) => {
    btn.addEventListener('click', () => void handleUnlockHintOption(btn));
  });

  document
    .getElementById('reply-modal-form')
    ?.addEventListener('submit', handleReplySubmit);

  renderMessages();
}
