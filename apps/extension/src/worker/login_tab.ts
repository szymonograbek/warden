import { loginPage, type FillValues, type LoginPage, type ToContent } from '../shared/messages.ts';
import { listOf, optional, record, text, textsByName } from '../shared/parse.ts';
import { judge, type Secret, type Sending } from './stand_in.ts';

const OWN_PAGE = 'icons/unlocked-128.png';
const OPEN_WITHIN_MS = 5000;

const paused = record({
  requestId: text,
  networkId: optional(text),
  request: record({ url: text, method: text, headers: textsByName, postDataEntries: optional(listOf(record({ bytes: optional(text) }))) }),
});
const started = record({ requestId: text, type: optional(text), request: record({ method: text }) });
const ended = record({ requestId: text });
const navigated = record({ errorText: optional(text) });

export type Delivery = 'waiting' | 'sent' | 'answered' | 'blocked';
export type Glance = { page: LoginPage | null; isLoading: boolean };

function bodyOf(entries: { bytes: string | undefined }[] | undefined): string | null {
  const parts = entries?.map(({ bytes }) => bytes) ?? [];
  if (parts.length === 0) return null;
  return parts.every((part) => part !== undefined) ? parts.map(atob).join('') : null;
}

const headerOf = (headers: Record<string, string>, name: string): string => Object.entries(headers).find(([key]) => key.toLowerCase() === name)?.[1] ?? '';

export class LoginTab {
  readonly id: number;
  readonly #lost = new AbortController();
  readonly #unanswered = new Set<string>();
  #secret: Secret | null = null;
  #carrier: string | undefined;
  #delivery: Delivery = 'waiting';

  private constructor(id: number) {
    this.id = id;
  }

  /**
   * Chrome puts the debugger that attached first closest to the network, where it sees what later ones change.
   * It lets no other extension debug a page of Warden's, so Warden attaches on one before it opens the site.
   */
  static async open(): Promise<LoginTab> {
    const { id } = await chrome.tabs.create({ url: OWN_PAGE });
    if (id === undefined) throw new Error('Chrome opened no tab');
    const tab = new LoginTab(id);
    await tab.#opened();
    chrome.debugger.onEvent.addListener(tab.#heard);
    chrome.debugger.onDetach.addListener(tab.#detached);
    try {
      await chrome.debugger.attach({ tabId: id }, '1.3');
      await tab.#command('Network.enable');
      await tab.#command('Network.setBypassServiceWorker', { bypass: true });
    } catch (problem) {
      await tab.close();
      throw problem;
    }
    return tab;
  }

  async #opened(): Promise<void> {
    const giveUpAt = Date.now() + OPEN_WITHIN_MS;
    while (Date.now() < giveUpAt) {
      const { url, status } = await chrome.tabs.get(this.id);
      if (status === 'complete' && url === chrome.runtime.getURL(OWN_PAGE)) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error('The tab did not open');
  }

  get lost(): AbortSignal {
    return this.#lost.signal;
  }

  get delivery(): Delivery {
    return this.#delivery;
  }

  get isWaitingForSite(): boolean {
    return this.#unanswered.size > 0;
  }

  async navigate(url: string): Promise<void> {
    const { errorText } = navigated(await this.#command('Page.navigate', { url }));
    if (errorText) throw new Error('The page did not open');
  }

  async look(): Promise<Glance> {
    const [tab, page] = await Promise.all([chrome.tabs.get(this.id), this.#ask({ kind: 'look_at_login' }).then(loginPage).catch(() => null)]);
    return { page, isLoading: tab.status !== 'complete' };
  }

  async fill(site: string, values: FillValues): Promise<boolean> {
    return (await this.#ask({ kind: 'fill_login', site, values })) === true;
  }

  async pressEnter(): Promise<void> {
    this.#unanswered.clear();
    const key = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 };
    await this.#command('Input.dispatchKeyEvent', { type: 'keyDown', text: '\r', ...key });
    await this.#command('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
  }

  async swapInto(secret: Secret): Promise<void> {
    this.#secret = secret;
    await this.#command('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
  }

  async address(): Promise<string> {
    const { url } = await chrome.tabs.get(this.id);
    if (!url || !/^https?:/.test(url)) return '';
    const { origin, pathname } = new URL(url);
    return `${origin}${pathname}`;
  }

  /** Chrome repeats the body on a 307 or 308. Nothing would stop that once Warden detaches, so an unanswered request is cancelled with its page. */
  async close(): Promise<void> {
    if (this.#delivery === 'sent') await this.navigate('about:blank').catch(() => chrome.tabs.update(this.id, { url: 'about:blank' })).catch(() => undefined);
    chrome.debugger.onEvent.removeListener(this.#heard);
    chrome.debugger.onDetach.removeListener(this.#detached);
    this.#secret = null;
    await chrome.debugger.detach({ tabId: this.id }).catch(() => undefined);
  }

  #ask(message: ToContent): Promise<unknown> {
    return chrome.tabs.sendMessage(this.id, message, { frameId: 0 });
  }

  #command(method: string, parameters: object = {}): Promise<object | undefined> {
    return chrome.debugger.sendCommand({ tabId: this.id }, method, parameters);
  }

  readonly #detached = ({ tabId }: chrome.debugger.Debuggee): void => {
    if (tabId === this.id) this.#lost.abort();
  };

  readonly #heard = ({ tabId }: chrome.debugger.DebuggerSession, method: string, parameters?: object): void => {
    if (tabId !== this.id) return;
    switch (method) {
      case 'Fetch.requestPaused':
        void this.#resolve(parameters);
        return;
      case 'Network.requestWillBeSent': {
        const { requestId, type, request } = started(parameters);
        if (request.method !== 'GET' && ['Document', 'XHR', 'Fetch'].includes(type ?? '')) this.#unanswered.add(requestId);
        return;
      }
      case 'Network.responseReceived':
      case 'Network.loadingFailed': {
        const { requestId } = ended(parameters);
        this.#unanswered.delete(requestId);
        if (requestId === this.#carrier && this.#delivery === 'sent') this.#delivery = 'answered';
      }
    }
  };

  async #resolve(parameters: unknown): Promise<void> {
    const { requestId, networkId, request } = paused(parameters);
    const sending: Sending = {
      url: request.url,
      method: request.method,
      contentType: headerOf(request.headers, 'content-type'),
      body: bodyOf(request.postDataEntries),
      repeatsPassword: networkId !== undefined && networkId === this.#carrier,
    };
    const verdict = this.#secret && networkId ? judge(sending, this.#secret, this.#delivery !== 'waiting') : { kind: 'pass' as const };
    switch (verdict.kind) {
      case 'pass':
        return this.#settle('Fetch.continueRequest', { requestId });
      case 'block':
        this.#delivery = 'blocked';
        return this.#settle('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
      case 'swap':
        this.#carrier = networkId;
        this.#delivery = 'sent';
        return this.#settle('Fetch.continueRequest', { requestId, postData: btoa(verdict.body) });
      default:
        verdict satisfies never;
    }
  }

  async #settle(method: string, parameters: object): Promise<void> {
    await this.#command(method, parameters).catch(() => undefined);
  }
}
