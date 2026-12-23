import type { LoginSummary } from '../commands.ts';
import { ask, type PasskeyChoice, type PasskeyState } from '../shared/messages.ts';
import { button, h, iconTile, labels, monogram, problemLine } from './elements.ts';
import { joinOverlay, showPasswordQuestion, whenVaultChanges } from './overlay-page.ts';

const page = await joinOverlay();
const problem = problemLine();

async function choose(event: Event, choice: PasskeyChoice, guardedName: string | null = null): Promise<void> {
  if (!(await page.guard.allows(event))) return;
  if (guardedName !== null) {
    return showPasswordQuestion(page, guardedName, 'Continue', (masterPassword) => ask('passkey_choose', { ticket: page.ticket, choice, masterPassword }));
  }
  const outcome = await ask('passkey_choose', { ticket: page.ticket, choice });
  problem.textContent = outcome.done ? '' : outcome.problem.message;
}

function row(tile: HTMLElement, title: string, detail: string, choice: PasskeyChoice, guardedName: string | null): HTMLElement {
  const element = h('button', { class: 'row', type: 'button' }, tile, labels(title, detail));
  element.addEventListener('click', (event) => void choose(event, choice, guardedName));
  return element;
}

const anotherDevice = (): HTMLElement => button('plain', 'Use another device', (event) => void choose(event, { kind: 'use_browser' }));

const heading = (title: string, site: string): HTMLElement => h('div', { class: 'heading' }, iconTile('passkey'), h('div', {}, h('h1', {}, title), h('p', { class: 'note' }, site)));

function sameAccountFirst(logins: LoginSummary[], username: string): LoginSummary[] {
  const isSame = (login: LoginSummary): number => Number(login.username.toLowerCase() === username.toLowerCase());
  return logins.toSorted((a, b) => isSame(b) - isSame(a));
}

function content(state: PasskeyState): HTMLElement[] {
  switch (state.kind) {
    case 'locked':
      return [
        heading(state.ceremony === 'get' ? 'Sign in with a passkey' : 'Save a passkey', state.site),
        h('p', { class: 'note' }, 'Warden is locked.'),
        problem,
        h('div', { class: 'actions' }, anotherDevice(), button('primary', 'Unlock Warden', (event) => void choose(event, { kind: 'open_warden' }))),
      ];
    case 'get':
      return [
        heading('Sign in with a passkey', state.site),
        h('div', { class: 'list inset' }, ...state.passkeys.map((passkey) => row(monogram(passkey.name), passkey.username || passkey.name, passkey.name, { kind: 'use', credentialId: passkey.credential_id }, passkey.asks_password ? passkey.name : null))),
        problem,
        h('div', { class: 'actions' }, anotherDevice()),
      ];
    case 'create':
      return [
        heading('Save a passkey', state.username ? `${state.username} on ${state.site}` : state.site),
        h('div', { class: 'list inset' },
          ...sameAccountFirst(state.logins, state.username).map((login) => row(monogram(login.name), login.name, login.username ? `Add to ${login.username}` : 'Add to this login', { kind: 'save', loginId: login.id }, login.asks_password ? login.name : null)),
          row(iconTile('key'), 'New login', 'Save the passkey by itself', { kind: 'save', loginId: null }, null)),
        problem,
        h('div', { class: 'actions' }, anotherDevice()),
      ];
    case 'already_saved':
      return [
        heading('You already have a passkey', state.site),
        h('p', { class: 'note' }, `${state.passkey.name} holds a passkey for ${state.passkey.username || 'this account'}.`),
        problem,
        h('div', { class: 'actions' }, anotherDevice(), button('primary', 'OK', (event) => void choose(event, { kind: 'already_saved' }))),
      ];
  }
}

async function draw(): Promise<void> {
  const state = await ask('passkey_state', { ticket: page.ticket });
  if (!state) return;
  const close = h('button', { class: 'corner', type: 'button', 'aria-label': 'Close' }, '×');
  close.addEventListener('click', page.close);
  page.root.replaceChildren(h('div', { class: 'panel' }, close, ...content(state)));
}

whenVaultChanges(() => void draw());
await draw();
