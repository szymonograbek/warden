import { ask, type SaveState } from '../shared/messages.ts';
import { button, field, form, h, labels, monogram } from './elements.ts';
import { joinOverlay, whenVaultChanges } from './overlay-page.ts';

const STAY_AWAKE_MS = 20_000;

const page = await joinOverlay();

async function dismiss(): Promise<void> {
  await ask('save_dismiss', { ticket: page.ticket });
  page.close();
}

async function save(event: Event, username: string, masterPassword: string | undefined): Promise<void> {
  if (!(await page.guard.allows(event))) return;
  const outcome = await ask('save', { ticket: page.ticket, username, ...(masterPassword ? { masterPassword } : {}) });
  if (!outcome.done) throw new Error(outcome.problem.message);
  page.root.replaceChildren(h('p', { class: 'done', role: 'status' }, 'Saved to Warden'));
  setTimeout(page.close, 1600);
}

function content(state: SaveState): HTMLElement[] {
  const notNow = button('plain', 'Not now', () => void dismiss());
  switch (state.kind) {
    case 'locked': {
      return [h('h1', {}, 'Save your new password?'), h('p', { class: 'note' }, `Unlock Warden from the toolbar to save the password you chose for ${state.site}.`), h('div', { class: 'actions' }, notNow)];
    }
    case 'new': {
      const username = field('Username', { type: 'text', value: state.username });
      const password = field('Password', { type: 'password', value: state.password });
      password.input.readOnly = true;
      return [h('h1', {}, 'Save this login?'), h('div', { class: 'subject' }, monogram(state.site), labels(state.site, 'New login')), form([username.row, password.row], 'Save', (event) => save(event, username.input.value, undefined), notNow)];
    }
    case 'update': {
      const { login } = state;
      const master = field('Master password', { type: 'password' });
      const asked = login.asks_password ? [master.row] : [];
      return [h('h1', {}, 'Update the saved password?'), h('div', { class: 'subject' }, monogram(login.name), labels(login.name, login.username || state.site)), form(asked, 'Update', (event) => save(event, login.username, master.input.value || undefined), notNow)];
    }
  }
}

async function draw(): Promise<void> {
  const state = await ask('save_state', { ticket: page.ticket });
  if (!state) return page.close();
  page.root.replaceChildren(h('div', { class: 'panel' }, ...content(state)));
}

const isAsking = (): boolean => page.root.querySelector('form, .done') !== null;
whenVaultChanges(() => {
  if (!isAsking()) void draw();
});
// Chrome stops an idle worker after 30 seconds (https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle#idle-shutdown).
setInterval(() => void ask('save_state', { ticket: page.ticket }).catch(() => null), STAY_AWAKE_MS);
await draw();
