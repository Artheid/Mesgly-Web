import {
  appState,
  DAILY_SPIN_COOLDOWN_MS,
  getEffectiveUid,
  getSecretLink,
  isDefaultPlaceholderName,
  toMillis,
  copyText,
  showToast,
  openModal,
  closeModal,
  navigateTo,
} from './config.js';
import { executeDailySpin } from './api.js';
import { saveSession, completeOnboardingRegistration } from './state.js';
import { generateQrSvg } from './qr.js';

let spinCountdownTimer = null;
let isSpinning = false;
let onProfileCreatedCallback = null;
let hasPromptedOnboarding = false;

const REEL_SLOTS = [
  { coins: 5, tier: 'Common', cls: 'rarity-common' },
  { coins: 10, tier: 'Common', cls: 'rarity-common' },
  { coins: 15, tier: 'Common', cls: 'rarity-common' },
  { coins: 20, tier: 'Common', cls: 'rarity-common' },
  { coins: 35, tier: 'Uncommon', cls: 'rarity-uncommon' },
  { coins: 60, tier: 'Uncommon', cls: 'rarity-uncommon' },
  { coins: 90, tier: 'Uncommon', cls: 'rarity-uncommon' },
  { coins: 120, tier: 'Rare', cls: 'rarity-rare' },
  { coins: 180, tier: 'Rare', cls: 'rarity-rare' },
  { coins: 240, tier: 'Rare', cls: 'rarity-rare' },
  { coins: 300, tier: 'Epic', cls: 'rarity-epic' },
  { coins: 400, tier: 'Epic', cls: 'rarity-epic' },
  { coins: 500, tier: 'Legendary', cls: 'rarity-legendary' },
];

export function getRarityForCoins(coins) {
  const c = Number(coins || 0);
  if (c >= 451) return { tier: 'Legendary', cls: 'rarity-legendary' };
  if (c >= 251) return { tier: 'Epic', cls: 'rarity-epic' };
  if (c >= 101) return { tier: 'Rare', cls: 'rarity-rare' };
  if (c >= 21) return { tier: 'Uncommon', cls: 'rarity-uncommon' };
  return { tier: 'Common', cls: 'rarity-common' };
}

function resolveRarityInfo(coins, serverRarity) {
  if (serverRarity) {
    const clean = String(serverRarity).trim().toLowerCase();
    if (clean.includes('legend')) return { tier: 'Legendary', cls: 'rarity-legendary' };
    if (clean.includes('epic')) return { tier: 'Epic', cls: 'rarity-epic' };
    if (clean.includes('rare')) return { tier: 'Rare', cls: 'rarity-rare' };
    if (clean.includes('uncommon')) return { tier: 'Uncommon', cls: 'rarity-uncommon' };
    if (clean.includes('common')) return { tier: 'Common', cls: 'rarity-common' };
  }
  return getRarityForCoins(coins);
}

function buildReelItems(winningCoins = null, winningIndex = 38, serverRarity = null) {
  const items = [];
  const total = 45;
  for (let i = 0; i < total; i++) {
    if (winningCoins !== null && i === winningIndex) {
      const rarity = resolveRarityInfo(winningCoins, serverRarity);
      items.push({ coins: Number(winningCoins), tier: rarity.tier, cls: rarity.cls, isWin: true });
    } else {
      const pick = REEL_SLOTS[Math.floor(Math.random() * REEL_SLOTS.length)];
      items.push({ ...pick, isWin: false });
    }
  }
  return items;
}

function populateReelTrack(trackEl, items) {
  if (!trackEl) return;
  trackEl.innerHTML = '';
  trackEl.style.transition = 'none';
  trackEl.style.transform = 'translateX(0px)';

  items.forEach((item) => {
    const card = document.createElement('div');
    card.className = `reel-card ${item.cls}`;
    card.innerHTML = `
      <span class="reel-card-coins">🪙 ${item.coins}</span>
      <span class="reel-card-rarity">${item.tier}</span>
    `;
    trackEl.appendChild(card);
  });
}

