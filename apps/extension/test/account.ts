import { Bridge } from '../src/bridge.ts';

type Seed = { name: string; username: string; password: string; address: string; asksPassword?: boolean };
type Stored = { id: string; name: string; username: string };

/** The test account seen from a second device: it puts items on the server, reads what the extension saved, and removes them. */
export class TestAccount {
  readonly #server: string;
  readonly #core: Bridge;
  readonly #password: string;
  readonly #access: string;

  private constructor(server: string, core: Bridge, password: string, access: string) {
    this.#server = server;
    this.#core = core;
    this.#password = password;
    this.#access = access;
  }

  static async open(wasm: string, server: string, email: string, password: string): Promise<TestAccount> {
    const core = await Bridge.open(await WebAssembly.compile(await Bun.file(wasm).arrayBuffer()), { platform: 'chrome', name: 'Ext test', id: 'c0ffee00-1111-4222-8333-44445555ec57' }, async () => undefined);
    let access = '';
    await withRequests((request) => {
      access = new Headers(request.headers).get('authorization') ?? access;
      return request;
    }, () => core.run({ do: 'sign_in', server, email, password }));
    return new TestAccount(server, core, password, access);
  }

  async add({ name, username, password, address, asksPassword = false }: Seed): Promise<void> {
    const command = { do: 'save_login' as const, name, username, password, address };
    await withRequests((request) => (request.method === 'POST' ? { ...request, body: JSON.stringify({ ...JSON.parse(String(request.body)), reprompt: asksPassword ? 1 : 0 }) } : request), () => this.#core.run(command));
  }

  async find(text: string): Promise<Stored[]> {
    await this.#core.run({ do: 'sync' });
    return (await this.#core.run({ do: 'search', text })).logins;
  }

  async passwordOf(id: string): Promise<string> {
    return (await this.#core.run({ do: 'fill', id, address: '', top: '', chosen: true, master_password: this.#password })).password;
  }

  async remove(items: Stored[]): Promise<void> {
    for (const { id } of items) {
      const response = await fetch(`${this.#server}/api/ciphers/${id}`, { method: 'DELETE', headers: { authorization: this.#access } });
      if (!response.ok) throw new Error(`The server kept ${id}: ${response.status}`);
    }
  }
}

/** Shows each request the core makes to `change` while `work` runs. */
async function withRequests(change: (request: RequestInit) => RequestInit, work: () => Promise<unknown>): Promise<void> {
  const send = globalThis.fetch;
  globalThis.fetch = Object.assign((url: string | URL | Request, request: RequestInit = {}) => send(url, change(request)), send);
  try {
    await work();
  } finally {
    globalThis.fetch = send;
  }
}
