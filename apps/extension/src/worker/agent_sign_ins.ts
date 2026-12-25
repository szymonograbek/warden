import { openSignIns } from './app.ts';
import { signIn, signInRequest, type SignInRequest } from './sign_in.ts';

export class AgentSignIns {
  readonly #seen = new Set<string>();
  #port: chrome.runtime.Port | null = null;
  #last: Promise<void> = Promise.resolve();

  listen(): void {
    if (this.#port) return;
    const port = openSignIns((message) => this.#asked(port, signInRequest(message)), () => {
      this.#port = null;
    });
    this.#port = port;
  }

  #asked(port: chrome.runtime.Port, request: SignInRequest): void {
    if (this.#seen.has(request.id)) return;
    this.#seen.add(request.id);
    this.#last = this.#last.then(async () => {
      const answer = await signIn(request);
      if (this.#port === port) port.postMessage(answer);
    });
  }
}
