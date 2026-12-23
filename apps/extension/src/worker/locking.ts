import type { Vault } from './vault.ts';

const TWO_DAYS_IN_MINUTES = 2 * 24 * 60;
const MINUTE_MS = 60_000;

export async function lockAfterMinutes(): Promise<number> {
  const { lockAfter } = await chrome.storage.local.get<{ lockAfter?: number }>('lockAfter');
  return lockAfter ?? TWO_DAYS_IN_MINUTES;
}

export async function setLockAfter(minutes: number): Promise<void> {
  await chrome.storage.local.set({ lockAfter: minutes });
}

export async function markUsed(): Promise<void> {
  await chrome.storage.session.set({ usedAt: Date.now() });
}

export async function lockWhenUnused(vault: Vault): Promise<void> {
  if (!(await vault.isUnlocked())) return;
  const { usedAt } = await chrome.storage.session.get<{ usedAt?: number }>('usedAt');
  const wasClockSetBack = usedAt !== undefined && usedAt > Date.now();
  if (usedAt === undefined || wasClockSetBack) return markUsed();
  const minutes = await lockAfterMinutes();
  if (Date.now() - usedAt >= minutes * MINUTE_MS) await vault.lock({ asksForPassword: minutes < TWO_DAYS_IN_MINUTES });
}
