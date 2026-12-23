import type { ContentRequests, Outcome, Role, SaveState } from '../shared/messages.ts';
import type { SaveOffer } from '../commands.ts';
import { siteName, type Frame } from './frames.ts';
import { tellTopPage } from './tabs.ts';
import { dropTicket, findTicket, issueTicket } from './tickets.ts';
import type { Vault } from './vault.ts';

const OFFER_WITHIN_MS = 2 * 60_000;

type Submission = { frame: Frame; username: string; password: string; oldPassword: string | null; isNew: boolean; at: number };

/** What people typed into forms. It is kept only in this worker's memory and dies with it. */
export class PendingSaves {
  readonly #byTab = new Map<number, Submission>();

  submitted(frame: Frame, typed: ContentRequests['submitted']): void {
    const before = this.#recent(frame.tabId);
    const sameSite = before?.frame.origin === frame.origin ? before : null;
    if (!typed.password) {
      if (typed.username) this.#byTab.set(frame.tabId, { frame, ...typed, at: Date.now() });
      return;
    }
    const username = typed.username || (sameSite?.username ?? '');
    this.#byTab.set(frame.tabId, { frame, ...typed, username, at: Date.now() });
  }

  /** A generated password is kept even when its form is sent in a way the page hides. */
  generated(frame: Frame, password: string): void {
    this.#byTab.set(frame.tabId, { frame, username: this.#recent(frame.tabId)?.username ?? '', password, oldPassword: null, isNew: true, at: Date.now() });
  }

  forget(tabId: number): void {
    this.#byTab.delete(tabId);
  }

  #recent(tabId: number): Submission | null {
    const kept = this.#byTab.get(tabId);
    return kept && Date.now() - kept.at < OFFER_WITHIN_MS ? kept : null;
  }

  waitingIn(tabId: number): Submission | null {
    const kept = this.#byTab.get(tabId);
    return kept?.password ? kept : null;
  }

  /** The form that is still there after sending means the site refused it. */
  accepted(tabId: number, rolesNow: Role[]): Submission | null {
    const kept = this.#recent(tabId);
    if (!kept?.password || rolesNow.includes(kept.isNew ? 'new_password' : 'password')) return null;
    return kept;
  }
}

async function offerFor(vault: Vault, kept: Submission): Promise<SaveOffer> {
  const { frame, username, password, oldPassword } = kept;
  return vault.run({ do: 'save_offer', address: frame.address, top: frame.top, username, password, ...(oldPassword ? { old_password: oldPassword } : {}) });
}

export async function offerSave(vault: Vault, saves: PendingSaves, page: Frame, rolesNow: Role[]): Promise<void> {
  const kept = saves.accepted(page.tabId, rolesNow);
  if (!kept || (page.frameId !== 0 && page.frameId !== kept.frame.frameId)) return;
  const status = await vault.run({ do: 'status' });
  const isWorthAsking = status.unlocked ? (await offerFor(vault, kept)).offer !== 'none' : status.signed_in && kept.isNew;
  if (!isWorthAsking) return saves.forget(page.tabId);
  const ticket = await issueTicket({ kind: 'save', frame: { tabId: page.tabId } });
  await tellTopPage(page.tabId, { kind: 'offer_save', ticket });
}

export async function saveState(vault: Vault, saves: PendingSaves, id: string, tabId: number | undefined): Promise<SaveState | null> {
  const ticket = await findTicket(id, tabId, 'save');
  const kept = ticket ? saves.waitingIn(ticket.frame.tabId) : null;
  if (!kept) return null;
  const site = siteName(kept.frame.address);
  if (!(await vault.isUnlocked())) return { kind: 'locked', site };
  const { password, username } = kept;
  const found = await offerFor(vault, kept);
  switch (found.offer) {
    case 'none':
      return null;
    case 'new':
      return { kind: 'new', site, username, password };
    case 'update':
      return { kind: 'update', site, login: found.login, password };
  }
}

export async function save(vault: Vault, saves: PendingSaves, id: string, tabId: number | undefined, entered: { username: string; masterPassword?: string }): Promise<Outcome> {
  const ticket = await findTicket(id, tabId, 'save');
  const kept = ticket ? saves.waitingIn(ticket.frame.tabId) : null;
  if (!ticket || !kept) return { done: false, problem: { code: 'gone', message: 'Warden no longer has this password. Sign in again to save it.' } };
  const found = await offerFor(vault, kept);
  const target = found.offer === 'update' ? { id: found.login.id } : { address: kept.frame.address };
  const masterPassword = entered.masterPassword ? { master_password: entered.masterPassword } : {};
  await vault.run({ do: 'save_login', ...target, username: entered.username, password: kept.password, ...masterPassword });
  saves.forget(ticket.frame.tabId);
  await dropTicket(id);
  return { done: true };
}

export async function dismissSave(saves: PendingSaves, id: string, tabId: number | undefined): Promise<void> {
  const ticket = await findTicket(id, tabId, 'save');
  if (!ticket) return;
  saves.forget(ticket.frame.tabId);
  await dropTicket(id);
}
