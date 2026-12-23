import type { ClearClipboard } from '../shared/messages.ts';

export const CLIPBOARD_ALARM = 'clear clipboard';

export async function clearClipboardLater(digest: string): Promise<void> {
  await chrome.storage.session.set({ copied: digest });
  await chrome.alarms.create(CLIPBOARD_ALARM, { delayInMinutes: 1 });
}

/** Workers have no clipboard, so a hidden page empties it if it still holds what Warden copied. */
export async function clearClipboard(): Promise<void> {
  const { copied } = await chrome.storage.session.get<{ copied?: string }>('copied');
  if (!copied) return;
  await chrome.storage.session.remove('copied');
  await chrome.offscreen.createDocument({ url: 'clipboard.html', reasons: ['CLIPBOARD'], justification: 'Removes a copied password from the clipboard after a minute.' });
  try {
    const message: ClearClipboard = { kind: 'clear_clipboard', digest: copied };
    await chrome.runtime.sendMessage(message);
  } finally {
    await chrome.offscreen.closeDocument();
  }
}
