import type { PasskeySite } from '../commands.ts';
import type { Frame } from './frames.ts';

const LONGEST_WAIT_MS = 3000;
const lists = new Map<string, Promise<string | undefined>>();

async function fetchList(rpId: string): Promise<string | undefined> {
  const address = `https://${rpId}/.well-known/webauthn`;
  if (!URL.canParse(address) || new URL(address).host !== rpId) return undefined;
  const response = await fetch(address, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(LONGEST_WAIT_MS) });
  const isJson = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() === 'application/json';
  return response.status === 200 && isJson && response.url.startsWith('https://') ? response.text() : undefined;
}

function publishedList(rpId: string): Promise<string | undefined> {
  const known = lists.get(rpId);
  if (known) return known;
  const asked = fetchList(rpId).catch(() => {
    lists.delete(rpId);
    return undefined;
  });
  lists.set(rpId, asked);
  return asked;
}

/** What the core needs to judge whether a page may use the passkeys of `rpId`, which may be another domain that lists the page. */
export async function passkeySite(frame: Frame, rpId: string): Promise<PasskeySite> {
  const site = { rp_id: rpId, origin: frame.origin };
  const { hostname } = new URL(frame.origin);
  if (hostname === rpId || hostname.endsWith(`.${rpId}`)) return site;
  const list = await publishedList(rpId);
  return list === undefined ? site : { ...site, related_origins: list };
}
