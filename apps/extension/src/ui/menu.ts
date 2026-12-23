import { ask, type MenuChoice, type MenuState } from '../shared/messages.ts';
import { h, icon, iconTile, labels, monogram, problemLine } from './elements.ts';
import { joinOverlay, showPasswordQuestion, whenVaultChanges } from './overlay-page.ts';

type Row = { element: HTMLElement; choice: MenuChoice; guardedName: string | null };

const page = await joinOverlay();
let rows: Row[] = [];
let selected = -1;

const CODE = 'One-time code';

function row(choice: MenuChoice, tile: HTMLElement, title: string, detail: string, guardedName: string | null = null): Row {
  const element = h('button', { class: 'row', type: 'button', role: 'option', tabindex: '-1' }, tile, labels(title, detail));
  const made: Row = { element, choice, guardedName };
  element.addEventListener('mousedown', (event) => event.preventDefault());
  element.addEventListener('pointermove', () => select(rows.indexOf(made)));
  element.addEventListener('click', (event) => void choose(made, event));
  return made;
}

function rowsFor(state: MenuState): Row[] {
  if (state.kind === 'signed_out') return [row({ kind: 'open_warden' }, iconTile('lock'), 'Sign in to Warden', 'Fill logins from your vault')];
  if (state.kind === 'locked') return [row({ kind: 'open_warden' }, iconTile('lock'), 'Unlock Warden', 'Fill logins from your vault')];
  const generated = state.generated ? [row({ kind: 'generated' }, iconTile('spark'), 'Use a strong password', state.generated)] : [];
  const passkeys = state.passkeys.map((passkey) => row({ kind: 'passkey', credentialId: passkey.credential_id }, iconTile('passkey'), passkey.username || passkey.name, 'Passkey', passkey.asks_password ? passkey.name : null));
  const logins = state.logins.map((login) => row({ kind: 'login', id: login.id }, monogram(login.name), login.name, state.role === 'code' ? CODE : login.username || 'No username', login.asks_password ? login.name : null));
  return [...generated, ...passkeys, ...logins];
}

function nothingFor(state: MenuState): string {
  if (state.kind !== 'logins') return '';
  return state.role === 'code' ? `No one-time codes for ${state.site}` : `No logins for ${state.site}`;
}

function select(index: number): void {
  selected = index;
  rows.forEach(({ element }, i) => element.setAttribute('aria-selected', String(i === index)));
  rows[index]?.element.scrollIntoView({ block: 'nearest' });
}

async function choose({ choice, guardedName }: Row, event?: Event): Promise<void> {
  if (!(await page.guard.allows(event))) return;
  if (guardedName !== null) {
    return showPasswordQuestion(page, guardedName, 'Fill', (masterPassword) => ask('menu_choose', { ticket: page.ticket, choice, masterPassword }));
  }
  const outcome = await ask('menu_choose', { ticket: page.ticket, choice });
  if (outcome.done) return;
  const problem = problemLine();
  problem.textContent = outcome.problem.message;
  page.root.append(problem);
}

async function draw(): Promise<void> {
  const state = await ask('menu_state', { ticket: page.ticket });
  rows = rowsFor(state);
  selected = -1;
  if (rows.length > 0) return page.root.replaceChildren(h('div', { class: 'list', role: 'listbox', 'aria-label': 'Warden' }, ...rows.map(({ element }) => element)));
  page.root.replaceChildren(h('p', { class: 'empty' }, icon('key'), nothingFor(state)));
}

page.onKey((key) => {
  const current = rows[selected];
  if (key === 'choose') return current && void choose(current);
  if (rows.length === 0) return;
  if (key === 'down') return select((selected + 1) % rows.length);
  select(selected <= 0 ? rows.length - 1 : selected - 1);
});
whenVaultChanges(() => void draw());
await draw();