function getAllReelPairs() {
  return [
    {
      viewport: document.getElementById('home-reel-viewport'),
      track: document.getElementById('home-reel-track'),
    },
    {
      viewport: document.getElementById('spin-reel-viewport'),
      track: document.getElementById('spin-reel-track'),
    },
  ].filter((p) => p.viewport && p.track);
}

function formatRemainingTime(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const hrs = String(Math.floor(totalSec / 3600)).padStart(2, '0');
  const mins = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
  const secs = String(totalSec % 60).padStart(2, '0');
  return `${hrs}:${mins}:${secs}`;
}

export function renderSpin() {
  const session = appState.session;
  const nextSpinMs = toMillis(session?.next_spin_at);
  const lastSpinMs = toMillis(session?.last_spin);
  const nextSpinAt = nextSpinMs || (lastSpinMs ? lastSpinMs + DAILY_SPIN_COOLDOWN_MS : 0);
  const remaining = nextSpinAt ? Math.max(0, nextSpinAt - Date.now()) : 0;

  const btns = [
    document.getElementById('home-spin-btn'),
    document.getElementById('daily-spin-btn'),
  ].filter(Boolean);

  const statuses = [document.getElementById('spin-status-text')].filter(Boolean);

  const setBtnLabel = (btn, label) => {
    const labelEl = btn.querySelector('.btn-label');
    if (labelEl) labelEl.textContent = label;
    else btn.textContent = label;
  };

  if (isSpinning) {
    btns.forEach((btn) => {
      btn.disabled = true;
      setBtnLabel(btn, 'Spinning Reel...');
    });
    return;
  }

  if (appState.needsOnboarding || !getEffectiveUid()) {
    btns.forEach((btn) => {
      btn.disabled = false;
      setBtnLabel(btn, 'Create Profile to Spin');
    });
    statuses.forEach((el) => {
      el.textContent = 'Activate your Mesgly profile to claim daily coins.';
    });
    return;
  }

  if (remaining > 0) {
    const formatted = formatRemainingTime(remaining);
    btns.forEach((btn) => {
      btn.disabled = true;
      setBtnLabel(btn, `⏳ Next Spin in: ${formatted}`);
    });
    statuses.forEach((el) => {
      el.textContent = `Cooldown active — next daily reward unlocks in ${formatted}`;
    });
  } else {
    btns.forEach((btn) => {
      btn.disabled = false;
      setBtnLabel(btn, 'Spin Daily Reel');
    });
    statuses.forEach((el) => {
      el.textContent = 'Ready to spin! Win up to 500 coins once every 24h.';
    });
  }
}

function startSpinCountdownTicker() {
  if (spinCountdownTimer) clearInterval(spinCountdownTimer);
  spinCountdownTimer = setInterval(() => {
    renderSpin();
  }, 1000);
}

async function animateReelsToReward(rewardCoins, serverRarity = null) {
  const winningIndex = 38;
  const items = buildReelItems(rewardCoins, winningIndex, serverRarity);
  const pairs = getAllReelPairs();
  if (pairs.length === 0) return;

  // Step 1: Populate track and hard-reset position with zero transition
  pairs.forEach(({ track }) => {
    populateReelTrack(track, items);
    track.style.transition = 'none';
    track.style.transform = 'translateX(0px)';
    void track.offsetWidth;
  });

  // Step 2: Wait two animation frames so compositor commits translateX(0px) before 4.8s slide
  await new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const visibleVpWidth =
          pairs.find((p) => p.viewport.clientWidth > 0)?.viewport.clientWidth || 320;

        pairs.forEach(({ viewport, track }) => {
          const cards = track.querySelectorAll('.reel-card');
          const winCard = cards[winningIndex];
          if (!winCard) return;

          const vpWidth = viewport.clientWidth || visibleVpWidth;
          const cardWidth = winCard.offsetWidth || 112;
          const cardLeft = winCard.offsetLeft || winningIndex * (cardWidth + 10) + 14;
          const targetOffset = Math.max(0, cardLeft + cardWidth / 2 - vpWidth / 2);

          track.style.transition = 'transform 4.8s cubic-bezier(0.12, 0.85, 0.15, 1)';
          track.style.transform = `translateX(-${targetOffset}px)`;
        });
        resolve();
      });
    });
  });

  // Step 3: Wait full 4.8s transition duration before highlighting winner
  await new Promise((resolve) => setTimeout(resolve, 4850));

  pairs.forEach(({ track }) => {
    const winCard = track.querySelectorAll('.reel-card')[winningIndex];
    if (winCard) winCard.classList.add('is-winner');
  });
}

