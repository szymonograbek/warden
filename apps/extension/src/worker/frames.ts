/** Where a content script's message came from, by the browser's account of it. */
export type Frame = { tabId: number; frameId: number; documentId: string; address: string; origin: string; top: string };

export function frameOf(sender: chrome.runtime.MessageSender): Frame | null {
  const { tab, frameId, documentId, url: address, origin } = sender;
  if (tab?.id === undefined || frameId === undefined || !documentId || !address || !origin) return null;
  if (!/^https?:\/\//.test(address) || new URL(address).origin !== origin) return null;
  const top = frameId === 0 ? address : tab.url;
  if (!top) return null;
  return { tabId: tab.id, frameId, documentId, address, origin, top };
}

export const sharesOriginWithTop = (frame: Frame): boolean => new URL(frame.top).origin === frame.origin;

export const siteName = (address: string): string => new URL(address).host;

const own = new URL(chrome.runtime.getURL('')).origin;

export type OwnPage = 'popup' | 'overlay';

export function ownPage(sender: chrome.runtime.MessageSender): OwnPage | null {
  if (sender.id !== chrome.runtime.id || !sender.url?.startsWith('chrome-extension://')) return null;
  const page = new URL(sender.url);
  if (page.origin === own && page.pathname === '/popup.html') return 'popup';
  if (['/menu.html', '/save.html', '/passkey.html'].includes(page.pathname)) return 'overlay';
  return null;
}
