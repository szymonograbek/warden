import type { FillValues, LoginPage, Role } from '../shared/messages.ts';
import { count, listOf, record, text, type Parsed } from '../shared/parse.ts';
import { isWithin } from '../shared/site.ts';
import { LoginTab } from './login_tab.ts';
import { makeStandIn } from './stand_in.ts';
import { rememberStandIn } from './stand_ins.ts';

const LONGEST_MS = 60_000;
const FORM_WITHIN_MS = 15_000;
const SEND_WITHIN_MS = 10_000;
const ANSWER_WITHIN_MS = 20_000;
const LOOK_EVERY_MS = 150;
const READY_AFTER_MS = 700;
const CHANGED_AFTER_MS = 1500;
const REFUSED_AFTER_MS = 3000;
const NOTICED_AFTER_MS = 300;

export const signInRequest = record({ id: text, address: text, site: text, username: text, password: text, codes: listOf(record({ code: text, until: count })) });
export type SignInRequest = Parsed<typeof signInRequest>;
export type SignInOutcome = 'signed_in' | 'refused' | 'needs_person' | 'no_form' | 'failed';
export type SignInAnswer = { id: string; outcome: SignInOutcome; address: string };

export type Step = 'password' | 'code' | 'username' | 'none';
type Code = SignInRequest['codes'][number];

const PERSON_WANTED = /captcha|challenge|checkpoint|verif|two.?(factor|step)|\b(2fa|mfa|otp)\b/i;

export function stepOf(roles: readonly Role[]): Step {
  return (['password', 'code', 'username'] as const).find((step) => roles.includes(step)) ?? 'none';
}

export const codeAt = (codes: readonly Code[], now: number): string | undefined => codes.filter(({ until }) => until > now).toSorted((a, b) => a.until - b.until)[0]?.code;

export function outcomeOn(page: LoginPage): SignInOutcome {
  if (page.hasCaptcha) return 'needs_person';
  if (stepOf(page.roles) !== 'none') return 'refused';
  return PERSON_WANTED.test(new URL(page.address).pathname) ? 'needs_person' : 'signed_in';
}

const stepOn = (page: LoginPage | null): Step => stepOf(page?.roles ?? []);

function pause(ms: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function findForm(tab: LoginTab, site: string, signal: AbortSignal): Promise<LoginPage | null> {
  const giveUpAt = Date.now() + FORM_WITHIN_MS;
  let { page } = await tab.look();
  let since = Date.now();
  while (Date.now() < giveUpAt) {
    await pause(LOOK_EVERY_MS, signal);
    const now = await tab.look();
    const isForm = now.page !== null && isWithin(now.page.address, site) && stepOn(now.page) !== 'none';
    if (!isForm || now.isLoading || stepOn(now.page) !== stepOn(page)) since = Date.now();
    page = now.page;
    if (Date.now() - since >= READY_AFTER_MS) return page;
  }
  return page && isWithin(page.address, site) ? page : null;
}

async function answerTo(tab: LoginTab, before: Step, signal: AbortSignal): Promise<LoginPage | null> {
  const sentAt = Date.now();
  let { page } = await tab.look();
  let since = Date.now();
  let isDone = false;
  while (!isDone) {
    await pause(LOOK_EVERY_MS, signal);
    const now = await tab.look();
    const hasChanged = now.page?.address !== page?.address || stepOn(now.page) !== stepOn(page);
    page = now.page;
    const isSame = stepOn(page) === before;
    const waited = Date.now() - sentAt;
    const isSending = before === 'password' && isSame && tab.delivery === 'waiting' && waited < SEND_WITHIN_MS;
    const isAnswering = tab.delivery === 'sent' || ((now.isLoading || tab.isWaitingForSite) && waited < ANSWER_WITHIN_MS);
    if (hasChanged || isSending || isAnswering) since = Date.now();
    isDone = Date.now() - since >= (isSame ? REFUSED_AFTER_MS : CHANGED_AFTER_MS);
  }
  return page;
}

async function submit(tab: LoginTab, site: string, step: Step, values: FillValues, signal: AbortSignal): Promise<LoginPage | null> {
  if (!(await tab.fill(site, values))) throw new Error('The form went away');
  await pause(NOTICED_AFTER_MS, signal);
  await tab.pressEnter();
  return answerTo(tab, step, signal);
}

async function signInWithin(tab: LoginTab, { address, site, username, password, codes }: SignInRequest, signal: AbortSignal): Promise<SignInOutcome> {
  const standIn = makeStandIn();
  await rememberStandIn(tab.id, standIn);
  await tab.navigate(address);
  let page = await findForm(tab, site, signal);
  if (page && stepOn(page) === 'username') {
    page = await submit(tab, site, 'username', { username }, signal);
    if (!page) return 'failed';
    if (stepOn(page) === 'username') return outcomeOn(page);
    if (stepOn(page) !== 'password') return 'needs_person';
  }
  if (!page || stepOn(page) === 'none') return page?.hasCaptcha ? 'needs_person' : 'no_form';
  if (stepOn(page) === 'code') return 'needs_person';

  await tab.swapInto({ site, standIn, password });
  const codeBeside = page.roles.includes('code') ? codeAt(codes, Date.now()) : undefined;
  page = await submit(tab, site, 'password', { username, password: standIn, ...(codeBeside ? { code: codeBeside } : {}) }, signal);
  if (tab.delivery === 'blocked') return 'failed';
  if (tab.delivery === 'waiting') return 'needs_person';
  if (!page) return 'failed';
  if (stepOn(page) !== 'code') return outcomeOn(page);

  const code = codeAt(codes, Date.now());
  if (!code || page.hasCaptcha) return 'needs_person';
  page = await submit(tab, site, 'code', { code }, signal);
  return page ? outcomeOn(page) : 'failed';
}

function unlessAborted<Value>(work: Promise<Value>, signal: AbortSignal): Promise<Value> {
  const { promise, reject } = Promise.withResolvers<never>();
  signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  return Promise.race([work, promise]);
}

export async function signIn(request: SignInRequest): Promise<SignInAnswer> {
  const { id } = request;
  if (!isWithin(request.address, request.site)) return { id, outcome: 'failed', address: '' };
  const tab = await LoginTab.open().catch(() => null);
  if (!tab) return { id, outcome: 'failed', address: '' };
  const signal = AbortSignal.any([AbortSignal.timeout(LONGEST_MS), tab.lost]);
  const outcome = await unlessAborted(signInWithin(tab, request, signal), signal).catch(() => 'failed' as const);
  await tab.close();
  return { id, outcome, address: await tab.address().catch(() => '') };
}
