import type { LoginSummary, SecondStep } from '../commands.ts';
import { Refused, ask, type PopupState, type Secret } from '../shared/messages.ts';
import { button, field, form, h, icon, labels, monogram, problemLine, type IconName } from './elements.ts';
import { digestOf } from './digest.ts';
import { whenVaultChanges } from './overlay-page.ts';

const root = document.querySelector('main') ?? document.body;
const isOwnWindow = (await chrome.windows.getCurrent()).type === 'popup';

type Unlocked = Extract<PopupState, { kind: 'unlocked' }>;

const SEARCH_AFTER_MS = 80;
const LOCK_CHOICES = [
  { minutes: 15, name: '15 min' },
  { minutes: 60, name: '1 hour' },
  { minutes: 8 * 60, name: '8 hours' },
  { minutes: 2 * 24 * 60, name: '2 days' },
];
const COPIED: Record<Secret, string> = { username: 'Username copied', password: 'Password copied', code: 'Code copied' };

const status = h('p', { class: 'toast', role: 'status' });
let hiding = 0;

function say(message: string, kind: 'done' | 'problem'): void {
  clearTimeout(hiding);
  status.textContent = message;
  status.dataset['kind'] = kind;
  status.dataset['shown'] = '';
  hiding = window.setTimeout(() => delete status.dataset['shown'], 2600);
}

const mark = (): HTMLElement => {
  const image = h('img', { class: 'mark' });
  image.src = 'icons/unlocked-128.png';
  image.alt = '';
  return image;
};

function finished(): void {
  window.close();
}

const problemOf = (problem: string | undefined): HTMLElement => {
  const line = problemLine();
  line.textContent = problem ?? '';
  return line;
};

let isWaitingForApp = false;

async function connect(): Promise<void> {
  isWaitingForApp = true;
  await ask('connect', {});
  await draw();
}

function showConnect(problem?: string): void {
  const start = button('primary', 'Connect to the Warden app', () => void connect());
  root.replaceChildren(
    h('section', { class: 'welcome' }, mark(), h('h1', {}, 'Open your vault here'), h('p', { class: 'note' }, 'The Warden app on this computer can sign you in. You agree to it there once, with nothing to type.'), problemOf(problem), h('div', { class: 'choices' }, start, button('plain', 'Sign in with a password instead', showSignIn))),
  );
  start.focus();
}

function showConnecting(): void {
  const stop = button('plain', 'Cancel', () => void ask('stop_connecting', {}));
  root.replaceChildren(
    h('section', { class: 'welcome' }, mark(), h('h1', {}, 'Waiting for the Warden app'), h('p', { class: 'note', role: 'status' }, 'Unlock the app if it asks, then choose Connect there. This window may close meanwhile.'), h('div', { class: 'choices' }, stop)),
  );
}

function showSignIn(): void {
  const server = field('Server', { type: 'text', placeholder: 'vault.example.com', inputmode: 'url' });
  const email = field('Email', { type: 'email', autocomplete: 'username' });
  const password = field('Master password', { type: 'password' });
  const entered = () => ({ server: server.input.value, email: email.input.value, password: password.input.value });
  const send = async (): Promise<void> => {
    const { secondSteps } = await ask('sign_in', entered());
    if (secondSteps.length > 0) return showSecondStep(secondSteps, entered());
    await opened();
  };
  root.replaceChildren(h('section', { class: 'welcome' }, mark(), h('h1', {}, 'Sign in to your vault'), form([server.row, email.row, password.row], 'Sign in', send)));
  server.input.focus();
}

const STEP_TEXT = {
  authenticator: () => 'Enter the code from your authenticator app.',
  email: (step: SecondStep) => `Enter the code sent to ${step.address || 'your email'}.`,
  yubikey: () => 'Touch your YubiKey.',
  unsupported: () => 'Warden cannot use this account\'s second step yet. Add an authenticator app in the web vault.',
};

