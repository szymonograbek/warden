import type { Vault } from './vault.ts';

export async function offerToSaveInOnePlace(vault: Vault): Promise<void> {
  const { signed_in: savesInWarden } = await vault.run({ do: 'status' });
  const browserOffers = chrome.privacy.services.passwordSavingEnabled;
  if (savesInWarden) await browserOffers.set({ value: false });
  else await browserOffers.clear({});
}
