import { Bridge, CommandFailed } from '../bridge.ts';
import type { Commands } from '../commands.ts';
import { accountFromApp, keyFromApp } from './app.ts';

const HOUR_MS = 60 * 60_000;

const core = fetch(chrome.runtime.getURL('warden.wasm')).then(async (file) => WebAssembly.compile(await file.arrayBuffer()));

async function deviceId(): Promise<string> {
  const { device } = await chrome.storage.local.get<{ device?: string }>('device');
  if (device) return device;
  const made = crypto.randomUUID();
  await chrome.storage.local.set({ device: made });
  return made;
}

async function openBridge(): Promise<Bridge> {
  const device = { platform: 'chrome', name: 'Chrome', id: await deviceId() };
  return Bridge.open(await core, device, (account) => chrome.storage.local.set({ account }));
}

export class Vault {
  #bridge: Bridge;
  readonly #changed: () => Promise<void>;
  #opening: Promise<void> | undefined;
  #connecting: AbortController | undefined;
  #connectionProblem: string | undefined;

  private constructor(bridge: Bridge, changed: () => Promise<void>) {
    this.#bridge = bridge;
    this.#changed = changed;
  }

  static async restore(changed: () => Promise<void>): Promise<Vault> {
    await Promise.all([chrome.storage.local, chrome.storage.session].map((area) => area.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })));
    const vault = new Vault(await openBridge(), changed);
    try {
      if (!(await vault.#loadSaved())) return vault;
      const { key } = await chrome.storage.session.get<{ key?: string }>('key');
      if (key) {
        await vault.#bridge.run({ do: 'unlock_with_key', key });
        await vault.#keepLink();
      }
    } catch (problem) {
      if (!(problem instanceof CommandFailed)) throw problem;
    }
    return vault;
  }

  async #loadSaved(): Promise<boolean> {
    const { account } = await chrome.storage.local.get<{ account?: string }>('account');
    if (account) await this.run({ do: 'load', account });
    return account !== undefined;
  }

  run<Name extends keyof Commands>(command: { do: Name } & Commands[Name][0]): Promise<Commands[Name][1]> {
    return this.#bridge.run(command);
  }

  async isUnlocked(): Promise<boolean> {
    return (await this.run({ do: 'status' })).unlocked;
  }

  async signIn(entered: Commands['sign_in'][0]): Promise<Commands['sign_in'][1]> {
    const reply = await this.run({ do: 'sign_in', ...entered });
    if ('done' in reply) await this.#opened();
    return reply;
  }

  async unlock(password: string): Promise<void> {
    await this.run({ do: 'unlock', password });
    await this.#opened();
  }

  /** Opens a locked vault while the Warden app on this computer is open, unless the person wants to type the password. */
  openWithApp(): Promise<void> {
    this.#opening ??= this.#openWithApp().finally(() => {
      this.#opening = undefined;
    });
    return this.#opening;
  }

  async #openWithApp(): Promise<void> {
    if (await this.isUnlocked()) return;
    const { link, asksForPassword } = await chrome.storage.local.get<{ link?: string; asksForPassword?: boolean }>(['link', 'asksForPassword']);
    if (!link || asksForPassword) return;
    const key = await keyFromApp(link);
    if (!key) return;
    try {
      await this.run({ do: 'unlock_with_key', key });
    } catch (problem) {
      if (problem instanceof CommandFailed) return;
      throw problem;
    }
    await chrome.storage.session.set({ toldAppAt: Date.now() });
    await this.#opened();
  }

  get isConnecting(): boolean {
    return this.#connecting !== undefined;
  }

  get connectionProblem(): string | undefined {
    return this.#connectionProblem;
  }

  async connectToApp(): Promise<boolean> {
    if (this.#connecting) return false;
    const connecting = new AbortController();
    this.#connecting = connecting;
    this.#connectionProblem = undefined;
    try {
      await this.#takeAccount(await accountFromApp(connecting.signal), connecting.signal);
      return true;
    } catch (problem) {
      if (!connecting.signal.aborted) this.#connectionProblem = problem instanceof Error ? problem.message : 'Something went wrong.';
      return false;
    } finally {
      this.#connecting = undefined;
      await this.#changed();
    }
  }

  stopConnecting(): void {
    this.#connecting?.abort();
  }

  /** The app's account comes without items, so it counts only once they are read from the server. */
  async #takeAccount({ account, key }: { account: string; key: string }, cancelled: AbortSignal): Promise<void> {
    const { account: before } = await chrome.storage.local.get<{ account?: string }>('account');
    const own = await this.run({ do: 'status' });
    try {
      await this.run({ do: 'load', account });
      const offered = await this.run({ do: 'status' });
      if (own.signed_in && (own.server !== offered.server || own.email?.toLowerCase() !== offered.email?.toLowerCase())) throw new Error(`The Warden app is signed in as ${offered.email}. Sign out here first to use that account.`);
      await this.run({ do: 'unlock_with_key', key });
      await this.run({ do: 'sync' });
      cancelled.throwIfAborted();
    } catch (problem) {
      await this.run({ do: 'lock' });
      await (before ? chrome.storage.local.set({ account: before }) : chrome.storage.local.remove('account'));
      this.#bridge = await openBridge();
      await this.#loadSaved();
      throw problem;
    }
    await chrome.storage.session.set({ toldAppAt: Date.now() });
    await this.#opened();
  }

  /** Using Chrome keeps the app open too. Once an hour is enough for its two days. */
  async tellAppOfUse(): Promise<void> {
    const { toldAppAt = 0 } = await chrome.storage.session.get<{ toldAppAt?: number }>('toldAppAt');
    const { link } = await chrome.storage.local.get<{ link?: string }>('link');
    if (!link || !(await this.isUnlocked()) || Math.abs(Date.now() - toldAppAt) < HOUR_MS) return;
    await chrome.storage.session.set({ toldAppAt: Date.now() });
    await keyFromApp(link);
  }

  async #keepLink(): Promise<void> {
    await chrome.storage.local.set({ link: (await this.run({ do: 'browser_link' })).link });
  }

  async #opened(): Promise<void> {
    this.#connectionProblem = undefined;
    await chrome.storage.session.set({ key: (await this.run({ do: 'key' })).key });
    await chrome.storage.local.set({ asksForPassword: false });
    await this.#keepLink();
    await this.#changed();
  }

  async lock({ asksForPassword }: { asksForPassword: boolean }): Promise<void> {
    await this.run({ do: 'lock' });
    await chrome.storage.local.set({ asksForPassword });
    const { copied } = await chrome.storage.session.get<{ copied?: string }>('copied');
    await chrome.storage.session.clear();
    if (copied) await chrome.storage.session.set({ copied });
    await this.#changed();
  }

  async signOut(): Promise<void> {
    await this.run({ do: 'lock' });
    this.#bridge = await openBridge();
    await chrome.storage.local.remove(['account', 'link']);
    await this.lock({ asksForPassword: true });
  }

  /** Keeps working with the copy it has when the server cannot be reached. */
  async sync(): Promise<void> {
    if (!(await this.isUnlocked())) return;
    try {
      await this.run({ do: 'sync' });
      await this.#changed();
    } catch (problem) {
      if (!(problem instanceof CommandFailed)) throw problem;
      console.warn(`Warden could not sync: ${problem.message}`);
    }
  }
}
