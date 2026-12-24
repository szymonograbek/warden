import { CommandFailed } from '../bridge.ts';
import type { PasskeySite } from '../commands.ts';
import type { Frame } from './frames.ts';

const LONGEST_WAIT_MS = 3000;
const NO_LIST = '';
const lists = new Map<string, Promise<string>>();

async function fetchList(rpId: string): Promise<string> {
  const response = await fetch(`https://${rpId}/.well-known/webauthn`, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(LONGEST_WAIT_MS) });
  const isJson = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() === 'application/json';
  if (response.status !== 200 || !isJson || !response.url.startsWith('https://')) throw new Error(`${rpId} publishes no list`);
  return response.text();
}

function publishedList(rpId: string): Promise<string> {
  const known = lists.get(rpId);
  if (known) return known;
  const asked = fetchList(rpId).catch(() => {
    lists.delete(rpId);
    return NO_LIST;
  });
  lists.set(rpId, asked);
  return asked;
}

export async function runForPasskeySite<Result>(frame: Frame, rpId: string, run: (site: PasskeySite) => Promise<Result>): Promise<Result> {
  const site = { rp_id: rpId, origin: frame.origin };
  try {
    return await run(site);
  } catch (problem) {
    if (!(problem instanceof CommandFailed) || problem.code !== 'needs_related_origins') throw problem;
  }
  return run({ ...site, related_origins: await publishedList(rpId) });
}
