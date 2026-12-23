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

/** The person did something with Warden, so the time until it locks starts again. */
export async function markUsed(): Promise<void> {
  await chrome.storage.session.set({ usedAt: Date.now() });
}

/** A time ahead of the clock means that the clock was set back, and the wait starts again from now. */
export async function lockWhenUnused(vault: Vault): Promise<void> {
  if (!(await vault.isUnlocked())) return;
  const { usedAt } = await chrome.storage.session.get<{ usedAt?: number }>('usedAt');
  const unusedFor = usedAt === undefined ? -1 : Date.now() - usedAt;
  if (unusedFor < 0) await markUsed();
  else if (unusedFor >= (await lockAfterMinutes()) * MINUTE_MS) await vault.lock();
}
