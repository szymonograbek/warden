import { CommandFailed } from '../bridge.ts';
import { contentRequests, type ContentReplies, type ContentRequests, type OverlayRequests, type Reply, type VaultChanged } from '../shared/messages.ts';
import { BadMessage, type Parser } from '../shared/parse.ts';
import { AgentSignIns } from './agent_sign_ins.ts';
import { offerToSaveInOnePlace } from './browser_passwords.ts';
import { CLIPBOARD_ALARM, clearClipboard } from './clipboard.ts';
import { frameOf, ownPage, type Frame } from './frames.ts';
import { lockWhenUnused, markUsed } from './locking.ts';
import { chooseInMenu, menuState, openMenu } from './menus.ts';
import { askForPasskey, choosePasskey, passkeyState } from './passkeys.ts';
import { PopupFill, popupHandlers, type Handlers } from './popup.ts';
import { PendingSaves, dismissSave, offerSave, save, saveState } from './saving.ts';
import { forgetStandIn, isStandIn } from './stand_ins.ts';
import { dropTicket, dropTicketsOf, findTicket } from './tickets.ts';
import { showLoginCount, showVault } from './toolbar.ts';
import { Vault } from './vault.ts';

const SYNC_ALARM = 'sync';
const SYNC_MINUTES = 5;

async function showEverywhere(vault: Vault): Promise<void> {
  await Promise.all([showVault(vault), offerToSaveInOnePlace(vault)]);
}

async function vaultChanged(): Promise<void> {
  await showEverywhere(await restored);
  const message: VaultChanged = { kind: 'vault_changed' };
  await chrome.runtime.sendMessage(message).catch(() => undefined);
}

const restored: Promise<Vault> = Vault.restore(vaultChanged);
/** What a page asks when the person acts. The rest comes from every page load and must not count as use. */
const ASKED_BY_PERSON: string[] = ['open_menu', 'passkey_get', 'passkey_create'] satisfies (keyof ContentRequests)[];
const saves = new PendingSaves();
const popupFill = new PopupFill();
const agentSignIns = new AgentSignIns();

type ContentHandlers = { [Kind in keyof ContentRequests]: (vault: Vault, frame: Frame, input: ContentRequests[Kind]) => Promise<ContentReplies[Kind]> };

const contentHandlers: ContentHandlers = {
  page_ready: async (vault, frame, { roles }) => {
    await offerSave(vault, saves, frame, roles);
    return null;
  },
  form_gone: async (vault, frame, { roles }) => {
    await offerSave(vault, saves, frame, roles);
    return null;
  },
  open_menu: openMenu,
  close: async (_vault, frame, { ticket }) => {
    if (await findTicket(ticket, frame.tabId, 'menu', 'passkey_get', 'passkey_create')) await dropTicket(ticket);
    return null;
  },
  submitted: async (_vault, frame, typed) => {
    if (!(await isStandIn(frame.tabId, typed.password))) saves.submitted(frame, typed);
    return null;
  },
  fill_from_popup: (vault, frame, { wants }) => popupFill.answer(vault, frame, wants),
  passkey_available: async (vault) => (await vault.run({ do: 'status' })).signed_in,
  passkey_get: (vault, frame, request) => askForPasskey(vault, { kind: 'passkey_get', frame, request }),
  passkey_create: (vault, frame, request) => askForPasskey(vault, { kind: 'passkey_create', frame, request }),
};

const overlayHandlers = (vault: Vault): Handlers<OverlayRequests> => ({
  menu_state: ({ ticket }, { tab }) => menuState(vault, ticket, tab?.id),
  menu_choose: ({ ticket, choice, masterPassword }, { tab }) => explained(chooseInMenu(vault, saves, ticket, tab?.id, choice, masterPassword)),
  save_state: ({ ticket }, { tab }) => saveState(vault, saves, ticket, tab?.id),
  save: ({ ticket, ...entered }, { tab }) => explained(save(vault, saves, ticket, tab?.id, entered)),
  save_dismiss: async ({ ticket }, { tab }) => {
    await dismissSave(saves, ticket, tab?.id);
    return null;
  },
  passkey_state: ({ ticket }, { tab }) => passkeyState(vault, ticket, tab?.id),
  passkey_choose: ({ ticket, choice, masterPassword }, { tab }) => explained(choosePasskey(vault, ticket, tab?.id, choice, masterPassword)),
});

async function explained(work: Promise<OverlayRequests['save'][1]>): Promise<OverlayRequests['save'][1]> {
  try {
    return await work;
  } catch (problem) {
    if (problem instanceof CommandFailed) return { done: false, problem: { code: problem.code, message: problem.message } };
    throw problem;
  }
}

function isKnown<Table extends object>(table: Table, kind: string): kind is keyof Table & string {
  return Object.hasOwn(table, kind);
}

async function answerContent<Kind extends keyof ContentRequests>(vault: Vault, frame: Frame, kind: Kind, input: unknown): Promise<unknown> {
  const parse = contentRequests[kind] as Parser<ContentRequests[Kind]>;
  return contentHandlers[kind](vault, frame, parse(input));
}

async function answer(message: { kind: string; input: unknown }, sender: chrome.runtime.MessageSender): Promise<unknown> {
  const vault = await restored;
  const page = ownPage(sender);
  await lockWhenUnused(vault);
  if (page || ASKED_BY_PERSON.includes(message.kind)) await vault.openWithApp();
  if (page) {
    await markUsed();
    void vault.tellAppOfUse();
    const handlers: Record<string, (input: never, sender: chrome.runtime.MessageSender) => Promise<unknown>> = page === 'popup' ? popupHandlers(vault, popupFill) : overlayHandlers(vault);
    const handler = isKnown(handlers, message.kind) ? handlers[message.kind] : undefined;
    if (!handler) throw new BadMessage(`Warden's ${page} may not ask for ${message.kind}`);
    return handler(message.input as never, sender);
  }
  const frame = frameOf(sender);
  if (!frame || !isKnown(contentRequests, message.kind)) throw new BadMessage('This sender may not ask that');
  return answerContent(vault, frame, message.kind, message.input);
}

function refusal(problem: unknown): Reply<never> {
  if (problem instanceof CommandFailed) return { ok: false, code: problem.code, message: problem.message };
  return { ok: false, code: 'failed', message: problem instanceof Error ? problem.message : 'Something went wrong.' };
}

chrome.runtime.onMessage.addListener((message: { kind: string; input: unknown }, sender, reply: (value: Reply<unknown>) => void) => {
  answer(message, sender).then((value) => reply({ ok: true, value }), (problem: unknown) => reply(refusal(problem)));
  return true;
});

chrome.alarms.onAlarm.addListener(async ({ name }) => {
  if (name === CLIPBOARD_ALARM) return clearClipboard();
  agentSignIns.listen();
  const vault = await restored;
  await lockWhenUnused(vault);
  await vault.sync();
});

chrome.tabs.onUpdated.addListener(async (tabId, change, tab) => {
  if (change.url || change.status === 'complete') await showLoginCount(await restored, tabId, tab.url ?? '');
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  saves.forget(tabId);
  await Promise.all([dropTicketsOf(tabId), forgetStandIn(tabId)]);
});

async function start(): Promise<void> {
  agentSignIns.listen();
  if (!(await chrome.alarms.get(SYNC_ALARM))) await chrome.alarms.create(SYNC_ALARM, { periodInMinutes: SYNC_MINUTES });
  await showEverywhere(await restored);
}

void start();
