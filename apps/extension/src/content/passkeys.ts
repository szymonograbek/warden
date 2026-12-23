import { PASSKEY_CALL, askFromContent, type PasskeyAnswer, type PasskeyCall, type PasskeyGet } from '../shared/messages.ts';
import { openOverlay, type Overlay } from './overlay.ts';

const isAloneOnItsOrigin = (): boolean => [...location.ancestorOrigins].every((origin) => origin === location.origin);

/** Carries passkey requests from the page to the vault. The page only ever gets answers to its own requests. */
export class PasskeyRelay {
  #inMenu: { request: PasskeyGet; port: MessagePort } | null = null;
  #open: { overlay: Overlay; port: MessagePort } | null = null;

  constructor() {
    window.addEventListener('message', (event: MessageEvent<unknown>) => {
      const [port] = event.ports;
      if (event.source !== window || !port || !isCall(event.data)) return;
      event.stopImmediatePropagation();
      void this.#take(event.data.call, port);
    }, { capture: true });
  }

  readonly requestForMenu = (): PasskeyGet | null => this.#inMenu?.request ?? null;

  answer(ticket: string, menuTicket: string | null, answer: PasskeyAnswer): void {
    if (this.#open?.overlay.ticket === ticket) return this.#finish(answer);
    if (ticket !== menuTicket) return;
    this.#inMenu?.port.postMessage(answer);
    this.#inMenu = null;
  }

  #finish(answer: PasskeyAnswer): void {
    const open = this.#open;
    if (!open) return;
    this.#open = null;
    open.port.postMessage(answer);
    open.overlay.close();
  }

  async #take(call: PasskeyCall, port: MessagePort): Promise<void> {
    if (call.kind === 'available') return port.postMessage(await askFromContent('passkey_available', {}).catch(() => false));
    if (!isAloneOnItsOrigin()) return port.postMessage({ kind: 'use_browser' });
    if (call.kind === 'get_in_menu') {
      const waiting = { request: call.request, port };
      this.#inMenu = waiting;
      port.onmessage = () => {
        if (this.#inMenu === waiting) this.#inMenu = null;
      };
      return;
    }
    this.#finish({ kind: 'use_browser' });
    let isCancelled = false;
    port.onmessage = () => {
      isCancelled = true;
      if (this.#open?.port === port) this.#finish({ kind: 'use_browser' });
    };
    const asked = call.kind === 'get' ? askFromContent('passkey_get', call.request) : askFromContent('passkey_create', call.request);
    const opened = await asked.catch(() => null);
    if (isCancelled) return;
    if (!opened) return port.postMessage({ kind: 'use_browser' });
    const overlay = openOverlay({ page: 'passkey', ticket: opened.ticket, anchor: null, onClose: () => {
      this.#finish({ kind: 'use_browser' });
      void askFromContent('close', { ticket: opened.ticket }).catch(() => null);
    } });
    this.#open = { overlay, port };
  }
}

function isCall(data: unknown): data is { kind: typeof PASSKEY_CALL; call: PasskeyCall } {
  return typeof data === 'object' && data !== null && 'kind' in data && data.kind === PASSKEY_CALL && 'call' in data;
}
