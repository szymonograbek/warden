import type { ToContent } from '../shared/messages.ts';
import type { Frame } from './frames.ts';

/** Reaches one document and never the page that replaced it. A document that is gone needs no answer. */
export async function tell(frame: Pick<Frame, 'tabId' | 'documentId'>, message: ToContent): Promise<void> {
  await chrome.tabs.sendMessage(frame.tabId, message, { documentId: frame.documentId }).catch(() => undefined);
}

export async function tellTab(tabId: number, message: ToContent): Promise<void> {
  await chrome.tabs.sendMessage(tabId, message).catch(() => undefined);
}

export async function tellTopPage(tabId: number, message: ToContent): Promise<void> {
  await chrome.tabs.sendMessage(tabId, message, { frameId: 0 }).catch(() => undefined);
}

export async function pageInFront(): Promise<{ tabId: number; address: string } | null> {
  const focused = await chrome.windows.getLastFocused({ populate: true, windowTypes: ['normal'] }).catch(() => null);
  const tab = focused?.tabs?.find((candidate) => candidate.active);
  if (tab?.id === undefined || !tab.url || !/^https?:\/\//.test(tab.url)) return null;
  return { tabId: tab.id, address: tab.url };
}

export async function openPopup(): Promise<void> {
  try {
    await chrome.action.openPopup();
  } catch {
    await chrome.windows.create({ url: 'popup.html', type: 'popup', width: 376, height: 600 });
  }
}
