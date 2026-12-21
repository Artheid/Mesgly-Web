import {
  appState,
  DEFAULT_ADSGRAM_BLOCK_ID,
  getEffectiveUid,
  toMillis,
} from './config.js';
import { fetchAdConfig } from './api.js';

export function renderAdsgramCards() {
  // Store Watch Ad UI removed per user UX spec; admin config state preserved.
}

export async function loadAdConfig() {
  const uid = getEffectiveUid();
  if (!uid) return;

  try {
    const res = await fetchAdConfig(uid);
    const remainingMs = Number(
      res?.remaining_ms ??
        (res?.cooldown_remaining_minutes ? Number(res.cooldown_remaining_minutes) * 60000 : 0)
    );
    const nextAdAt = toMillis(res?.next_ad_at) || (remainingMs > 0 ? Date.now() + remainingMs : 0);

    appState.adsgram = {
      ...appState.adsgram,
      loaded: true,
      is_active: res?.is_active !== false,
      tma_reward_block_id: String(res?.tma_reward_block_id || DEFAULT_ADSGRAM_BLOCK_ID),
      tma_post_block_id: String(res?.tma_post_block_id || ''),
      reward_coins: Number(res?.reward_coins ?? 15),
      cooldown_minutes: Number(res?.cooldown_minutes ?? 15),
      language: String(res?.language || 'en'),
      can_watch: res?.can_watch !== false && remainingMs <= 0,
      remaining_ms: remainingMs,
      cooldown_remaining_minutes: Number(res?.cooldown_remaining_minutes ?? 0),
      next_ad_at: nextAdAt,
    };
  } catch {
    // Keep default state silently
  }
}

export function initAdsgram() {
  // No Store Watch Ad DOM hooks to bind
}
