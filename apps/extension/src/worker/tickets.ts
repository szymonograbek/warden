import type { PasskeyCreate, PasskeyGet, Role } from '../shared/messages.ts';
import type { Frame } from './frames.ts';

export type Ticket =
  | { kind: 'menu'; frame: Frame; role: Role; wants: ('username' | 'password')[]; generated: string | null; passkey: PasskeyGet | null }
  | { kind: 'save'; frame: Pick<Frame, 'tabId'> }
  | { kind: 'passkey_get'; frame: Frame; request: PasskeyGet }
  | { kind: 'passkey_create'; frame: Frame; request: PasskeyCreate };

const place = (id: string): string => `ticket:${id}`;

/** Ties an overlay to the document that opened it, across restarts of this worker. */
export async function issueTicket(ticket: Ticket): Promise<string> {
  const id = crypto.randomUUID();
  await chrome.storage.session.set({ [place(id)]: ticket });
  return id;
}

export async function findTicket<Kind extends Ticket['kind']>(id: string, tabId: number | undefined, ...kinds: Kind[]): Promise<Extract<Ticket, { kind: Kind }> | null> {
  const held = await chrome.storage.session.get<Record<string, Ticket>>(place(id));
  const ticket = held[place(id)];
  if (!ticket || ticket.frame.tabId !== tabId) return null;
  const isWanted = (found: Ticket): found is Extract<Ticket, { kind: Kind }> => kinds.some((kind) => kind === found.kind);
  return isWanted(ticket) ? ticket : null;
}

export const dropTicket = (id: string): Promise<void> => chrome.storage.session.remove(place(id));

export async function dropTicketsOf(tabId: number): Promise<void> {
  const held = await chrome.storage.session.get<Record<string, Ticket>>(null);
  const gone = Object.entries(held).filter(([name, ticket]) => name.startsWith('ticket:') && ticket.frame.tabId === tabId);
  await chrome.storage.session.remove(gone.map(([name]) => name));
}
