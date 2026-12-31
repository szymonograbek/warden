import { optional, record, text } from '../shared/parse.ts';

const HOST = 'com.ograbek.warden';
const parseReply = record({ key: optional(text), account: optional(text), problem: optional(text) });

type Question = { ask: 'hello' } | { ask: 'key'; link: string } | { ask: 'connect' } | { ask: 'fills' };

const answerTo = async (question: Question) => parseReply(await chrome.runtime.sendNativeMessage(HOST, question));

export const isAppInstalled = (): Promise<boolean> => answerTo({ ask: 'hello' }).then(() => true, () => false);

/** The vault's key from the Warden app on this computer, while the app is open. Asking counts as using the app. */
export const keyFromApp = (link: string): Promise<string | undefined> => answerTo({ ask: 'key', link }).then(({ key }) => key, () => undefined);

/** The app's account, once the person has agreed there. An open port keeps Chrome from stopping the worker meanwhile. */
export function accountFromApp(cancelled: AbortSignal): Promise<{ account: string; key: string }> {
  const { promise, resolve, reject } = Promise.withResolvers<{ account: string; key: string }>();
  const port = chrome.runtime.connectNative(HOST);
  port.onMessage.addListener((message: unknown) => {
    const { account, key, problem } = parseReply(message);
    if (account && key) resolve({ account, key });
    else reject(new Error(problem ?? 'The Warden app did not answer. Update it and try again.'));
  });
  port.onDisconnect.addListener(() => reject(new Error('The Warden app stopped before it answered. Try again.')));
  cancelled.addEventListener('abort', () => {
    port.disconnect();
    reject(cancelled.reason);
  });
  port.postMessage({ ask: 'connect' } satisfies Question);
  return promise;
}

/** Chrome keeps the worker running while this port is open. On a computer that isn't signed in for agents the program ends at once, which closes it. */
export function openFills(asked: (message: unknown) => void, closed: () => void): chrome.runtime.Port {
  const port = chrome.runtime.connectNative(HOST);
  port.onMessage.addListener(asked);
  port.onDisconnect.addListener(() => {
    void chrome.runtime.lastError;
    closed();
  });
  port.postMessage({ ask: 'fills' } satisfies Question);
  return port;
}
