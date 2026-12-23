import type { FromOverlay, MenuKey, ToOverlay } from '../content/overlay.ts';
import type { Outcome, VaultChanged } from '../shared/messages.ts';
import { field, form, h } from './elements.ts';
import { Guard } from './guard.ts';

export type OverlayPage = { ticket: string; root: HTMLElement; guard: Guard; close(): void; takeFocus(): void; onKey(act: (key: MenuKey) => void): void };

/** Joins this page to the content script that opened it. A page that frames it by itself has no ticket and gets nothing. */
export async function joinOverlay(): Promise<OverlayPage> {
  const ticket = location.hash.slice(1);
  const root = document.querySelector('main') ?? document.body;
  const guard = new Guard(root);
  const { promise, resolve } = Promise.withResolvers<MessagePort>();
  window.addEventListener('message', ({ data, ports: [port] }: MessageEvent<unknown>) => {
    if (ticket && data === ticket && port) resolve(port);
  });
  const port = await promise;
  const send = (message: FromOverlay): void => port.postMessage(message);
  let onKey: (key: MenuKey) => void = () => undefined;
  port.onmessage = ({ data }: MessageEvent<ToOverlay>) => {
    if (data.kind === 'moved') guard.moved();
    if (data.kind === 'key') onKey(data.key);
  };
  new ResizeObserver(() => send({ kind: 'height', height: Math.ceil(root.getBoundingClientRect().height) })).observe(root);
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') send({ kind: 'close' });
  });
  return { ticket, root, guard, close: () => send({ kind: 'close' }), takeFocus: () => send({ kind: 'take_focus' }), onKey: (act) => (onKey = act) };
}

export function whenVaultChanges(act: () => void): void {
  chrome.runtime.onMessage.addListener((message: VaultChanged) => {
    if (message.kind === 'vault_changed') act();
  });
}

/** Asks for the master password before an item that wants it, and stays open while it is wrong. */
export function showPasswordQuestion(page: OverlayPage, name: string, action: string, attempt: (masterPassword: string) => Promise<Outcome>): void {
  const { row, input } = field('Master password', { type: 'password' });
  const question = form([row], action, async (event) => {
    if (!(await page.guard.allows(event))) return;
    const outcome = await attempt(input.value);
    if (!outcome.done) throw new Error(outcome.problem.message);
  });
  page.root.replaceChildren(h('div', { class: 'panel' }, h('h1', {}, `Confirm it's you to use ${name}`), question));
  page.takeFocus();
  input.focus();
}
