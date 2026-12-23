import { closestAcrossShadows } from './dom.ts';
import { makeShell } from './shell.ts';

export type OverlayPage = 'menu' | 'save' | 'passkey';
export type MenuKey = 'up' | 'down' | 'choose';
export type ToOverlay = { kind: 'moved' } | { kind: 'key'; key: MenuKey } | { kind: 'focus' };
export type FromOverlay = { kind: 'height'; height: number } | { kind: 'close' } | { kind: 'take_focus' };

const EDGE = 8;
const WIDTH = { menu: 320, save: 340, passkey: 340 };

const STYLE = `
  :host { all: initial !important; position: fixed !important; inset: auto !important; margin: 0 !important; padding: 0 !important; border: 0 !important; background: none !important; overflow: visible !important; opacity: 1 !important; filter: none !important; transform: none !important; clip-path: none !important; mask: none !important; mix-blend-mode: normal !important; visibility: visible !important; pointer-events: auto !important; }
  :host(:popover-open) { display: block !important; }
  iframe { color-scheme: light dark; background-clip: padding-box !important; display: block; box-sizing: border-box; border: 1px solid rgb(0 0 0 / 0.14); border-radius: 10px; background: Canvas; box-shadow: 0 8px 28px rgb(20 10 35 / 0.2), 0 1px 3px rgb(20 10 35 / 0.12); }
  @media (prefers-color-scheme: dark) { iframe { border-color: rgb(255 255 255 / 0.16); box-shadow: 0 8px 28px rgb(0 0 0 / 0.55); } }
`;

/** Pages can make everything outside their open dialog inert, so what belongs to a field in it has to live in it. */
export const layerFor = (field: Element | null): Element => (field && closestAcrossShadows(field, (element) => element.matches('dialog:modal'))) ?? document.documentElement;

export type Overlay = { readonly ticket: string; readonly page: OverlayPage; readonly host: HTMLElement; send(message: ToOverlay): void; close(): void };

type Wanted = { page: OverlayPage; ticket: string; anchor: HTMLInputElement | null; onClose: () => void };

/** One of Warden's own pages in an iframe the web page cannot reach, above everything else the page shows. */
export function openOverlay({ page, ticket, anchor, onClose }: Wanted): Overlay {
  const { host, shadow, moveTo } = makeShell(STYLE);
  host.popover = 'manual';
  const frame = document.createElement('iframe');
  frame.allow = 'clipboard-write';
  frame.src = `${chrome.runtime.getURL(`${page}.html`)}#${ticket}`;
  frame.title = 'Warden';
  shadow.append(frame);

  const channel = new MessageChannel();
  let height = 0;
  let hasContent = false;
  let isOpen = true;
  let watching = 0;

  const send = (message: ToOverlay): void => channel.port1.postMessage(message);

  const place = (): void => {
    const width = Math.min(WIDTH[page], innerWidth - 2 * EDGE);
    const shown = Math.min(height, innerHeight - 2 * EDGE);
    const { left, top } = anchor ? besideField(anchor.getBoundingClientRect(), width, shown) : { left: innerWidth - width - 2 * EDGE, top: 2 * EDGE };
    frame.style.width = `${width}px`;
    frame.style.height = `${shown}px`;
    frame.style.opacity = hasContent ? '1' : '0';
    if (moveTo(left, top)) send({ kind: 'moved' });
  };

  const follow = (): void => {
    if (!host.isConnected || !host.matches(':popover-open') || (anchor && !anchor.isConnected)) return close();
    place();
    watching = requestAnimationFrame(follow);
  };

  const close = (): void => {
    if (!isOpen) return;
    isOpen = false;
    cancelAnimationFrame(watching);
    channel.port1.close();
    host.remove();
    onClose();
  };

  channel.port1.onmessage = ({ data }: MessageEvent<FromOverlay>) => {
    if (data.kind === 'close') return close();
    if (data.kind === 'take_focus') return frame.focus();
    hasContent = data.height > 0;
    height = data.height + 2;
    place();
  };
  frame.addEventListener('load', () => frame.contentWindow?.postMessage(ticket, '*', [channel.port2]), { once: true });

  layerFor(anchor).append(host);
  host.showPopover();
  follow();
  return { ticket, page, host, send, close };
}

function besideField(field: DOMRect, width: number, height: number): { left: number; top: number } {
  const left = Math.max(EDGE, Math.min(field.left, innerWidth - width - EDGE));
  const below = field.bottom + 4;
  if (below + height <= innerHeight - EDGE) return { left, top: below };
  const above = field.top - 4 - height;
  return { left, top: above >= EDGE ? above : Math.max(EDGE, innerHeight - height - EDGE) };
}
