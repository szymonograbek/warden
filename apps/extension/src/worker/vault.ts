import { Bridge, CommandFailed } from '../bridge.ts';
import type { Commands } from '../commands.ts';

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

/** The vault core, brought back to where it was when Chrome stopped this worker. */
export class Vault {
  #bridge: Bridge;
  readonly #changed: () => Promise<void>;

  private constructor(bridge: Bridge, changed: () => Promise<void>) {
    this.#bridge = bridge;
    this.#changed = changed;
  }

  static async restore(changed: () => Promise<void>): Promise<Vault> {
    await Promise.all([chrome.storage.local, chrome.storage.session].map((area) => area.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })));
    const vault = new Vault(await openBridge(), changed);
    const { account } = await chrome.storage.local.get<{ account?: string }>('account');
    if (!account) return vault;
    try {
      await vault.#bridge.run({ do: 'load', account });
      const { key } = await chrome.storage.session.get<{ key?: string }>('key');
      if (key) await vault.#bridge.run({ do: 'unlock_with_key', key });
    } catch (problem) {
      if (!(problem instanceof CommandFailed)) throw problem;
    }
    return vault;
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

  async #opened(): Promise<void> {
    await chrome.storage.session.set({ key: (await this.run({ do: 'key' })).key });
    await this.#changed();
  }

  async lock(): Promise<void> {
    await this.run({ do: 'lock' });
    const { copied } = await chrome.storage.session.get<{ copied?: string }>('copied');
    await chrome.storage.session.clear();
    if (copied) await chrome.storage.session.set({ copied });
    await this.#changed();
  }

  async signOut(): Promise<void> {
    await this.run({ do: 'lock' });
    this.#bridge = await openBridge();
    await chrome.storage.local.remove('account');
    await this.lock();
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
