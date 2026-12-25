import { isWithin } from '../shared/site.ts';

const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const LOWER = 'abcdefghijklmnopqrstuvwxyz';
const DIGITS = '0123456789';
const LENGTH = 24;

type BytePerCharacter = string;
export type Sending = { url: string; method: string; contentType: string; body: BytePerCharacter | null; repeatsPassword: boolean };
export type Verdict = { kind: 'pass' } | { kind: 'block' } | { kind: 'swap'; body: BytePerCharacter };
export type Secret = { site: string; standIn: string; password: string };

export function standInFrom(random: Uint32Array): string {
  const pick = (from: string, index: number): string => from.charAt((random[index] ?? 0) % from.length);
  return Array.from({ length: LENGTH }, (_, index) => pick([UPPER, LOWER, DIGITS][index] ?? UPPER + LOWER + DIGITS, index)).join('');
}

export const makeStandIn = (): string => standInFrom(crypto.getRandomValues(new Uint32Array(LENGTH)));

const bytesOf = (text: string): BytePerCharacter => String.fromCharCode(...new TextEncoder().encode(text));

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function textsIn(json: unknown): string[] {
  if (typeof json === 'string') return [json];
  if (typeof json !== 'object' || json === null) return [];
  return Object.values(json).flatMap(textsIn);
}

function escapedForEachLayer(around: string, secret: Secret): string {
  const holder = textsIn(parsedJson(around)).find((text) => text.includes(secret.standIn));
  if (holder === undefined) return secret.password;
  return JSON.stringify(escapedForEachLayer(holder, secret)).slice(1, -1);
}

const formEncoded = (value: string): string => new URLSearchParams([['', value]]).toString().slice(1);

function withPassword(body: string, contentType: string, secret: Secret): string | null {
  const type = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  const put = (text: string, value: string): string => text.replaceAll(secret.standIn, () => value);
  if (type === 'application/x-www-form-urlencoded') {
    const pairs = body.split('&').map((pair) => put(pair, formEncoded(escapedForEachLayer([...new URLSearchParams(pair).values()][0] ?? '', secret))));
    return pairs.join('&');
  }
  if (type === 'multipart/form-data') return put(body, bytesOf(secret.password));
  if (type === '' || type.startsWith('text/')) return put(body, bytesOf(escapedForEachLayer(body, secret)));
  const isJson = type.endsWith('/json') || type.endsWith('+json');
  return isJson && parsedJson(body) !== undefined ? put(body, bytesOf(escapedForEachLayer(body, secret))) : null;
}

export function judge(sending: Sending, secret: Secret, isSent: boolean): Verdict {
  const { url, method, contentType, body } = sending;
  const isOnSite = isWithin(url, secret.site);
  if (sending.repeatsPassword) return isOnSite || method === 'GET' || method === 'HEAD' ? { kind: 'pass' } : { kind: 'block' };
  if (isSent || !isOnSite || (method !== 'POST' && method !== 'PUT') || !body?.includes(secret.standIn)) return { kind: 'pass' };
  const swapped = withPassword(body, contentType, secret);
  return swapped === null ? { kind: 'pass' } : { kind: 'swap', body: swapped };
}
