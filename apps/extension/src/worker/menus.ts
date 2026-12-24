import type { PasskeySummary } from '../commands.ts';
import type { ContentRequests, FillValues, MenuChoice, MenuState, Outcome, PasskeyGet } from '../shared/messages.ts';
import { sharesOriginWithTop, siteName, type Frame } from './frames.ts';
import { answerPasskey, passkeysFor } from './passkeys.ts';
import type { PendingSaves } from './saving.ts';
import { openPopup, tell } from './tabs.ts';
import { dropTicket, findTicket, issueTicket } from './tickets.ts';
import type { Vault } from './vault.ts';

const LONGEST_PASSWORD = 20;
const NEXT_STEP_MS = 5 * 60_000;
const LONGEST_WAIT_FOR_PASSKEYS_MS = 600;

type LastFill = { tabId: number; id: string; at: number };

async function lastFill(tabId: number): Promise<LastFill | null> {
  const { filled } = await chrome.storage.session.get<{ filled?: LastFill }>('filled');
  return filled?.tabId === tabId && Date.now() - filled.at < NEXT_STEP_MS ? filled : null;
}

const loginsIn = async (vault: Vault, frame: Frame) => (await vault.run({ do: 'logins', address: frame.address, top: frame.top })).logins;

async function continuesLogin(vault: Vault, frame: Frame): Promise<boolean> {
  const last = await lastFill(frame.tabId);
  if (!last || !(await vault.isUnlocked())) return false;
  return (await loginsIn(vault, frame)).some((login) => login.id === last.id);
}

async function passkeysInTime(vault: Vault, frame: Frame, { rpId, allowed }: PasskeyGet): Promise<PasskeySummary[]> {
  const { promise: late, resolve } = Promise.withResolvers<null>();
  setTimeout(resolve, LONGEST_WAIT_FOR_PASSKEYS_MS, null);
  return (await Promise.race([passkeysFor(vault, frame, rpId, allowed), late])) ?? [];
}

/** A menu opens for a person's click or key, or by itself on the next step of a login they just filled. */
export async function openMenu(vault: Vault, frame: Frame, asked: ContentRequests['open_menu']): Promise<{ ticket: string } | null> {
  if (!asked.byPerson && !(await continuesLogin(vault, frame))) return null;
  const length = asked.longest === 0 ? LONGEST_PASSWORD : Math.min(asked.longest, LONGEST_PASSWORD);
  const generated = asked.role === 'new_password' ? (await vault.run({ do: 'generate_password', length })).password : null;
  const passkey = sharesOriginWithTop(frame) ? asked.passkey : null;
  return { ticket: await issueTicket({ kind: 'menu', frame, role: asked.role, wants: asked.wants, generated, passkey }) };
}

export async function menuState(vault: Vault, id: string, tabId: number | undefined): Promise<MenuState> {
  const ticket = await findTicket(id, tabId, 'menu');
  const status = await vault.run({ do: 'status' });
  if (!ticket || !status.signed_in) return { kind: 'signed_out' };
  if (!status.unlocked) return { kind: 'locked' };
  const { frame, role, generated } = ticket;
  const last = await lastFill(frame.tabId);
  const fitting = (await loginsIn(vault, frame)).filter((login) => role !== 'code' || login.has_code);
  const logins = fitting.toSorted((a, b) => Number(b.id === last?.id) - Number(a.id === last?.id));
  const passkeys = ticket.passkey ? await passkeysInTime(vault, frame, ticket.passkey) : [];
  return { kind: 'logins', site: siteName(frame.address), role, logins, passkeys, generated };
}

export async function chooseInMenu(vault: Vault, saves: PendingSaves, id: string, tabId: number | undefined, choice: MenuChoice, masterPassword: string | undefined): Promise<Outcome> {
  const ticket = await findTicket(id, tabId, 'menu');
  if (!ticket) return { done: true };
  const { frame } = ticket;
  switch (choice.kind) {
    case 'open_warden':
      await chrome.storage.session.set({ reopen: { tabId: frame.tabId, documentId: frame.documentId } });
      await tell(frame, { kind: 'close_overlay', ticket: id });
      await openPopup();
      break;
    case 'generated':
      if (ticket.generated === null) return { done: true };
      saves.generated(frame, ticket.generated);
      await tell(frame, { kind: 'fill', ticket: id, values: { newPassword: ticket.generated } });
      break;
    case 'passkey':
      if (!ticket.passkey) return { done: true };
      await answerPasskey(vault, id, frame, ticket.passkey, choice.credentialId, masterPassword);
      break;
    case 'login': {
      const secrets = await vault.run({ do: 'fill', id: choice.id, address: frame.address, top: frame.top, ...(masterPassword ? { master_password: masterPassword } : {}) });
      const filled: LastFill = { tabId: frame.tabId, id: choice.id, at: Date.now() };
      await chrome.storage.session.set({ filled });
      await tell(frame, { kind: 'fill', ticket: id, values: ticket.role === 'code' ? { code: secrets.code ?? '' } : only(ticket.wants, secrets) });
      break;
    }
    default:
      choice satisfies never;
  }
  await dropTicket(id);
  return { done: true };
}

export function only(wants: readonly (keyof FillValues)[], values: FillValues): FillValues {
  return Object.fromEntries(wants.flatMap((name) => (values[name] === undefined ? [] : [[name, values[name]]])));
}