function showSecondStep(steps: SecondStep[], entered: { server: string; email: string; password: string }): void {
  const step = steps.find((candidate) => candidate.step !== 'unsupported') ?? { step: 'unsupported' as const };
  const code = field('Code', { type: 'text', inputmode: step.step === 'yubikey' ? 'text' : 'numeric', autocomplete: 'one-time-code' });
  const back = button('plain', 'Back', showSignIn);
  const send = async (): Promise<void> => {
    await ask('sign_in', { ...entered, code: code.input.value.trim(), step: step.step });
    await opened();
  };
  const body = step.step === 'unsupported' ? h('div', { class: 'actions' }, back) : form([code.row], 'Continue', send, back);
  root.replaceChildren(h('section', { class: 'welcome' }, mark(), h('h1', {}, 'One more step'), h('p', { class: 'note' }, STEP_TEXT[step.step](step)), body));
  code.input.focus();
}

function showLocked(state: Extract<PopupState, { kind: 'locked' }>): void {
  const password = field('Master password', { type: 'password' });
  const send = async (): Promise<void> => {
    await ask('unlock', { password: password.input.value });
    await opened();
  };
  const signOut = button('plain', 'Sign out', async () => {
    await ask('sign_out', {});
    await draw();
  });
  root.replaceChildren(h('section', { class: 'welcome' }, mark(), h('h1', {}, 'Unlock Warden'), h('p', { class: 'note' }, state.email), form([password.row], 'Unlock', send, signOut), problemOf(state.problem), ...(state.hasApp ? [button('plain', 'Unlock with the Warden app', () => void connect())] : [])));
  password.input.focus();
}

async function opened(): Promise<void> {
  if (isOwnWindow) return finished();
  await draw();
}

function confirmed(login: LoginSummary, action: string, use: (masterPassword?: string) => Promise<void>): void {
  if (!login.asks_password) {
    use().catch((problem: unknown) => say(problem instanceof Error ? problem.message : 'Something went wrong.', 'problem'));
    return;
  }
  const password = field('Master password', { type: 'password' });
  const dialog = h('dialog', {});
  const cancel = button('plain', 'Cancel', () => dialog.close());
  dialog.append(h('h1', {}, `Confirm it's you to use ${login.name}`), form([password.row], action, async () => {
    await use(password.input.value);
    dialog.close();
  }, cancel));
  dialog.addEventListener('close', () => dialog.remove());
  root.append(dialog);
  dialog.showModal();
}

async function copy(login: LoginSummary, secret: Secret, masterPassword?: string): Promise<void> {
  const value = await ask('reveal', { id: login.id, secret, ...(masterPassword ? { masterPassword } : {}) });
  if (!value) return say(`This login has no ${secret}.`, 'problem');
  await navigator.clipboard.writeText(value);
  await ask('copied', { digest: await digestOf(value) });
  say(COPIED[secret], 'done');
}

function copyButton(login: LoginSummary, secret: Secret, name: IconName): HTMLElement {
  const made = h('button', { class: 'tool', type: 'button', title: `Copy ${secret}`, 'aria-label': `Copy ${secret} of ${login.name}` }, icon(name));
  made.addEventListener('click', () => confirmed(login, 'Copy', (masterPassword) => copy(login, secret, masterPassword)));
  return made;
}

function loginRow(login: LoginSummary, canFill: boolean): HTMLElement {
  const about = [monogram(login.name), labels(login.name, login.username || 'No username')];
  const tools = h('span', { class: 'tools' }, copyButton(login, 'username', 'person'), copyButton(login, 'password', 'key'), ...(login.has_code ? [copyButton(login, 'code', 'clock')] : []));
  if (!canFill) return h('li', { class: 'entry' }, h('div', { class: 'row still' }, ...about), tools);
  const fill = h('button', { class: 'row', type: 'button', title: `Fill ${login.name}` }, ...about);
  fill.addEventListener('click', () => confirmed(login, 'Fill', async (masterPassword) => {
    await ask('fill_page', { id: login.id, ...(masterPassword ? { masterPassword } : {}) });
    finished();
  }));
  return h('li', { class: 'entry' }, fill, tools);
}