export async function handleDailySpin() {
  if (isSpinning) return;
  const uid = getEffectiveUid();
  if (appState.needsOnboarding || !uid) {
    openQuickProfileModal();
    return;
  }

  isSpinning = true;
  renderSpin();

  try {
    const res = await executeDailySpin(uid);
    const rawReward = res?.reward_coins ?? res?.reward ?? res?.coins_won ?? res?.won;
    const reward = Number(rawReward);
    if (rawReward === undefined || rawReward === null || Number.isNaN(reward)) {
      throw new Error(res?.error || 'Invalid spin response from server.');
    }
    const serverRarity = res?.rarity || null;
    const nextCoins = Number(
      res?.new_balance ??
        res?.coins ??
        Number(appState.session?.coins ?? 0) + reward
    );
    const nextSpinAt = toMillis(res?.next_spin_at) || Date.now() + DAILY_SPIN_COOLDOWN_MS;
    const lastSpin = toMillis(res?.last_spin) || nextSpinAt - DAILY_SPIN_COOLDOWN_MS;

    await animateReelsToReward(reward, serverRarity);

    saveSession({
      coins: nextCoins,
      last_spin: lastSpin,
      next_spin_at: nextSpinAt,
    });

    const rarity = resolveRarityInfo(reward, serverRarity);
    showToast(`🎉 You won +${reward} Coins (${rarity.tier})!`);
  } catch (err) {
    showToast(err?.message || 'Spin unavailable right now.', true);
    if (err?.data?.next_spin_at || err?.data?.last_spin) {
      const nextMs = toMillis(err.data.next_spin_at);
      const lastMs = toMillis(err.data.last_spin);
      saveSession({
        next_spin_at: nextMs || (lastMs ? lastMs + DAILY_SPIN_COOLDOWN_MS : 0),
        last_spin: lastMs || (nextMs ? nextMs - DAILY_SPIN_COOLDOWN_MS : 0),
      });
    }
  } finally {
    isSpinning = false;
    renderSpin();
    renderHome();
  }
}

export function renderHome() {
  const session = appState.session;
  const uid = getEffectiveUid(session);
  const hasProfile = Boolean(uid) && !isDefaultPlaceholderName(session?.name);

  const statMsgEl = document.getElementById('stat-messages');
  const statCoinsEl = document.getElementById('stat-coins');
  if (statMsgEl) {
    statMsgEl.textContent = String(
      Math.max(Number(session?.total_received ?? 0), appState.messages.length)
    );
  }
  if (statCoinsEl) {
    statCoinsEl.textContent = String(Number(session?.coins ?? 0));
  }

  const linkInput = document.getElementById('secret-link-input');
  const secretLink = hasProfile ? getSecretLink(session) : '';
  if (linkInput) {
    linkInput.value = secretLink || 'Complete profile to generate link';
  }

  renderSpin();
}

export function openQuickProfileModal() {
  const nameInput = document.getElementById('quick-profile-name');
  const ageInput = document.getElementById('quick-profile-age');
  const errEl = document.getElementById('quick-profile-error');
  if (errEl) {
    errEl.hidden = true;
    errEl.textContent = '';
  }
  if (nameInput && !isDefaultPlaceholderName(appState.session?.name)) {
    nameInput.value = appState.session.name;
  }
  if (ageInput && appState.session?.age) {
    ageInput.value = String(appState.session.age);
  }
  openModal('modal-quick-profile');
  setTimeout(() => nameInput?.focus(), 60);
}

