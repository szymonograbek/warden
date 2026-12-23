import { CommandFailed } from '../bridge.ts';
import type { FillValues, PopupRequests, PopupState } from '../shared/messages.ts';
import { isAppInstalled } from './app.ts';
import { clearClipboardLater } from './clipboard.ts';
import { siteName, type Frame } from './frames.ts';
import { lockAfterMinutes, setLockAfter } from './locking.ts';
import { only } from './menus.ts';
import { pageInFront, tell, tellTab } from './tabs.ts';
import type { Vault } from './vault.ts';

export type Handlers<Requests extends Record<string, [unknown, unknown]>> = { [Kind in keyof Requests]: (input: Requests[Kind][0], sender: chrome.runtime.MessageSender) => Promise<Requests[Kind][1]> };

const FILL_WAIT_MS = 1000;

type WaitingFill = { tabId: number; id: string; masterPassword: { master_password?: string }; settle: (problem: Error | null) => void };

/** A fill chosen in the popup waits here until a frame with login fields asks for it and is judged. */
export class PopupFill {
  #waiting: WaitingFill | null = null;

  async start(tabId: number, id: string, masterPassword: string | undefined): Promise<void> {
    const { promise, resolve, reject } = Promise.withResolvers<null>();
    const timer = setTimeout(() => reject(new Error('This page has no login fields.')), FILL_WAIT_MS);
    this.#waiting = { tabId, id, masterPassword: masterPassword ? { master_password: masterPassword } : {}, settle: (problem) => (problem ? reject(problem) : resolve(null)) };
    try {
      await tellTab(tabId, { kind: 'fill_waits' });
      await promise;
    } finally {
      clearTimeout(timer);
      this.#waiting = null;
    }
  }

  async answer(vault: Vault, frame: Frame, wants: ('username' | 'password' | 'code')[]): Promise<FillValues | null> {
    const waiting = this.#waiting;
    if (waiting?.tabId !== frame.tabId || wants.length === 0) return null;
    try {
      const secrets = await vault.run({ do: 'fill', id: waiting.id, address: frame.address, top: frame.top, ...waiting.masterPassword });
      if (this.#waiting !== waiting) return null;
      this.#waiting = null;
      await chrome.storage.session.set({ filled: { tabId: frame.tabId, id: waiting.id, at: Date.now() } });
      waiting.settle(null);
      return only(wants, secrets);
    } catch (problem) {
      if (problem instanceof CommandFailed && problem.code === 'wrong_site') return null;
      waiting.settle(problem instanceof Error ? problem : new Error(String(problem)));
      return null;
    }
  }
}

async function popupState(vault: Vault): Promise<PopupState> {
  if (vault.isConnecting) return { kind: 'connecting' };
  const status = await vault.run({ do: 'status' });
  const email = status.email ?? '';
  if (!status.unlocked) {
    const app = { hasApp: await isAppInstalled(), ...(vault.connectionProblem ? { problem: vault.connectionProblem } : {}) };
    return status.signed_in ? { kind: 'locked', email, ...app } : { kind: 'signed_out', ...app };
  }
  const page = await pageInFront();
  const lockMinutes = await lockAfterMinutes();
  const unreadable = status.unreadable ?? 0;
  if (!page) return { kind: 'unlocked', email, site: null, logins: [], lockMinutes, unreadable };
  const { logins } = await vault.run({ do: 'logins', address: page.address, top: page.address });
  return { kind: 'unlocked', email, site: siteName(page.address), logins, lockMinutes, unreadable };
}

async function reopenMenu(): Promise<void> {
  const { reopen } = await chrome.storage.session.get<{ reopen?: { tabId: number; documentId: string } }>('reopen');
  if (!reopen) return;
  await chrome.storage.session.remove('reopen');
  await tell(reopen, { kind: 'reopen_menu' });
}

export const popupHandlers = (vault: Vault, fill: PopupFill): Handlers<PopupRequests> => ({
  popup_state: () => popupState(vault),
  sign_in: async (entered) => {
    const reply = await vault.signIn(entered);
    if ('second_steps' in reply) return { secondSteps: reply.second_steps };
    await reopenMenu();
    return { secondSteps: [] };
  },
  unlock: async ({ password }) => {
    await vault.unlock(password);
    await reopenMenu();
    void vault.sync();
    return null;
  },
  connect: async () => {
    void vault.connectToApp().then((isOpen) => (isOpen ? reopenMenu() : undefined));
    return null;
  },
  stop_connecting: async () => {
    vault.stopConnecting();
    return null;
  },
  lock: async () => {
    await vault.lock({ asksForPassword: true });
    return null;
  },
  sign_out: async () => {
    await vault.signOut();
    return null;
  },
  sync: async () => {
    await vault.run({ do: 'sync' });
    return null;
  },
  search: async ({ text }) => (await vault.run({ do: 'search', text })).logins,
  fill_page: async ({ id, masterPassword }) => {
    const page = await pageInFront();
    if (!page) throw new Error('This page has no login fields.');
    await fill.start(page.tabId, id, masterPassword);
    return null;
  },
  reveal: async ({ id, secret, masterPassword }) => {
    const secrets = await vault.run({ do: 'fill', id, address: '', top: '', chosen: true, ...(masterPassword ? { master_password: masterPassword } : {}) });
    return secrets[secret] ?? '';
  },
  copied: async ({ digest }) => {
    await clearClipboardLater(digest);
    return null;
  },
  set_lock_minutes: async ({ minutes }) => {
    await setLockAfter(minutes);
    return null;
  },
});
