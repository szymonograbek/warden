import type { FillValues, Role, ToContent } from '../shared/messages.ts';
import { count, listOf, record, text, type Parsed } from '../shared/parse.ts';
import { isWithin } from '../shared/site.ts';
import { openFills } from './app.ts';

const FORM_WITHIN_MS = 10_000;
const NEXT_STEPS_WITHIN_MS = 5 * 60_000;
const LOOK_EVERY_MS = 500;

const fillJob = record({ id: text, sites: listOf(text), username: text, password: text, codes: listOf(record({ code: text, until: count })) });
export type FillJob = Parsed<typeof fillJob>;
export type FillReport = { id: string; outcome: 'filled' | 'no_tab' | 'no_form'; address: string; filled: Role[] };

const codeAt = (codes: FillJob['codes'], now: number): string | undefined => codes.find(({ until }) => until > now)?.code;

/** What is left to fill. A form gets each value once, so a refused login isn't sent again and again. */
export function valuesLeft(job: FillJob, filled: ReadonlySet<Role>, now: number): FillValues {
  const code = codeAt(job.codes, now);
  return {
    ...(job.username && !filled.has('username') ? { username: job.username } : {}),
    ...(job.password && !filled.has('password') ? { password: job.password } : {}),
    ...(code && !filled.has('code') ? { code } : {}),
  };
}

async function tabsAt(sites: string[]): Promise<chrome.tabs.Tab[]> {
  const tabs = await chrome.tabs.query({});
  return tabs.filter(({ url }) => url !== undefined && sites.some((site) => isWithin(url, site))).toSorted((a, b) => Number(b.active) - Number(a.active) || (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0));
}

async function fillIn(tab: chrome.tabs.Tab, values: FillValues): Promise<Role[]> {
  if (tab.id === undefined) return [];
  const message: ToContent = { kind: 'fill_login', values };
  const filled: Role[] | undefined = await chrome.tabs.sendMessage(tab.id, message, { frameId: 0 }).catch(() => undefined);
  return filled ?? [];
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function fill(job: FillJob, report: (report: FillReport) => void): Promise<void> {
  const filled = new Set<Role>();
  let giveUpAt = Date.now() + FORM_WITHIN_MS;
  let address = '';
  while (Date.now() < giveUpAt) {
    const values = valuesLeft(job, filled, Date.now());
    const tabs = await tabsAt(job.sites);
    address ||= tabs[0]?.url ?? '';
    for (const tab of Object.keys(values).length > 0 ? tabs : []) {
      const now = await fillIn(tab, values);
      if (now.length === 0) continue;
      if (filled.size === 0) {
        report({ id: job.id, outcome: 'filled', address: tab.url ?? '', filled: now });
        giveUpAt = Date.now() + NEXT_STEPS_WITHIN_MS;
      }
      now.forEach((role) => filled.add(role));
      break;
    }
    if (filled.has('password') && (filled.has('code') || job.codes.length === 0)) return;
    await pause(LOOK_EVERY_MS);
  }
  if (filled.size === 0) report({ id: job.id, outcome: address ? 'no_form' : 'no_tab', address, filled: [] });
}

/** Fills logins that the `warden` program on this computer got for an agent. */
export class AgentFills {
  #port: chrome.runtime.Port | null = null;

  listen(): void {
    if (this.#port) return;
    const port = openFills((message) => {
      void fill(fillJob(message), (report) => {
        if (this.#port === port) port.postMessage(report);
      });
    }, () => {
      this.#port = null;
    });
    this.#port = port;
  }
}
