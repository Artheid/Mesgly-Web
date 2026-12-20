import {
  appState,
  DEFAULT_ADSGRAM_BLOCK_ID,
  MINI_APP_URL,
  getEffectiveUid,
  openModal,
  closeModal,
  showToast,
} from './config.js';
import {
  fetchAdConfig,
  startRewardedAd,
  claimRewardedAd,
  fetchWebUserData,
} from './api.js';
import { saveSession, syncLiveProfileFromBrain } from './state.js';

const adControllers = new Map();
let countdownTimer = null;

function formatCountdown(ms) {
  const totalSecs = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSecs / 60);
  const secs = totalSecs % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function getAdController(blockId) {
  const id = String(blockId || DEFAULT_ADSGRAM_BLOCK_ID);
  if (!window.Adsgram || typeof window.Adsgram.init !== 'function') {
    return null;
  }
  if (!adControllers.has(id)) {
    adControllers.set(id, window.Adsgram.init({ blockId: id, debug: false }));
  }
  return adControllers.get(id);
}

function stopCooldownTimer() {
  if (countdownTimer !== null) {
    window.clearInterval(countdownTimer);
    countdownTimer = null;
  }
}

function startCooldownTimer() {
  stopCooldownTimer();
  const nextAt = Number(appState.adsgram.next_ad_at || 0);
  if (!nextAt || nextAt <= Date.now()) return;

  countdownTimer = window.setInterval(() => {
    const remaining = Number(appState.adsgram.next_ad_at || 0) - Date.now();
    if (remaining <= 0) {
      appState.adsgram.next_ad_at = 0;
      appState.adsgram.remaining_ms = 0;
      appState.adsgram.cooldown_remaining_minutes = 0;
      appState.adsgram.can_watch = true;
      stopCooldownTimer();
      renderAdRewardCards();
      return;
    }
    appState.adsgram.remaining_ms = remaining;
    renderAdRewardCards();
  }, 1000);
}

export function renderAdRewardCards() {
  const cfg = appState.adsgram;
  const rewardCoins = Number(cfg.reward_coins || 15);
  const nextAt = Number(cfg.next_ad_at || 0);
  const remainingMs = nextAt > Date.now() ? nextAt - Date.now() : 0;
  const isCoolingDown = !cfg.can_watch && remainingMs > 0;

  const homeCard = document.getElementById('home-ad-reward-card');
  const homeStatus = document.getElementById('home-ad-status');
  const homeBadge = document.getElementById('home-ad-reward-badge');
  const homeBtn = document.getElementById('home-watch-ad-btn');

  const shopCard = document.getElementById('shop-ad-reward-card');
  const shopStatus = document.getElementById('shop-ad-status');
  const shopBtn = document.getElementById('shop-watch-ad-btn');

  if (homeBadge) {
    homeBadge.textContent = `+${rewardCoins} Coins`;
  }

  if (cfg.is_active === false) {
    if (homeCard) homeCard.hidden = true;
    if (shopCard) shopCard.hidden = true;
    return;
  }

  if (homeCard) homeCard.hidden = false;
  if (shopCard) shopCard.hidden = false;

  let statusText = `Watch a short fullscreen ad inside Telegram to earn +${rewardCoins} Coins.`;
  let btnLabel = `🎁 Watch Ad & Get +${rewardCoins} Coins`;
  let btnDisabled = Boolean(cfg.watching);

  if (cfg.watching) {
    statusText = 'Preparing fullscreen rewarded ad...';
    btnLabel = 'Loading Ad...';
  } else if (isCoolingDown) {
    const mmss = formatCountdown(remainingMs);
    statusText = `Next rewarded ad available in ${mmss}.`;
    btnLabel = `⏳ Wait ${mmss}`;
    btnDisabled = true;
  }

  if (homeStatus) homeStatus.textContent = statusText;
  if (shopStatus) {
    shopStatus.textContent = isCoolingDown
      ? `Next ad ready in ${formatCountdown(remainingMs)}.`
      : `Watch a quick fullscreen ad in Telegram for +${rewardCoins} Coins.`;
  }

  [homeBtn, shopBtn].forEach((btn) => {
    if (!btn) return;
    btn.disabled = btnDisabled;
    const span = btn.querySelector('span');
    if (span) span.textContent = btnLabel;
  });
}

function applyAdConfigData(data) {
  if (!data || typeof data !== 'object') return;
  const nextAt = Number(data.next_ad_at || 0);
  const remaining = nextAt > Date.now() ? nextAt - Date.now() : Number(data.remaining_ms || 0);
  const resolvedNextAt = nextAt > Date.now() ? nextAt : remaining > 0 ? Date.now() + remaining : 0;

  appState.adsgram = {
    ...appState.adsgram,
    is_active: typeof data.is_active === 'boolean' ? data.is_active : appState.adsgram.is_active,
    tma_reward_block_id: String(
      data.tma_reward_block_id || data.block_id || appState.adsgram.tma_reward_block_id || DEFAULT_ADSGRAM_BLOCK_ID
    ),
    reward_coins: Number(data.reward_coins ?? appState.adsgram.reward_coins ?? 15),
    cooldown_minutes: Number(data.cooldown_minutes ?? appState.adsgram.cooldown_minutes ?? 20),
    can_watch:
      resolvedNextAt > Date.now()
        ? false
        : typeof data.can_watch === 'boolean'
          ? data.can_watch
          : true,
    remaining_ms: resolvedNextAt > Date.now() ? resolvedNextAt - Date.now() : 0,
    cooldown_remaining_minutes: Number(data.cooldown_remaining_minutes || 0),
    next_ad_at: resolvedNextAt,
  };

  if (!appState.adsgram.can_watch && appState.adsgram.next_ad_at > Date.now()) {
    startCooldownTimer();
  } else {
    stopCooldownTimer();
  }
  renderAdRewardCards();
}

