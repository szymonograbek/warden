import type { PasskeySummary } from '../commands.ts';
import { CommandFailed } from '../bridge.ts';
import type { Outcome, PasskeyAnswer, PasskeyChoice, PasskeyCreate, PasskeyGet, PasskeyState } from '../shared/messages.ts';
import { sharesOriginWithTop, siteName, type Frame } from './frames.ts';
import { runForPasskeySite } from './related_origins.ts';
import { openPopup, tell } from './tabs.ts';
import { dropTicket, findTicket, issueTicket, type Ticket } from './tickets.ts';
import type { Vault } from './vault.ts';

type PasskeyTicket = Extract<Ticket, { kind: 'passkey_get' | 'passkey_create' }>;

/** Nothing when this page may not use passkeys for `rpId`, so the browser gets to refuse it. */
export async function passkeysFor(vault: Vault, frame: Frame, rpId: string, allowed: string[]): Promise<PasskeySummary[] | null> {
  try {
    return (await runForPasskeySite(frame, rpId, (site) => vault.run({ do: 'passkeys', ...site, allowed }))).passkeys;
  } catch (problem) {
    if (problem instanceof CommandFailed && (problem.code === 'wrong_site' || problem.code === 'bad_request')) return null;
    throw problem;
  }
}

export async function askForPasskey(vault: Vault, ticket: PasskeyTicket): Promise<{ ticket: string } | null> {
  const { frame } = ticket;
  const status = await vault.run({ do: 'status' });
  if (!status.signed_in || !sharesOriginWithTop(frame)) return null;
  if (status.unlocked) {
    const allowed = ticket.kind === 'passkey_get' ? ticket.request.allowed : ticket.request.excluded;
    const found = await passkeysFor(vault, frame, ticket.request.rpId, allowed);
    if (found === null || (ticket.kind === 'passkey_get' && found.length === 0)) return null;
  }
  return { ticket: await issueTicket(ticket) };
}

export async function passkeyState(vault: Vault, id: string, tabId: number | undefined): Promise<PasskeyState | null> {
  const ticket = await findTicket(id, tabId, 'passkey_get', 'passkey_create');
  if (!ticket) return null;
  const { frame, request } = ticket;
  const site = siteName(frame.address);
  if (!(await vault.isUnlocked())) return { kind: 'locked', site, ceremony: ticket.kind === 'passkey_get' ? 'get' : 'create' };
  if (ticket.kind === 'passkey_get') {
    const passkeys = await passkeysFor(vault, frame, request.rpId, ticket.request.allowed);
    if (passkeys?.length) return { kind: 'get', site, passkeys };
    await finish(id, frame, { kind: 'use_browser' });
    return null;
  }
  const { excluded, username, rpId } = ticket.request;
  const taken = excluded.length > 0 ? await passkeysFor(vault, frame, rpId, excluded) : [];
  if (taken?.[0]) return { kind: 'already_saved', site, passkey: taken[0] };
  const { logins } = await vault.run({ do: 'logins', address: frame.address, top: frame.top });
  return { kind: 'create', site, username, logins };
}

async function finish(id: string, frame: Frame, answer: PasskeyAnswer): Promise<void> {
  await dropTicket(id);
  await tell(frame, { kind: 'passkey_answer', ticket: id, answer });
}

/** The vault is unlocked and a person chose this passkey, which is what sites mean by a verified user. */
const VERIFIED = { user_verified: true };

export async function answerPasskey(vault: Vault, id: string, frame: Frame, request: PasskeyGet, credentialId: string, masterPassword: string | undefined): Promise<void> {
  const value = await runForPasskeySite(frame, request.rpId, (site) => vault.run({
    do: 'use_passkey', ...site, challenge: request.challenge, credential_id: credentialId, ...VERIFIED,
    ...(masterPassword ? { master_password: masterPassword } : {}),
  }));
  await finish(id, frame, { kind: 'assertion', value });
}

async function makePasskey(vault: Vault, id: string, frame: Frame, request: PasskeyCreate, loginId: string | null, masterPassword: string | undefined): Promise<void> {
  const value = await runForPasskeySite(frame, request.rpId, (site) => vault.run({
    do: 'make_passkey', ...site, rp_name: request.rpName, challenge: request.challenge, user_handle: request.userHandle,
    username: request.username, display_name: request.displayName, allowed: request.excluded, ...VERIFIED,
    ...(loginId ? { id: loginId } : {}), ...(masterPassword ? { master_password: masterPassword } : {}),
  }));
  await finish(id, frame, { kind: 'attestation', value });
}

export async function choosePasskey(vault: Vault, id: string, tabId: number | undefined, choice: PasskeyChoice, masterPassword: string | undefined): Promise<Outcome> {
  const ticket = await findTicket(id, tabId, 'passkey_get', 'passkey_create');
  if (!ticket) return { done: true };
  switch (choice.kind) {
    case 'open_warden':
      await openPopup();
      break;
    case 'use_browser':
    case 'already_saved':
      await finish(id, ticket.frame, { kind: choice.kind });
      break;
    case 'use':
      if (ticket.kind === 'passkey_get') await answerPasskey(vault, id, ticket.frame, ticket.request, choice.credentialId, masterPassword);
      break;
    case 'save':
      if (ticket.kind === 'passkey_create') await makePasskey(vault, id, ticket.frame, ticket.request, choice.loginId, masterPassword);
      break;
    default:
      choice satisfies never;
  }
  return { done: true };
}
