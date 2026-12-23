import type { Vault } from './vault.ts';

const DEFAULT_MINUTES = 15;

export async function idleLimitMinutes(): Promise<number> {
  const { lockMinutes } = await chrome.storage.local.get<{ lockMinutes?: number }>('lockMinutes');
  return lockMinutes ?? DEFAULT_MINUTES;
}

export async function setIdleLimit(minutes: number): Promise<void> {
  await chrome.storage.local.set({ lockMinutes: minutes });
  chrome.idle.setDetectionInterval(minutes * 60);
}

/** Chrome may report idleness by an older limit, so the time away is asked again. */
export async function lockWhenAway(vault: Vault): Promise<void> {
  const state = await chrome.idle.queryState((await idleLimitMinutes()) * 60);
  if (state !== 'active' && (await vault.isUnlocked())) await vault.lock();
}
