import { askFromContent, type FillValues, type LoginPage, type Role, type ToContent } from '../shared/messages.ts';
import { isWithin } from '../shared/site.ts';
import { FieldButtons } from './buttons.ts';
import { hasCaptcha } from './captcha.ts';
import { focusedField, rootsWithin, type Root } from './dom.ts';
import { findGroups, type Field, type Group } from './fields.ts';
import { FieldMenu } from './menu.ts';
import { openOverlay, type Overlay } from './overlay.ts';
import { PasskeyRelay } from './passkeys.ts';
import { Submissions } from './submissions.ts';

const SCAN_EVERY_MS = 200;

let groups: Group[] = [];
let scanning = 0;
let saveOverlay: Overlay | null = null;
const watched = new WeakSet<Root>();

const changes = new MutationObserver(() => scanSoon());
const passkeys = new PasskeyRelay();
const menu = new FieldMenu(find, passkeys.requestForMenu);
const buttons = new FieldButtons((input) => {
  input.focus({ preventScroll: true });
  void menu.open(input, true);
});
const submissions = new Submissions(() => groups, (typed) => void askFromContent('submitted', typed).catch(() => null));

const rolesIn = (among: Group[]): Role[] => [...new Set(among.flatMap((group) => group.fields.map((field) => field.role)))];
const rolesNow = (): Role[] => rolesIn(groups);

function find(input: HTMLInputElement): { field: Field; group: Group } | null {
  const known = lookUp(input);
  if (known) return known;
  scan();
  return lookUp(input);
}

function lookUp(input: HTMLInputElement): { field: Field; group: Group } | null {
  for (const group of groups) {
    const field = group.fields.find((candidate) => candidate.input === input);
    if (field) return { field, group };
  }
  return null;
}

function scan(): void {
  for (const root of rootsWithin(document)) {
    if (watched.has(root)) continue;
    watched.add(root);
    changes.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'type', 'disabled', 'readonly', 'open', 'autocomplete'] });
  }
  groups = findGroups();
  buttons.show(groups.flatMap((group) => group.fields));
  if (submissions.takeGone()) void askFromContent('form_gone', { roles: rolesNow() }).catch(() => null);
}

function scanSoon(): void {
  if (scanning) return;
  scanning = window.setTimeout(() => {
    scanning = 0;
    scan();
  }, SCAN_EVERY_MS);
}

function offerSave(ticket: string): void {
  saveOverlay?.close();
  const overlay = openOverlay({ page: 'save', ticket, anchor: null, onClose: () => {
    if (saveOverlay === overlay) saveOverlay = null;
  } });
  saveOverlay = overlay;
}

function groupInUse(among = groups): Group | undefined {
  const focused = focusedField();
  const usable = among.filter((group) => group.fields.some((field) => field.role !== 'new_password'));
  return usable.find((group) => group.fields.some((field) => field.input === focused)) ?? usable.find((group) => group.fields.some((field) => field.role === 'password')) ?? usable[0];
}

async function fillFromPopup(): Promise<void> {
  scan();
  const group = groupInUse();
  if (!group) return;
  const wants = (['username', 'password', 'code'] as const).filter((role) => group.fields.some((field) => field.role === role));
  const values: FillValues | null = await askFromContent('fill_from_popup', { wants });
  if (values) menu.fillInto(group, values);
}

function loginGroup(): Group | undefined {
  scan();
  return groupInUse(groups.filter((group) => group.fields.every((field) => field.role !== 'new_password')));
}

function lookAtLogin(): LoginPage {
  const group = loginGroup();
  return { address: location.href, roles: group ? rolesIn([group]) : [], hasCaptcha: hasCaptcha() };
}

function fillLogin(site: string, values: FillValues): boolean {
  const group = isWithin(location.href, site) ? loginGroup() : undefined;
  if (group) menu.fillInto(group, values);
  return group !== undefined;
}

chrome.runtime.onMessage.addListener((message: ToContent, _sender, reply: (value: LoginPage | boolean) => void) => {
  switch (message.kind) {
    case 'fill':
      return menu.fill(message.ticket, message.values);
    case 'passkey_answer':
      passkeys.answer(message.ticket, menu.ticket, message.answer);
      if (menu.ticket === message.ticket) menu.close();
      return;
    case 'close_overlay':
      if (menu.ticket === message.ticket) menu.close();
      return;
    case 'offer_save':
      return offerSave(message.ticket);
    case 'fill_waits':
      return void fillFromPopup();
    case 'look_at_login':
      return reply(lookAtLogin());
    case 'fill_login':
      return reply(fillLogin(message.site, message.values));
    case 'reopen_menu':
      return menu.reopen();
    default:
      message satisfies never;
  }
});

addEventListener('scroll', () => buttons.place(), { capture: true, passive: true });
addEventListener('resize', () => buttons.place());
addEventListener('transitionend', () => scanSoon(), { capture: true });
addEventListener('animationend', () => scanSoon(), { capture: true });

function begin(): void {
  scan();
  menu.focused();
}

if (document.readyState === 'loading') addEventListener('DOMContentLoaded', begin, { once: true });
else begin();

addEventListener('load', () => {
  scan();
  void askFromContent('page_ready', { roles: rolesNow() }).catch(() => null);
}, { once: true });
