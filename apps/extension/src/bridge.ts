// Runs the Blood vault core, compiled to WebAssembly, behind a typed command interface.

export type Problem = { error: string; message: string };
type Outgoing = { ticket: number; method: string; url: string; headers: Record<string, string>; body?: string };
type Reply = Record<string, unknown> & Partial<Problem> & { send?: Outgoing; save?: string; then?: Reply };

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
    let memory: WebAssembly.Memory;
    const instance = await WebAssembly.instantiate(module, {
      env: {
        getentropy(pointer: number, length: number): number {
          crypto.getRandomValues(new Uint8Array(memory.buffer, pointer, length));
          return 0;
        },
      },
    });
    const exports = instance.exports as unknown as Exports;
    memory = exports.memory;
    exports.__wasm_call_ctors?.();
    const parts = [device.platform, device.name, device.id].map((text) => encoder.encode(text));
    const handle = withBuffers(exports, parts, ([a, b, c]) => exports.warden_open(a, parts[0].length, b, parts[1].length, c, parts[2].length));
    if (handle === 0n) throw new Error(`The vault core does not know the platform ${device.platform}`);
    return new Bridge(exports, handle, save);
  }

  /** Runs a command to its end, making the network requests it asks for. */
  async run<Result = Record<string, unknown>>(command: { do: string } & Record<string, unknown>): Promise<Result> {
    let reply = this.#call(command);
    while (reply.send) reply = this.#call({ do: 'reply', ...(await exchange(reply.send)) });
    if (reply.save) await this.#save(reply.save);
    if (reply.then) await this.#finish(reply.then);
    return reply as Result;
  }

  async #finish(pending: Reply): Promise<void> {
    let reply = checked(pending);
    while (reply.send) reply = this.#call({ do: 'reply', ...(await exchange(reply.send)) });
    if (reply.save) await this.#save(reply.save);
  }

  #call(command: Record<string, unknown>): Reply {
    const request = encoder.encode(JSON.stringify(command));
    const length = withBuffers(this.#exports, [request], ([pointer]) => this.#exports.warden_call(this.#handle, BigInt(Date.now()), pointer, request.length)) >>> 0;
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

function checked(reply: Reply): Reply {
  if (reply.error) throw new CommandFailed(reply as Problem);
  return reply;
}

async function exchange(request: Outgoing): Promise<{ ticket: number; status: number; body: string }> {
  try {
    const response = await fetch(request.url, { method: request.method, headers: request.headers, body: request.body, credentials: 'omit', cache: 'no-store', redirect: 'error' });
    return { ticket: request.ticket, status: response.status, body: await response.text() };
  } catch {
    throw new CommandFailed({ error: 'offline', message: 'The server did not answer. Check the address and your connection.' });
  }
}

function withBuffers<Result>(exports: Exports, parts: Uint8Array[], use: (pointers: number[]) => Result): Result {
  const pointers = parts.map((part) => exports.blood_alloc(Math.max(part.length, 1), 16) >>> 0);
  try {
    parts.forEach((part, i) => new Uint8Array(exports.memory.buffer, pointers[i], part.length).set(part));
    return use(pointers);
  } finally {
    parts.forEach((part, i) => {
      new Uint8Array(exports.memory.buffer, pointers[i], part.length).fill(0);
      exports.blood_free(pointers[i], Math.max(part.length, 1));
    });
  }
}
