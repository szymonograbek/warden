import { describe, expect, test } from 'bun:test';
import type { Role } from '../src/shared/messages.ts';
import { isWithin } from '../src/shared/site.ts';
import { codeAt, outcomeOn, stepOf } from '../src/worker/sign_in.ts';
import { judge, makeStandIn, type Sending } from '../src/worker/stand_in.ts';

const STAND_IN = 'Wd7standInstandInstandIn';
const AWKWARD = 'p&=+% "\\/ł🦊$&$1';
const secret = { site: 'shop.test', standIn: STAND_IN, password: AWKWARD };
const FORM = 'application/x-www-form-urlencoded';

const sending = (changes: Partial<Sending>): Sending => ({ url: 'https://www.shop.test/login', method: 'POST', contentType: FORM, body: `user=me&pass=${STAND_IN}`, repeatsPassword: false, ...changes });

function sentBody(contentType: string, body: string): string {
  const verdict = judge(sending({ contentType, body }), secret, false);
  if (verdict.kind !== 'swap') throw new Error(`Expected a swap, got ${verdict.kind}`);
  return new TextDecoder().decode(Uint8Array.from(verdict.body, (byte) => byte.charCodeAt(0)));
}

describe('the site reads the real password from', () => {
  test('a form', () => {
    const read = new URLSearchParams(sentBody(FORM, `user=a%26b&pass=${STAND_IN}&next=%2F`));
    expect([...read]).toEqual([['user', 'a&b'], ['pass', AWKWARD], ['next', '/']]);
  });

  test('JSON inside a form field', () => {
    const read = new URLSearchParams(sentBody(`${FORM};charset=UTF-8`, `q=${encodeURIComponent(JSON.stringify(['me', STAND_IN]))}`));
    expect(JSON.parse(read.get('q') ?? '')).toEqual(['me', AWKWARD]);
  });

  test('JSON, with other text kept', () => {
    const read = JSON.parse(sentBody('application/json', String.fromCharCode(...new TextEncoder().encode(JSON.stringify({ user: 'żółw', input: { password: STAND_IN } })))));
    expect(read).toEqual({ user: 'żółw', input: { password: AWKWARD } });
  });

  test('JSON inside a JSON text', () => {
    const read = JSON.parse(sentBody('text/plain;charset=UTF-8', JSON.stringify({ variables: JSON.stringify({ password: STAND_IN }) })));
    expect(JSON.parse(read.variables)).toEqual({ password: AWKWARD });
  });

  test('a multipart form', () => {
    const part = (value: string): string => `--b\r\nContent-Disposition: form-data; name="password"\r\n\r\n${value}\r\n--b--\r\n`;
    expect(sentBody('multipart/form-data; boundary=b', part(STAND_IN))).toBe(part(AWKWARD));
  });
});

describe('the password is not put', () => {
  const passes: [string, Partial<Sending>][] = [
    ['into another site', { url: 'https://shop.test.evil.test/login' }],
    ['into a site whose name ends alike', { url: 'https://myshop.test/login' }],
    ['into plain http', { url: 'http://shop.test/login' }],
    ['into a GET', { method: 'GET' }],
    ['into an address', { url: `https://shop.test/?p=${STAND_IN}`, body: 'user=me' }],
    ['into a body Chrome does not show', { body: null }],
    ['into a format that counts its bytes', { contentType: 'application/grpc-web+proto' }],
  ];
  for (const [name, changes] of passes) test(name, () => expect(judge(sending(changes), secret, false)).toEqual({ kind: 'pass' }));

  test('into a second request', () => expect(judge(sending({}), secret, true)).toEqual({ kind: 'pass' }));
});

test('a redirect that repeats the password may only stay on the site', () => {
  const redirected = (url: string, method: string): string => judge(sending({ url, method, repeatsPassword: true }), secret, true).kind;
  expect(redirected('https://evil.test/', 'POST')).toBe('block');
  expect(redirected('http://shop.test/', 'POST')).toBe('block');
  expect(redirected('https://id.shop.test/', 'POST')).toBe('pass');
  expect(redirected('https://evil.test/', 'GET')).toBe('pass');
});

test('a site is its own host and the ones below it, over https', () => {
  const fits = ['https://reddit.com/', 'https://www.reddit.com:8443/login', 'https://REDDIT.com'];
  const others = ['http://reddit.com/', 'https://notreddit.com/', 'https://reddit.com.evil.test/', 'https://reddit.com@evil.test/', 'about:blank', ''];
  expect(fits.filter((address) => !isWithin(address, 'reddit.com'))).toEqual([]);
  expect(others.filter((address) => isWithin(address, 'reddit.com'))).toEqual([]);
});

test('a stand-in has upper and lower case, digits and nothing to encode, and is new each time', () => {
  const made = makeStandIn();
  expect(made).toMatch(/^(?=.*[A-Z])(?=.*[a-z])(?=.*[0-9])[A-Za-z0-9]{24}$/);
  expect(makeStandIn()).not.toBe(made);
});

test('the code that ends soonest and still works is used', () => {
  const codes = [{ code: 'later', until: 90 }, { code: 'gone', until: 30 }, { code: 'now', until: 60 }];
  expect(codeAt(codes, 30)).toBe('now');
  expect(codeAt(codes, 90)).toBeUndefined();
});

test('what the page shows after sending decides the outcome', () => {
  const after = (roles: Role[], path = '/', hasCaptcha = false): string => outcomeOn({ address: `https://shop.test${path}`, roles, hasCaptcha });
  expect(after([])).toBe('signed_in');
  expect(after(['username', 'password'])).toBe('refused');
  expect(after(['code'])).toBe('refused');
  expect(after(['password'], '/', true)).toBe('needs_person');
  expect(after([], '/login/challenge')).toBe('needs_person');
  expect(stepOf(['username', 'password'])).toBe('password');
});
