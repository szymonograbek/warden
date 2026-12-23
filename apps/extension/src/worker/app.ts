import { optional, record, text } from '../shared/parse.ts';

const reply = record({ key: optional(text) });

/** The vault's key from the Warden app on this computer, while the app is open. Asking counts as using the app. */
export async function keyFromApp(link: string): Promise<string | undefined> {
  return reply(await chrome.runtime.sendNativeMessage('com.ograbek.warden', { link }).catch(() => ({}))).key;
}