const group = (title: string, logins: LoginSummary[], canFill: boolean, nothing: string): HTMLElement[] => [
  h('h2', { title }, title),
  logins.length > 0 ? h('ul', {}, ...logins.map((login) => loginRow(login, canFill))) : h('p', { class: 'empty' }, nothing),
];

function lockMenu(minutes: number): HTMLElement {
  const select = h('select', { 'aria-label': 'Lock when unused for' });
  for (const choice of LOCK_CHOICES) select.append(new Option(choice.name, String(choice.minutes), false, choice.minutes === minutes));
  select.addEventListener('change', () => void ask('set_lock_minutes', { minutes: Number(select.value) }));
  return h('label', { class: 'setting' }, 'Lock after', select);
}

function showVault(state: Unlocked): void {
  const search = h('input', { type: 'search', placeholder: 'Search logins', 'aria-label': 'Search logins', spellcheck: 'false', autocomplete: 'off' });
  const lock = h('button', { class: 'tool', type: 'button', title: 'Lock Warden', 'aria-label': 'Lock Warden' }, icon('lock'));
  const results = h('div', { class: 'results' });
  const here = new Set(state.logins.map((login) => login.id));
  const showPage = (): void => results.replaceChildren(...group(state.site ?? 'This page', state.logins, true, state.site ? 'No logins saved for this site.' : 'Open a website to fill a login.'));
  let typing = 0;
  const find = async (): Promise<void> => {
    const text = search.value.trim();
    if (!text) return showPage();
    const found = await ask('search', { text });
    if (search.value.trim() !== text) return;
    const [fitting, other] = [found.filter((login) => here.has(login.id)), found.filter((login) => !here.has(login.id))];
    const sections = [...(fitting.length > 0 ? group(state.site ?? '', fitting, true, '') : []), ...(other.length > 0 ? group('Other logins', other, false, '') : [])];
    results.replaceChildren(...(sections.length > 0 ? sections : [h('p', { class: 'empty' }, `Nothing matches “${text}”.`)]));
  };
  search.addEventListener('input', () => {
    clearTimeout(typing);
    typing = window.setTimeout(() => void find(), SEARCH_AFTER_MS);
  });
  lock.addEventListener('click', async () => {
    await ask('lock', {});
    await draw();
  });
  const missing = state.unreadable > 0 ? [h('p', { class: 'note' }, `${state.unreadable === 1 ? '1 item' : `${state.unreadable} items`} can't be opened here. Nothing is lost on your server.`)] : [];
  root.replaceChildren(h('header', {}, h('div', { class: 'search' }, icon('search'), search), lock), ...missing, results, h('footer', {}, h('span', { class: 'account', title: state.email }, state.email), lockMenu(state.lockMinutes)), status);
  showPage();
  search.focus();
}

window.addEventListener('keydown', (event) => {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  const stops = [...root.querySelectorAll<HTMLElement>('.search input, button.row')];
  const at = stops.findIndex((stop) => stop === document.activeElement);
  if (at < 0) return;
  event.preventDefault();
  stops[at + (event.key === 'ArrowDown' ? 1 : -1)]?.focus();
});

async function draw(): Promise<void> {
  const state = await ask('popup_state', {});
  if (isWaitingForApp && isOwnWindow && state.kind === 'unlocked') return finished();
  isWaitingForApp = state.kind === 'connecting';
  switch (state.kind) {
    case 'signed_out':
      return state.hasApp ? showConnect(state.problem) : showSignIn();
    case 'connecting':
      return showConnecting();
    case 'locked':
      return showLocked(state);
    case 'unlocked':
      return showVault(state);
  }
}

whenVaultChanges(() => {
  if (isWaitingForApp) void draw();
});

draw().catch((problem: unknown) => {
  root.replaceChildren(h('p', { class: 'empty' }, problem instanceof Refused ? problem.message : 'Warden could not start. Reload the extension.'));
});
