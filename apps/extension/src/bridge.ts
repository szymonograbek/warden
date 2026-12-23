import type { Commands } from './commands.ts';
import { count, optional, record, text, textsByName, type Parsed } from './shared/parse.ts';

export type Problem = { error: string; message: string };
const outgoing = record({ ticket: count, method: text, url: text, headers: textsByName, body: optional(text) });
type Outgoing = Parsed<typeof outgoing>;
const envelope = record({ error: optional(text), message: optional(text), send: optional(outgoing), save: optional(text), then: optional((value) => value) });
type Reply = Parsed<typeof envelope> & { result: unknown };

type Exports = {
  memory: WebAssembly.Memory;
  blood_alloc(size: number, align: number): number;
  blood_free(pointer: number, size: number): void;
  warden_open(platform: number, platformLength: number, name: number, nameLength: number, id: number, idLength: number): bigint;
  warden_call(handle: bigint, nowMs: bigint, request: number, requestLength: number): number;
  warden_reply(handle: bigint, out: number, outLength: number): number;
  __wasm_call_ctors?(): void;
};

export class CommandFailed extends Error {
  readonly code: string;
  constructor(problem: Problem) {
    super(problem.message);
    this.code = problem.error;
  }
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export class Bridge {
  readonly #exports: Exports;
  readonly #handle: bigint;
  readonly #save: (account: string) => Promise<void>;

  private constructor(exports: Exports, handle: bigint, save: (account: string) => Promise<void>) {
    this.#exports = exports;
    this.#handle = handle;
    this.#save = save;
  }

  static async open(module: WebAssembly.Module, device: { platform: string; name: string; id: string }, save: (account: string) => Promise<void>): Promise<Bridge> {
    const instance = await WebAssembly.instantiate(module, {
      env: {
        getentropy(pointer: number, length: number): number {
          crypto.getRandomValues(new Uint8Array(exports.memory.buffer, pointer, length));
          return 0;
        },
      },
    });
    const exports = instance.exports as unknown as Exports;
    exports.__wasm_call_ctors?.();
    const parts = [encoder.encode(device.platform), encoder.encode(device.name), encoder.encode(device.id)] as const;
    const handle = withBuffers(exports, parts, ([platform, name, id]) => exports.warden_open(...platform, ...name, ...id));
    if (handle === 0n) throw new Error(`The vault core does not know the platform ${device.platform}`);
    return new Bridge(exports, handle, save);
  }

  async run<Name extends keyof Commands>(command: { do: Name } & Commands[Name][0]): Promise<Commands[Name][1]> {
    let reply = this.#call(command);
    while (reply.send) reply = this.#call({ do: 'reply', ...(await exchange(reply.send)) });
    if (reply.save) await this.#save(reply.save);
    if (reply.then) await this.#finish(reply.then);
    return reply.result as Commands[Name][1];
  }

  async #finish(pending: unknown): Promise<void> {
    let reply = checked(pending);
    while (reply.send) reply = this.#call({ do: 'reply', ...(await exchange(reply.send)) });
    if (reply.save) await this.#save(reply.save);
  }

  #call(command: Record<string, unknown>): Reply {
    const request = encoder.encode(JSON.stringify(command));
    const length = withBuffers(this.#exports, [request], ([text]) => this.#exports.warden_call(this.#handle, BigInt(Date.now()), ...text)) >>> 0;
    const pointer = this.#exports.blood_alloc(length, 16) >>> 0;
    try {
      this.#exports.warden_reply(this.#handle, pointer, length);
      const view = new Uint8Array(this.#exports.memory.buffer, pointer, length);
      const text = decoder.decode(view);
      view.fill(0);
      return checked(JSON.parse(text));
    } finally {
      this.#exports.blood_free(pointer, length);
    }
  }
}

function checked(result: unknown): Reply {
  const reply = envelope(result);
  if (reply.error) throw new CommandFailed({ error: reply.error, message: reply.message ?? '' });
  return { ...reply, result };
}

async function exchange(request: Outgoing): Promise<{ ticket: number; status: number; body: string }> {
  try {
    const response = await fetch(request.url, { method: request.method, headers: request.headers, body: request.body ?? null, credentials: 'omit', cache: 'no-store', redirect: 'error' });
    return { ticket: request.ticket, status: response.status, body: await response.text() };
  } catch {
    throw new CommandFailed({ error: 'offline', message: 'The server did not answer. Check the address and your connection.' });
  }
}

type Buffer = [pointer: number, length: number];

function withBuffers<const Parts extends readonly Uint8Array[], Result>(exports: Exports, parts: Parts, use: (buffers: { [Index in keyof Parts]: Buffer }) => Result): Result {
  const buffers = parts.map((part): Buffer => {
    const pointer = exports.blood_alloc(Math.max(part.length, 1), 16) >>> 0;
    new Uint8Array(exports.memory.buffer, pointer, part.length).set(part);
    return [pointer, part.length];
  });
  try {
    return use(buffers as { [Index in keyof Parts]: Buffer });
  } finally {
    for (const [pointer, length] of buffers) {
      new Uint8Array(exports.memory.buffer, pointer, length).fill(0);
      exports.blood_free(pointer, Math.max(length, 1));
    }
  }
}
