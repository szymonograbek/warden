import type { Assertion, Attestation, LoginSummary, PasskeySummary, SecondStep } from '../commands.ts';
import { count, flag, listOf, oneOf, orNull, record, text, type Parsed } from './parse.ts';

export type Refusal = { code: string; message: string };
export type Reply<Value> = { ok: true; value: Value } | ({ ok: false } & Refusal);
export type Outcome = { done: true } | { done: false; problem: Refusal };

export const role = oneOf('username', 'password', 'new_password', 'code');
export type Role = Parsed<typeof role>;

const passkeyGet = record({ rpId: text, challenge: text, allowed: listOf(text) });
export type PasskeyGet = Parsed<typeof passkeyGet>;

const passkeyCreate = record({ rpId: text, rpName: text, challenge: text, userHandle: text, username: text, displayName: text, excluded: listOf(text) });
export type PasskeyCreate = Parsed<typeof passkeyCreate>;

/** What a content script may ask. A page cannot send these, but a hijacked tab can, so each one is parsed. */
export const contentRequests = {
  page_ready: record({ roles: listOf(role) }),
  form_gone: record({ roles: listOf(role) }),
  open_menu: record({ role, wants: listOf(oneOf('username', 'password')), longest: count, byPerson: flag, passkey: orNull(passkeyGet) }),
  close: record({ ticket: text }),
  submitted: record({ username: text, password: text, oldPassword: orNull(text), isNew: flag }),
  fill_from_popup: record({ wants: listOf(oneOf('username', 'password', 'code')) }),
  passkey_available: record({}),
  passkey_get: passkeyGet,
  passkey_create: passkeyCreate,
};
export type ContentRequests = { [Kind in keyof typeof contentRequests]: Parsed<(typeof contentRequests)[Kind]> };
export type ContentReplies = {
  page_ready: null;
  form_gone: null;
  open_menu: { ticket: string } | null;
  close: null;
  submitted: null;
  fill_from_popup: FillValues | null;
  passkey_available: boolean;
  passkey_get: { ticket: string } | null;
  passkey_create: { ticket: string } | null;
};

export const loginPage = record({ address: text, roles: listOf(role), hasCaptcha: flag });
export type LoginPage = Parsed<typeof loginPage>;

export type FillValues = { username?: string; password?: string; newPassword?: string; code?: string };
export type PasskeyAnswer = { kind: 'assertion'; value: Assertion } | { kind: 'attestation'; value: Attestation } | { kind: 'already_saved' } | { kind: 'use_browser' };

export type ToContent =
  | { kind: 'fill'; ticket: string; values: FillValues }
  | { kind: 'passkey_answer'; ticket: string; answer: PasskeyAnswer }
  | { kind: 'close_overlay'; ticket: string }
  | { kind: 'offer_save'; ticket: string }
  | { kind: 'fill_waits' }
  | { kind: 'look_at_login' }
  | { kind: 'fill_login'; site: string; values: FillValues }
  | { kind: 'reopen_menu' };

/** How `page/passkeys.ts`, which runs among the page's own scripts, talks to the content script. */
export type PasskeyCall = { kind: 'get'; request: PasskeyGet } | { kind: 'get_in_menu'; request: PasskeyGet } | { kind: 'create'; request: PasskeyCreate } | { kind: 'available' };
const callKind = record({ kind: oneOf('get', 'get_in_menu', 'create', 'available') });
export const passkeyCall = (value: unknown): PasskeyCall => {
  const { kind } = callKind(value);
  if (kind === 'available') return { kind };
  if (kind === 'create') return { kind, request: record({ request: passkeyCreate })(value).request };
  return { kind, request: record({ request: passkeyGet })(value).request };
};
export const PASSKEY_CALL = 'warden passkey call';

export type MenuState =
  | { kind: 'locked' }
  | { kind: 'signed_out' }
  | { kind: 'logins'; site: string; role: Role; logins: LoginSummary[]; passkeys: PasskeySummary[]; generated: string | null };

export type MenuChoice =
  | { kind: 'login'; id: string }
  | { kind: 'passkey'; credentialId: string }
  | { kind: 'generated' }
  | { kind: 'open_warden' };

export type SaveState = { kind: 'locked'; site: string } | { kind: 'new'; site: string; username: string; password: string } | { kind: 'update'; site: string; login: LoginSummary; password: string };

export type PasskeyState =
  | { kind: 'locked'; site: string; ceremony: 'get' | 'create' }
  | { kind: 'get'; site: string; passkeys: PasskeySummary[] }
  | { kind: 'create'; site: string; username: string; logins: LoginSummary[] }
  | { kind: 'already_saved'; site: string; passkey: PasskeySummary };

export type PasskeyChoice = { kind: 'use'; credentialId: string } | { kind: 'save'; loginId: string | null } | { kind: 'use_browser' } | { kind: 'already_saved' } | { kind: 'open_warden' };

type Ticketed<Input = object> = { ticket: string } & Input;

/** What Warden's own pages inside a web page may ask. Each holds the ticket of the overlay it was opened for. */
export type OverlayRequests = {
  menu_state: [Ticketed, MenuState];
  menu_choose: [Ticketed<{ choice: MenuChoice; masterPassword?: string }>, Outcome];
  save_state: [Ticketed, SaveState | null];
  save: [Ticketed<{ username: string; masterPassword?: string }>, Outcome];
  save_dismiss: [Ticketed, null];
  passkey_state: [Ticketed, PasskeyState | null];
  passkey_choose: [Ticketed<{ choice: PasskeyChoice; masterPassword?: string }>, Outcome];
};

export type PopupState =
  | { kind: 'signed_out'; hasApp: boolean; problem?: string }
  | { kind: 'connecting' }
  | { kind: 'locked'; email: string; hasApp: boolean; problem?: string }
  | { kind: 'unlocked'; email: string; site: string | null; logins: LoginSummary[]; lockMinutes: number; unreadable: number };

export type Secret = 'username' | 'password' | 'code';

export type PopupRequests = {
  popup_state: [object, PopupState];
  sign_in: [{ server: string; email: string; password: string; code?: string; step?: string }, { secondSteps: SecondStep[] }];
  unlock: [{ password: string }, null];
  connect: [object, null];
  stop_connecting: [object, null];
  lock: [object, null];
  sign_out: [object, null];
  sync: [object, null];
  search: [{ text: string }, LoginSummary[]];
  fill_page: [{ id: string; masterPassword?: string }, null];
  reveal: [{ id: string; secret: Secret; masterPassword?: string }, string];
  copied: [{ digest: string }, null];
  set_lock_minutes: [{ minutes: number }, null];
};

export type VaultChanged = { kind: 'vault_changed' };
export type ClearClipboard = { kind: 'clear_clipboard'; digest: string };

export class Refused extends Error {
  readonly code: string;
  constructor(refusal: Refusal) {
    super(refusal.message);
    this.code = refusal.code;
  }
}

function unwrapped<Value>(reply: Reply<Value>): Value {
  if (reply.ok) return reply.value;
  throw new Refused(reply);
}

export async function askFromContent<Kind extends keyof ContentRequests>(kind: Kind, input: ContentRequests[Kind]): Promise<ContentReplies[Kind]> {
  return unwrapped(await chrome.runtime.sendMessage({ kind, input }));
}

type PageRequests = OverlayRequests & PopupRequests;

export async function ask<Kind extends keyof PageRequests>(kind: Kind, input: PageRequests[Kind][0]): Promise<PageRequests[Kind][1]> {
  return unwrapped(await chrome.runtime.sendMessage({ kind, input }));
}