export async function loadAdConfig() {
  const uid = getEffectiveUid();
  if (!uid) {
    renderAdRewardCards();
    return null;
  }

  appState.adsgram.loading = true;
  try {
    const res = await fetchAdConfig(uid);
    applyAdConfigData(res);
    return res;
  } catch {
    renderAdRewardCards();
    return null;
  } finally {
    appState.adsgram.loading = false;
  }
}

async function handleWatchAdClick() {
  if (appState.adsgram.watching) return;

  const uid = getEffectiveUid();
  if (!uid) {
    showToast('Session is still loading. Please try again.', true);
    return;
  }

  const tgInitData = window.Telegram?.WebApp?.initData || '';
  const hasAdsgram = Boolean(window.Adsgram && typeof window.Adsgram.init === 'function');
  if (!tgInitData || !hasAdsgram) {
    openModal('modal-tma-ads');
    return;
  }

  if (appState.adsgram.is_active === false) {
    showToast('Rewarded ads are temporarily paused.', true);
    renderAdRewardCards();
    return;
  }

  if (!appState.adsgram.can_watch && Number(appState.adsgram.next_ad_at || 0) > Date.now()) {
    startCooldownTimer();
    renderAdRewardCards();
    const mins = Math.max(1, Math.ceil((appState.adsgram.next_ad_at - Date.now()) / 60000));
    showToast(`Please wait ~${mins} min(s) before watching another ad.`, true);
    return;
  }

  appState.adsgram.watching = true;
  renderAdRewardCards();

  let startData;
  try {
    startData = await startRewardedAd(uid);
  } catch (err) {
    appState.adsgram.watching = false;
    if (err?.status === 429) {
      const nextAt = Number(err.data?.next_ad_at || 0);
      const remMs = Number(err.data?.remaining_ms || 0);
      const resolvedNextAt =
        nextAt > Date.now() ? nextAt : remMs > 0 ? Date.now() + remMs : Date.now() + 60000;
      applyAdConfigData({
        ...appState.adsgram,
        can_watch: false,
        next_ad_at: resolvedNextAt,
        cooldown_remaining_minutes: err.data?.cooldown_remaining_minutes,
      });
      const mins = Number(
        err.data?.cooldown_remaining_minutes || Math.max(1, Math.ceil((resolvedNextAt - Date.now()) / 60000))
      );
      showToast(`Ad cooldown active — try again in ${mins} min(s).`, true);
      return;
    }
    if (err?.status === 503 || err?.data?.error === 'ads_disabled') {
      appState.adsgram.is_active = false;
      renderAdRewardCards();
      showToast('Rewarded ads are temporarily paused.', true);
      return;
    }
    renderAdRewardCards();
    showToast(err?.message || 'Unable to start rewarded ad right now.', true);
    return;
  }

  const blockId = String(
    startData?.block_id ||
      startData?.tma_reward_block_id ||
      appState.adsgram.tma_reward_block_id ||
      DEFAULT_ADSGRAM_BLOCK_ID
  );
  const controller = getAdController(blockId);
  if (!controller) {
    appState.adsgram.watching = false;
    renderAdRewardCards();
    openModal('modal-tma-ads');
    return;
  }

  try {
    await controller.show();
    const claimRes = await claimRewardedAd(uid);
    const added = Number(claimRes?.coins_added ?? appState.adsgram.reward_coins ?? 15);
    const nextCoins =
      typeof claimRes?.coins === 'number'
        ? claimRes.coins
        : (appState.session?.coins || 0) + added;

    if (appState.session) {
      saveSession({
        ...appState.session,
        coins: nextCoins,
      });
    }

    const cooldownMs = Number(appState.adsgram.cooldown_minutes || 20) * 60 * 1000;
    const nextAt = Number(claimRes?.next_ad_at || Date.now() + cooldownMs);
    applyAdConfigData({
      ...appState.adsgram,
      can_watch: false,
      next_ad_at: nextAt,
    });

    showToast(`+${added} Coins added!`);

    Promise.allSettled([
      fetchWebUserData(uid).then((userData) => {
        const u = userData?.user;
        if (u && appState.session) {
          saveSession({
            ...appState.session,
            name: u.name || appState.session.name,
            age: typeof u.age === 'number' ? u.age : appState.session.age,
            is_vip: typeof u.is_vip === 'boolean' ? u.is_vip : appState.session.is_vip,
            vip_tier: u.vip_tier ?? appState.session.vip_tier,
            message_count:
              typeof u.total_received === 'number'
                ? u.total_received
                : appState.session.message_count,
          });
        }
      }),
      syncLiveProfileFromBrain(),
    ]);
  } catch (adErr) {
    if (adErr?.status) {
      showToast(adErr.message || 'Could not verify ad reward.', true);
    } else {
      showToast('Watch the complete ad to earn coins, or no ad is currently available.', true);
    }
  } finally {
    appState.adsgram.watching = false;
    renderAdRewardCards();
  }
}

export function initAdsgram() {
  document.getElementById('home-watch-ad-btn')?.addEventListener('click', handleWatchAdClick);
  document.getElementById('shop-watch-ad-btn')?.addEventListener('click', handleWatchAdClick);

  document.getElementById('tma-ads-open-link')?.addEventListener('click', (e) => {
    const tg = window.Telegram?.WebApp;
    if (tg && typeof tg.openTelegramLink === 'function') {
      e.preventDefault();
      closeModal('modal-tma-ads');
      tg.openTelegramLink(MINI_APP_URL);
    } else {
      closeModal('modal-tma-ads');
    }
  });

  renderAdRewardCards();
}
