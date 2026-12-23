import type { Vault } from './vault.ts';

const icons = (state: 'locked' | 'unlocked') => ({ 16: `icons/${state}-16.png`, 32: `icons/${state}-32.png`, 48: `icons/${state}-48.png` });

async function countLogins(vault: Vault, address: string): Promise<number> {
  if (!/^https?:\/\//.test(address) || !(await vault.isUnlocked())) return 0;
  return (await vault.run({ do: 'logins', address, top: address })).logins.length;
}

export async function showLoginCount(vault: Vault, tabId: number, address: string): Promise<void> {
  const count = await countLogins(vault, address);
  await chrome.action.setBadgeText({ tabId, text: count === 0 ? '' : String(count) }).catch(() => undefined);
}

export async function showVault(vault: Vault): Promise<void> {
  const isUnlocked = await vault.isUnlocked();
  await Promise.all([
    chrome.action.setIcon({ path: icons(isUnlocked ? 'unlocked' : 'locked') }),
    chrome.action.setTitle({ title: isUnlocked ? 'Warden' : 'Warden is locked' }),
    chrome.action.setBadgeBackgroundColor({ color: '#0a4a41' }),
    chrome.action.setBadgeTextColor({ color: '#ffffff' }),
  ]);
  const tabs = await chrome.tabs.query({});
  await Promise.all(tabs.map((tab) => (tab.id === undefined ? undefined : showLoginCount(vault, tab.id, tab.url ?? ''))));
}