export function maybePromptQuickProfile() {
  if (hasPromptedOnboarding) return;
  if (appState.needsOnboarding) {
    hasPromptedOnboarding = true;
    openQuickProfileModal();
  }
}

async function handleQuickProfileSubmit(event) {
  event.preventDefault();
  const nameInput = document.getElementById('quick-profile-name');
  const ageInput = document.getElementById('quick-profile-age');
  const errEl = document.getElementById('quick-profile-error');
  const saveBtn = document.getElementById('quick-profile-save-btn');

  const name = nameInput?.value.trim() || '';
  const age = ageInput?.value.trim() || '';

  if (errEl) {
    errEl.hidden = true;
    errEl.textContent = '';
  }

  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.textContent = 'Creating Profile...';
  }

  try {
    await completeOnboardingRegistration({ name, age });
    closeModal('modal-quick-profile');
    showToast('Welcome to Mesgly! Your secret link is ready.');
    renderHome();
    if (typeof onProfileCreatedCallback === 'function') {
      await onProfileCreatedCallback();
    }
  } catch (err) {
    if (errEl) {
      errEl.textContent = err?.message || 'Could not create profile.';
      errEl.hidden = false;
    }
  } finally {
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Activate My Inbox';
    }
  }
}

function openShareModal() {
  const uid = getEffectiveUid();
  const link = getSecretLink();
  if (!uid || !link || appState.needsOnboarding) {
    openQuickProfileModal();
    return;
  }

  const qrBox = document.getElementById('share-qr-box');
  const previewEl = document.getElementById('share-link-preview');
  const waLink = document.getElementById('share-whatsapp-link');
  const fbLink = document.getElementById('share-facebook-link');

  if (qrBox) qrBox.innerHTML = generateQrSvg(link);
  if (previewEl) previewEl.textContent = link;
  if (waLink) {
    const text = `Send me an anonymous confession on Mesgly: ${link}`;
    waLink.setAttribute('href', `https://wa.me/?text=${encodeURIComponent(text)}`);
  }
  if (fbLink) {
    fbLink.setAttribute(
      'href',
      `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link)}`
    );
  }

  openModal('modal-share');
}

export function initHome({ onProfileCreated } = {}) {
  onProfileCreatedCallback = onProfileCreated || null;

  // Populate initial idle reel tracks so spinner looks ready immediately
  const initialItems = buildReelItems();
  getAllReelPairs().forEach(({ track }) => populateReelTrack(track, initialItems));

  document
    .getElementById('quick-profile-form')
    ?.addEventListener('submit', handleQuickProfileSubmit);

  document.getElementById('quick-profile-link-tg-btn')?.addEventListener('click', () => {
    closeModal('modal-quick-profile');
    navigateTo('auth');
  });

  document.getElementById('copy-link-btn')?.addEventListener('click', async () => {
    const link = getSecretLink();
    if (!link) {
      openQuickProfileModal();
      return;
    }
    const ok = await copyText(link);
    showToast(ok ? 'Link copied!' : 'Failed to copy link.', !ok);
  });

  document.getElementById('share-link-btn')?.addEventListener('click', openShareModal);

  document.getElementById('share-modal-copy-btn')?.addEventListener('click', async () => {
    const link = getSecretLink();
    if (!link) return;
    const ok = await copyText(link);
    showToast(ok ? 'Link copied!' : 'Failed to copy link.', !ok);
  });

  document.getElementById('home-spin-btn')?.addEventListener('click', handleDailySpin);
  document.getElementById('daily-spin-btn')?.addEventListener('click', handleDailySpin);

  startSpinCountdownTicker();
  renderHome();
}
