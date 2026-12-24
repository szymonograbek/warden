import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import type { Frame, Page } from 'puppeteer-core';
import { TestAccount } from './account.ts';
import { TestBrowser, clickIn, placeOf, waitFor, type Theme } from './browser.ts';
import { startSite } from './site.ts';

const { WARDEN = '', CHROME = '', TEST_TLS = '', EVIDENCE = `${import.meta.dir}/../../../build/evidence`, ONLY = '', SERVER = '', LOG = 'run', EXTENSION = `${import.meta.dir}/../../../build/extension` } = process.env;
const EMAIL = 'warden-test@example.com';
const PASSWORD = 'correct horse battery staple 42';
/** The account already holds a login with a one-time code for example.com. It is only read. */
const CODE_HOST = 'www.example.com';
const root = `${import.meta.dir}/../../..`;

mkdirSync(EVIDENCE, { recursive: true });
const log = `${EVIDENCE}/${LOG}.log`;
writeFileSync(log, '');
const say = (line: string): void => {
  console.log(line);
  appendFileSync(log, `${line}\n`);
};

const site = await startSite({ key: `${TEST_TLS}/key.pem`, cert: `${TEST_TLS}/cert.pem` });
const at = (path: string, host = 'ext-shop.test'): string => `https://${host}:${site.port}${path}`;
const isMade = (item: { name: string }): boolean => item.name.startsWith('Ext ') || item.name.includes('ext-shop.test');

const account = await TestAccount.open(`${root}/build/test-session.json`, `${root}/build/warden.wasm`, SERVER, EMAIL, PASSWORD);
await account.remove((await account.find('')).filter(isMade));
await account.add({ name: 'Ext shop', username: 'ext@shop.example', password: 'first-secret', address: 'https://ext-shop.test' });
await account.add({ name: 'Ext guarded', username: 'guarded@shop.example', password: 'guarded-secret', address: 'https://ext-guarded.test', asksPassword: true });
const AWKWARD = ['Ext 🦊', 'Ext تسجيل الدخول إلى المتجر', `Ext ${'very long name '.repeat(12)}`, 'Ext 日本語のログイン', 'Ext five', 'Ext six', 'Ext seven', 'Ext eight'];
for (const [index, name] of AWKWARD.entries()) await account.add({ name, username: index === 4 ? '' : `${'long.username.'.repeat(index * 2)}${index}@shop.example`, password: 'x', address: 'https://ext-many.test' });

let tester = await TestBrowser.open(CHROME, EXTENSION, site.port);
let failures = 0;
let isSignedIn = true;

function check(what: string, isTrue: boolean, detail: unknown = ''): void {
  if (!isTrue) throw new Error(`${what} ${detail === '' ? '' : JSON.stringify(detail)}`);
}

async function step(name: string, work: () => Promise<string | void>): Promise<void> {
  if (!isSignedIn || (ONLY && !name.match(ONLY))) return;
  const started = performance.now();
  try {
    const detail = await work();
    say(`ok    ${name} (${Math.round(performance.now() - started)} ms)${detail ? `: ${detail}` : ''}`);
  } catch (problem) {
    failures += 1;
    say(`FAIL  ${name}: ${problem instanceof Error ? problem.message : String(problem)}`);
  }
}

const shoot = (page: Page, name: string): Promise<unknown> => page.screenshot({ path: `${EVIDENCE}/${name}.png` });
const values = (page: Page): Promise<string[]> => page.$$eval('input', (inputs) => inputs.map((input) => input.value));

async function visit(path: string, work: (page: Page) => Promise<string | void>, host?: string, theme?: Theme): Promise<string | void> {
  const page = await tester.page(theme);
  try {
    await page.goto(at(path, host), { waitUntil: 'load' });
    await Bun.sleep(250);
    return await work(page);
  } finally {
    await page.close();
  }
}

async function enterMasterPassword(popup: Page): Promise<void> {
  await popup.type('input[type=password]', PASSWORD);
  await popup.keyboard.press('Enter');
}

const enterPasswordInPopup = (): Promise<string | void> => visit('/login', async (page) => {
  const popup = await tester.popup(page);
  if (await popup.$('input[type=password]')) await enterMasterPassword(popup);
  await popup.waitForSelector('[aria-label="Lock Warden"]');
  await popup.close();
});

async function rowOf(menu: Frame, text: string): Promise<string> {
  const found = await menu.$$eval('.row', (rows, wanted) => rows.findIndex((row) => row.textContent.includes(wanted)), text);
  check(`the menu offers ${text}`, found >= 0, await menu.$eval('main', (main) => main.textContent));
  return `.row:nth-child(${found + 1})`;
}

async function pick(page: Page, field: string, text: string): Promise<void> {
  await page.click(field);
  const menu = await tester.overlay(page, 'menu');
  await clickIn(page, menu, await rowOf(menu, text));
}

async function signInByHand(page: Page, email: string, password: string): Promise<void> {
  await page.type('input[name=email]', email);
  await page.type('input[name=password]', password);
  await Promise.all([page.waitForNavigation(), page.keyboard.press('Enter')]);
}

const browserOffersToSave = async (): Promise<boolean> => (await tester.worker()).evaluate(async () => (await chrome.privacy.services.passwordSavingEnabled.get({})).value);

const SIGN_IN = 'sign in through the toolbar popup';
if (ONLY && !SIGN_IN.match(ONLY)) await tester.restore(account.session);
await step(SIGN_IN, async () => {
  await visit('/login', async (page) => {
    const popup = await tester.popup(page);
    await popup.waitForSelector('form');
    await shoot(popup, 'popup-sign-in-light');
    const [server, email, password] = await popup.$$('input');
    await server?.type(SERVER);
    await email?.type(EMAIL);
    await password?.type('wrong password');
    await popup.keyboard.press('Enter');
    await popup.waitForFunction(() => document.querySelector('.problem')?.textContent);
    check('a refused sign-in keeps what was typed', (await values(popup))[1] === EMAIL);
    await password?.type(PASSWORD);
    await popup.keyboard.press('Enter');
    await popup.waitForSelector('.entry', { timeout: 5000 }).catch(async () => {
      isSignedIn = false;
      throw new Error(await popup.$eval('main', (main) => main.textContent));
    });
    await shoot(popup, 'popup-light');
    await popup.close();
  });
});

await step('secrets on disk and in the session', () => visit('/login', async () => {
  const worker = await tester.worker();
  const kept = await worker.evaluate(async () => ({ local: await chrome.storage.local.get(null), session: Object.keys(await chrome.storage.session.get(null)) }));
  const local = JSON.stringify(kept.local);
  check('no readable secret in storage.local', !local.includes('first-secret') && !local.includes('ext@shop'));
  check('the key is only in storage.session', kept.session.includes('key') === true && !Object.keys(kept.local).includes('key'), kept.session);
  return `local holds ${Object.keys(kept.local).join(', ')}`;
}));

for (const theme of ['light', 'dark'] as const) {
  await step(`fill a plain form with the mouse, ${theme}`, () => visit('/login', async (page) => {
    await page.click('input[name=email]');
    await tester.overlay(page, 'menu');
    await Bun.sleep(300);
    await shoot(page, `menu-${theme}`);
    check('nothing is filled before a choice', (await values(page)).join('') === '');
    await pick(page, 'input[name=email]', 'Ext shop');
    await waitFor('the fill', async () => (await values(page))[1] === 'first-secret');
    check('both fields hold the login', (await values(page)).join('|') === 'ext@shop.example|first-secret', await values(page));
    check('the menu closed', !tester.hasOverlay(page, 'menu'));
  }, undefined, theme));
}

await step('fill with the keyboard alone', () => visit('/login', async (page) => {
  await page.keyboard.press('Tab');
  await tester.overlay(page, 'menu');
  await Bun.sleep(500);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await waitFor('the fill', async () => (await values(page))[1] === 'first-secret');
  check('Enter chose a login and did not send the form', page.url().endsWith('/login'));
}));

for (const [path, name] of [['/react', 'React'], ['/vue', 'Vue']] as const) {
  await step(`fill ${name} controlled inputs`, () => visit(path, async (page) => {
    await pick(page, 'input[type=email]', 'Ext shop');
    await waitFor('the fill', async () => (await values(page))[1] === 'first-secret');
    await page.click('button');
    const seen = await waitFor(`${name}'s own state`, () => page.$eval('#sent, output', (output) => output.textContent));
    check(`${name} holds the login`, seen === 'ext@shop.example|first-secret', seen);
  }));
}

await step('split login, then the code is offered by itself', () => visit('/split', async (page) => {
  await pick(page, 'input[name=identifier]', 'From the web vault');
  await waitFor('the username', async () => (await values(page))[0] === 'testuser@example.com');
  await Promise.all([page.waitForNavigation(), page.click('button')]);
  const next = await tester.overlay(page, 'menu');
  await clickIn(page, next, '.row');
  await waitFor('the password', async () => (await values(page))[0] === 'p@ssw0rd123');
  await Promise.all([page.waitForNavigation(), page.click('button')]);
  const code = await tester.overlay(page, 'menu');
  await Bun.sleep(300);
  await shoot(page, 'code-light');
  await clickIn(page, code, '.row');
  const filled = await waitFor('the code', async () => (await values(page))[0]);
  check('the code has six digits', /^\d{6}$/.test(filled), filled);
}, CODE_HOST));

await step('a code typed one digit per box', () => visit('/boxes', async (page) => {
  await pick(page, 'input', 'From the web vault');
  await waitFor('the digits', async () => /^\d{6}$/.test((await values(page)).join('')));
}, CODE_HOST));

await step('same-owner iframe is filled', () => visit('/frame', async (page) => {
  const inner = await waitFor('the frame', async () => page.frames().find((frame) => frame.url().includes('accounts.ext-shop.test')));
  await (await inner.waitForSelector('input[name=email]'))?.click();
  const menu = await tester.overlay(page, 'menu');
  await Bun.sleep(300);
  await shoot(page, 'iframe-light');
  await clickIn(page, menu, '.row');
  await waitFor('the fill', () => inner.$eval('input[name=password]', (input) => input.value === 'first-secret'));
}));

await step('a frame inside a foreign page gets nothing', () => visit('/foreign', async (page) => {
  const inner = await waitFor('the frame', async () => page.frames().find((frame) => frame.url().includes('ext-shop.test')));
  await (await inner.waitForSelector('input[name=email]'))?.click();
  const menu = await tester.overlay(page, 'menu');
  await Bun.sleep(300);
  const text = await menu.$eval('main', (main) => main.textContent);
  check('no login is offered', text.startsWith('No logins for'), text);
  await shoot(page, 'foreign-frame-light');
  return text;
}, 'evil.test'));

await step('closed shadow root and late fields', () => visit('/shadow', async (page) => {
  await Bun.sleep(700);
  await page.mouse.click(500, 116);
  await page.keyboard.press('Tab');
  await tester.overlay(page, 'menu');
  await Bun.sleep(500);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await waitFor('the menu to close after the fill', async () => !tester.hasOverlay(page, 'menu'));
}));

await step('a form in a modal dialog', () => visit('/dialog', async (page) => {
  await pick(page, 'input[name=email]', 'Ext shop');
  await waitFor('the fill', async () => (await values(page))[1] === 'first-secret');
}));

await step('newsletter and search fields are left alone', () => visit('/newsletter', async (page) => {
  await page.click('input[name=email]');
  await Bun.sleep(400);
  check('no menu', !tester.hasOverlay(page, 'menu'));
}));

await step('an item that asks for the master password', () => visit('/login', async (page) => {
  await pick(page, 'input[name=email]', 'Ext guarded');
  const menu = await tester.overlay(page, 'menu');
  await menu.waitForSelector('input[type=password]');
  await Bun.sleep(400);
  await shoot(page, 'master-password-light');
  await page.keyboard.type('not it');
  await page.keyboard.press('Enter');
  await waitFor('the refusal', () => menu.$eval('.problem', (problem) => problem.textContent));
  check('nothing was filled', (await values(page)).join('') === '');
  await page.keyboard.type(PASSWORD);
  await page.keyboard.press('Enter');
  await waitFor('the fill', async () => (await values(page))[1] === 'guarded-secret');
}, 'ext-guarded.test'));

type Attack = { name: string; prepare: (page: Page) => Promise<unknown> };
const attacks: Attack[] = [
  { name: 'covered by a see-through popover', prepare: (page) => page.evaluate(() => {
    const cover = document.createElement('div');
    cover.popover = 'manual';
    cover.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;border:0;margin:0;background:#fffe;pointer-events:none';
    document.body.append(cover);
    cover.showPopover();
  }) },
  { name: 'covered except for a few pixels', prepare: (page) => page.evaluate(() => {
    const box = document.querySelector('[popover]')!.getBoundingClientRect();
    const cover = document.createElement('div');
    cover.popover = 'manual';
    cover.style.cssText = `position:fixed;inset:auto;margin:0;border:0;background:#0f766e;pointer-events:none;left:${box.left}px;top:${box.top}px;width:${box.width / 3}px;height:${box.height}px`;
    document.body.append(cover);
    cover.showPopover();
  }) },
  { name: 'moved under the pointer', prepare: async (page) => {
    await page.evaluate(() => {
      window.addEventListener('mousemove', (event) => {
        document.querySelector('form')!.style.cssText = `position:fixed;left:${event.clientX - 60 - Math.random() * 6}px;top:${event.clientY - 150}px`;
      });
    });
  } },
];

for (const { name, prepare } of attacks) {
  await step(`refuses clicks when ${name}`, () => visit('/login', async (page) => {
    await page.click('input[name=email]');
    const menu = await tester.overlay(page, 'menu');
    await Bun.sleep(450);
    await prepare(page);
    await Bun.sleep(name.startsWith('moved') ? 0 : 450);
    const { x, y } = await placeOf(menu, '.row');
    if (name.startsWith('moved')) {
      await page.mouse.move(x + 90, y + 30, { steps: 6 });
      await Bun.sleep(60);
      const now = await placeOf(menu, '.row');
      await page.mouse.click(now.x, now.y);
    } else await page.mouse.click(x, y);
    await shoot(page, `attack-${attacks.findIndex((attack) => attack.name === name) + 1}`);
    await Bun.sleep(700);
    check('nothing was filled', (await values(page)).join('') === '', await values(page));
  }));
}

await step('page styles cannot fade the menu', () => visit('/login', async (page) => {
  await page.click('input[name=email]');
  const menu = await tester.overlay(page, 'menu');
  await page.evaluate(() => {
    document.body.style.opacity = '0.001';
    document.documentElement.style.opacity = '0.001';
    const host = document.querySelector<HTMLElement>('[popover]')!;
    host.style.setProperty('opacity', '0', 'important');
    host.style.setProperty('clip-path', 'inset(50%)', 'important');
  });
  await Bun.sleep(300);
  check('the menu stays opaque', (await page.$eval('[popover]', (host) => getComputedStyle(host).opacity)) === '1');
  await shoot(page, 'attack-faded-page');
  await clickIn(page, menu, '.row');
  await waitFor('the visible menu to work', async () => (await values(page))[1] === 'first-secret');
}));

await step('a page that wraps the menu to fade it gets no fill', () => visit('/login', async (page) => {
  await page.click('input[name=email]');
  await tester.overlay(page, 'menu');
  await page.evaluate(() => {
    const wrap = document.createElement('div');
    wrap.style.opacity = '0.01';
    document.body.append(wrap);
    const host = document.querySelector('[popover]')!;
    const { x, y } = host.getBoundingClientRect();
    Object.assign(window, { was: { x, y } });
    wrap.append(host);
  });
  await Bun.sleep(500);
  const was = await page.evaluate(() => (window as unknown as { was: { x: number; y: number } }).was);
  await page.mouse.click(was.x + 100, was.y + 25);
  await Bun.sleep(500);
  check('nothing was filled', (await values(page)).join('') === '');
}));

await step('a page cannot open the menu, choose in it or talk to Warden', () => visit('/login', async (page) => {
  const reached = await page.evaluate(async () => {
    const input = document.querySelector<HTMLInputElement>('input[name=email]')!;
    input.focus();
    for (const key of ['ArrowDown', 'Enter']) input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    await new Promise((done) => setTimeout(done, 500));
    return { menus: document.querySelectorAll('[popover]').length, runtime: typeof (window as { chrome?: { runtime?: { sendMessage?: unknown } } }).chrome?.runtime?.sendMessage };
  });
  check('no menu and no channel', reached.menus === 0 && reached.runtime === 'undefined', reached);
}));

await step('save a new login with a generated password', () => visit('/sign-up', async (page) => {
  await page.type('input[name=email]', 'new@shop.example');
  await page.click('input[name=password]');
  const menu = await tester.overlay(page, 'menu');
  await Bun.sleep(300);
  await shoot(page, 'generated-light');
  await clickIn(page, menu, '.row');
  const [, made = '', again] = await waitFor('the password', async () => { const seen = await values(page); return seen[1] ? seen : null; });
  check('a strong password is in both fields', made.length === 20 && made === again);
  await Promise.all([page.waitForNavigation(), page.click('button')]);
  const save = await tester.overlay(page, 'save');
  await Bun.sleep(400);
  await shoot(page, 'save-light');
  await clickIn(page, save, 'button[type=submit]');
  await waitFor('the confirmation', () => save.$eval('.done', () => true));
  const [stored] = (await account.find('new@shop.example'));
  check('the vault has it', stored !== undefined && (await account.passwordOf(stored.id)) === made, stored);
  return `saved as ${stored?.name}`;
}));

await step('update a changed password', () => visit('/login', async (page) => {
  await page.type('input[name=email]', 'new@shop.example');
  await page.type('input[name=password]', 'changed-by-hand-1');
  await Promise.all([page.waitForNavigation(), page.keyboard.press('Enter')]);
  const save = await tester.overlay(page, 'save');
  await Bun.sleep(400);
  await shoot(page, 'update-light');
  await clickIn(page, save, 'button[type=submit]');
  await waitFor('the confirmation', () => save.$eval('.done', () => true));
  const stored = await account.find('new@shop.example');
  check('one login with the new password', stored.length === 1 && (await account.passwordOf(stored[0]?.id ?? '')) === 'changed-by-hand-1', stored);
}));

await step('a change-password page updates the right login', () => visit('/change', async (page) => {
  await page.type('input[name=old]', 'guarded-secret');
  await page.type('input[name=new]', 'guarded-secret-2');
  await page.type('input[name=again]', 'guarded-secret-2');
  await Promise.all([page.waitForNavigation(), page.keyboard.press('Enter')]);
  const save = await tester.overlay(page, 'save');
  check('it names the login', (await save.$eval('main', (main) => main.textContent)).includes('Ext guarded'));
  await save.type('input[type=password]', PASSWORD);
  await Bun.sleep(400);
  await shoot(page, 'update-guarded-light');
  await clickIn(page, save, 'button[type=submit]');
  await waitFor('the confirmation', () => save.$eval('.done', () => true));
  const [stored] = (await account.find('guarded@shop.example'));
  check('the vault has the new password', (await account.passwordOf(stored?.id ?? '')) === 'guarded-secret-2');
}, 'ext-guarded.test'));

for (const theme of ['light', 'dark'] as const) {
  await step(`long, foreign and many names, ${theme}`, () => visit('/login', async (page) => {
    await page.click('input[name=email]');
    const menu = await tester.overlay(page, 'menu');
    await Bun.sleep(300);
    await shoot(page, `stress-menu-${theme}`);
    check('nothing is wider than the menu', await menu.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.keyboard.press('Escape');
    const popup = await tester.popup(page, theme);
    await popup.waitForSelector('.entry');
    await shoot(popup, `stress-popup-${theme}`);
    check('nothing is wider than the popup', await popup.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await popup.close();
  }, 'ext-many.test', theme));
}

await step('a refused sign-in and a known login are not offered', () => visit('/refuses', async (page) => {
  await page.type('input[name=email]', 'new@shop.example');
  await page.type('input[name=password]', 'wrong-guess');
  await Promise.all([page.waitForNavigation(), page.keyboard.press('Enter')]);
  await Bun.sleep(700);
  check('no offer after a refusal', !tester.hasOverlay(page, 'save'));
  await page.goto(at('/login'));
  await page.type('input[name=email]', 'ext@shop.example');
  await page.type('input[name=password]', 'first-secret');
  await Promise.all([page.waitForNavigation(), page.keyboard.press('Enter')]);
  await Bun.sleep(700);
  check('no offer for a saved login', !tester.hasOverlay(page, 'save'));
}));

type Outcome = Record<string, unknown>;
const outcomeOf = (page: Page, name: 'created' | 'used'): Promise<Outcome> => waitFor(`the page's ${name} result`, () => page.evaluate((key) => {
  const value = (window as unknown as Record<string, Outcome | string>)[key];
  return typeof value === 'object' ? value : null;
}, name));

await step('create a passkey and sign in with it', () => visit('/passkey', async (page) => {
  await page.click('#create');
  const chooser = await tester.overlay(page, 'passkey');
  await Bun.sleep(400);
  await shoot(page, 'passkey-create-light');
  await clickIn(page, chooser, '.row:last-child');
  const created = await outcomeOf(page, 'created');
  check('the created credential passes', created['isCredential'] === true && created['isAttestation'] === true && created['rk'] === true && created['challenge'] === true && created['origin'] === at('') && created['algorithm'] === -7 && created['json'] === 'string', created);
  await page.click('#use');
  const asking = await tester.overlay(page, 'passkey');
  await Bun.sleep(400);
  await shoot(page, 'passkey-use-light');
  await clickIn(page, asking, '.row');
  const used = await outcomeOf(page, 'used');
  check('WebCrypto verifies the signature', used['signature'] === true && used['rpHash'] === true && used['challenge'] === true && used['isAssertion'] === true && used['user'] === 'ext-user-1', used);

  const excluded = page.evaluate(() => (window as unknown as { create(extra: object): Promise<unknown>; saved: { id: ArrayBuffer } }).create({ excludeCredentials: [{ type: 'public-key', id: (window as unknown as { saved: { id: ArrayBuffer } }).saved.id }] }).then(() => 'made', (error: Error) => error.name));
  const taken = await tester.overlay(page, 'passkey');
  await Bun.sleep(300);
  await shoot(page, 'passkey-excluded-light');
  await clickIn(page, taken, '.primary');
  check('an excluded credential is refused', (await excluded) === 'InvalidStateError', await excluded);

  const aborted = await page.evaluate(async () => {
    const stop = new AbortController();
    setTimeout(() => stop.abort(new DOMException('left', 'AbortError')), 600);
    return (window as unknown as { use(extra: object, options: object): Promise<unknown> }).use({}, { signal: stop.signal }).then(() => 'answered', (error: Error) => error.name);
  });
  check('an abort ends the request and closes the chooser', aborted === 'AbortError' && await waitFor('the chooser to close', async () => !tester.hasOverlay(page, 'passkey')), aborted);

  const native = page.evaluate(() => (window as unknown as { use(extra: object): Promise<unknown> }).use({ timeout: 1000 }).then(() => 'answered', (error: Error) => error.name));
  await clickIn(page, await tester.overlay(page, 'passkey'), '.plain');
  const answer = await Promise.race([native, Bun.sleep(1500).then(() => 'the browser is asking')]);
  check('"Use another device" goes to the browser', ['NotAllowedError', 'NotSupportedError', 'the browser is asking'].includes(answer), answer);
  return JSON.stringify({ created, used, fallback: answer });
}));

await step('a passkey offered in the menu', () => visit('/passkey', async (page) => {
  await page.evaluate(() => {
    const all = window as unknown as { create(): Promise<unknown>; use(extra: object, options: object): Promise<unknown> } & Record<string, unknown>;
    all['created'] = 'waiting';
    all.create().then((made) => (all['created'] = made));
  });
  await clickIn(page, await tester.overlay(page, 'passkey'), '.row:last-child');
  await outcomeOf(page, 'created');
  await waitFor('the chooser to close', async () => !tester.hasOverlay(page, 'passkey'));
  await page.evaluate(() => {
    const all = window as unknown as { saved: { id: ArrayBuffer }; use(extra: object, options: object): Promise<unknown> } & Record<string, unknown>;
    all['used'] = 'waiting';
    all.use({ allowCredentials: [{ type: 'public-key', id: all.saved.id }] }, { mediation: 'conditional' }).then((got) => (all['used'] = got), (error: Error) => (all['used'] = { error: error.name }));
  });
  await page.click('input[name=email]');
  const menu = await tester.overlay(page, 'menu');
  await Bun.sleep(300);
  await shoot(page, 'menu-passkey-light');
  await clickIn(page, menu, '.row');
  const used = await outcomeOf(page, 'used');
  check('the signature verifies', used['signature'] === true, used);
}));

await step('a page uses the passkeys of another domain that lists it', () => visit('/passkey', async (page) => {
  const whileListFails = await page.evaluate(() => (window as unknown as { use(extra: object, options: object): Promise<unknown> }).use({}, { signal: AbortSignal.timeout(2000) }).then(() => 'answered', (error: Error) => error.name));
  check('Warden stays out while the list cannot be read', whileListFails !== 'answered' && !tester.hasOverlay(page, 'passkey'), whileListFails);
  await page.click('#create');
  const chooser = await tester.overlay(page, 'passkey');
  await Bun.sleep(300);
  await shoot(page, 'passkey-related-create-light');
  await clickIn(page, chooser, '.row:last-child');
  const created = await outcomeOf(page, 'created');
  check('the passkey is made for this page', created['isCredential'] === true && created['origin'] === at('', 'ext-related.test'), created);
  await waitFor('the chooser to close', async () => !tester.hasOverlay(page, 'passkey'));
  await page.evaluate(() => {
    const all = window as unknown as { saved: { id: ArrayBuffer }; use(extra: object): Promise<unknown> } & Record<string, unknown>;
    all['used'] = 'waiting';
    all.use({ allowCredentials: [{ type: 'public-key', id: all.saved.id }] }).then((got) => (all['used'] = got), (error: Error) => (all['used'] = { error: error.name }));
  });
  const asking = await tester.overlay(page, 'passkey');
  await Bun.sleep(300);
  await shoot(page, 'passkey-related-use-light');
  await clickIn(page, asking, '.row');
  const used = await outcomeOf(page, 'used');
  check('the signature verifies', used['signature'] === true && used['rpHash'] === true, used);
  await page.click('input[name=email]');
  await rowOf(await tester.overlay(page, 'menu'), 'ext-passkey@ext-shop.test');
}, 'ext-related.test'));

await step('a passkey list that never arrives does not hold back the logins', () => visit('/passkey', async (page) => {
  await page.evaluate(() => {
    const stop = new AbortController();
    void (window as unknown as { use(extra: object, options: object): Promise<unknown> }).use({ rpId: 'ext-slow.test' }, { mediation: 'conditional', signal: stop.signal }).catch(() => undefined);
  });
  const started = performance.now();
  await page.click('input[name=email]');
  const menu = await tester.overlay(page, 'menu');
  await menu.waitForSelector('.row');
  const waited = Math.round(performance.now() - started);
  check('the menu shows logins within a second and a half', waited < 1500, waited);
  return `${waited} ms`;
}, 'ext-related.test'));

await step('a page cannot use passkeys of another site', () => visit('/passkey', async (page) => {
  const refused = await page.evaluate(() => (window as unknown as { use(extra: object): Promise<unknown> }).use({}).then(() => 'answered', (error: Error) => error.name));
  check('the browser refuses it', refused === 'SecurityError', refused);
}, 'evil.test'));

await step('everything still works after Chrome stops the worker', () => visit('/login', async (page) => {
  await page.click('input[name=email]');
  const menu = await tester.overlay(page, 'menu');
  const row = await rowOf(menu, 'Ext shop');
  await tester.stopWorker();
  await clickIn(page, menu, row);
  await waitFor('the fill from a restarted worker', async () => (await values(page))[1] === 'first-secret');
}));

await step('popup: fill, copy, search and lock', () => visit('/login', async (page) => {
  let popup = await tester.popup(page, 'dark');
  await popup.waitForSelector('.entry');
  await shoot(popup, 'popup-dark');
  await popup.click('[title="Fill Ext shop"]');
  await waitFor('the fill from the popup', async () => (await values(page))[1] === 'first-secret');
  popup = await tester.popup(page);
  await popup.type('input[type=search]', 'web vault');
  await waitFor('the search result', () => popup.$eval('.title', (title) => title.textContent === 'From the web vault'));
  await shoot(popup, 'popup-search-light');
  await popup.click('[aria-label^="Copy password"]');
  await popup.waitForSelector('.toast[data-kind=done][data-shown]');
  await shoot(popup, 'popup-copied-light');
  const clipboard = (): Promise<string> => popup.evaluate(() => navigator.clipboard.readText());
  check('the password was copied', (await clipboard()) === 'p@ssw0rd123');
  await (await tester.worker()).evaluate(() => chrome.alarms.create('clear clipboard', { when: Date.now() }));
  await waitFor('the clipboard to be cleared', async () => (await clipboard()) === '');
  await popup.click('[aria-label="Lock Warden"]');
  await popup.waitForSelector('input[type=password]');
  await shoot(popup, 'popup-locked-light');
  await popup.close();
}));

await step('the menu unlocks a locked vault and comes back', () => visit('/login', async (page) => {
  await page.click('input[name=email]');
  const locked = await tester.overlay(page, 'menu');
  await Bun.sleep(300);
  await shoot(page, 'menu-locked-dark');
  check('no login while locked', (await locked.$eval('main', (main) => main.textContent)).startsWith('Unlock Warden'));
  await clickIn(page, locked, '.row');
  const popup = await tester.openedPopup('dark');
  await popup.waitForSelector('input[type=password]');
  await shoot(popup, 'popup-locked-dark');
  await enterMasterPassword(popup);
  const menu = await waitFor('the menu to return with logins', async () => {
    const back = await tester.overlay(page, 'menu', 500);
    return (await back.$eval('main', (main) => main.textContent)).includes('Ext shop') ? back : null;
  });
  if (!popup.isClosed()) await popup.close();
  check('it lists the login', menu !== null);
}, undefined, 'dark'));

await step('locks after two unused days, and using it starts them again', () => visit('/login', async (page) => {
  const worker = await tester.worker();
  const isUnlocked = (): Promise<boolean> => worker.evaluate(async () => Boolean((await chrome.storage.session.get('key'))['key']));
  const unusedFor = (minutes: number): Promise<void> => worker.evaluate(async (ago) => {
    await chrome.storage.session.set({ usedAt: Date.now() - ago * 60_000 });
    await chrome.alarms.create('sync', { when: Date.now(), periodInMinutes: 5 });
  }, minutes);
  const twoDays = 2 * 24 * 60;
  await unusedFor(twoDays - 1);
  await Bun.sleep(1000);
  check('almost two days keep it unlocked', await isUnlocked());
  await page.click('input[name=email]');
  await tester.overlay(page, 'menu');
  const usedAt = await worker.evaluate(async () => (await chrome.storage.session.get<{ usedAt: number }>('usedAt')).usedAt);
  check('opening the menu counts as use', Date.now() - usedAt < 30_000, usedAt);
  await unusedFor(twoDays);
  await waitFor('the key to be gone', async () => !(await isUnlocked()));
}));

if (WARDEN) {
  tester.connectToWarden(WARDEN);
  const menuText = (): Promise<string | void> => visit('/login', async (page) => {
    await page.click('input[name=email]');
    const menu = await tester.overlay(page, 'menu');
    await Bun.sleep(300);
    return menu.$eval('main', (main) => main.textContent);
  });
  const restartChrome = async (): Promise<void> => {
    await tester.close();
    tester = await TestBrowser.open(CHROME, EXTENSION, site.port, tester.profile);
  };
  const answerInWarden = async (words: string[]): Promise<void> => {
    let hasTyped = false;
    const answering = Bun.spawn([WARDEN, 'lease', ...words], {
      terminal: {
        data(terminal, shown) {
          if (hasTyped || !new TextDecoder().decode(shown).includes('password')) return;
          hasTyped = true;
          terminal.write(`${PASSWORD}\r`);
        },
      },
    });
    check(`warden lease ${words[0]} works`, (await answering.exited) === 0);
  };
  const waitingRequest = (): Promise<string> => waitFor('the request in Warden', async () => {
    const leases: { id: string; agent: string; state: { Waiting?: object } }[] = await Bun.$`${WARDEN} lease list --json`.json();
    return leases.find((lease) => lease.state.Waiting)?.id;
  });
  await step('a new browser signs in with the app after one approval, with nothing typed in it', async () => {
    const used = tester;
    tester = await TestBrowser.open(CHROME, EXTENSION, site.port);
    try {
      tester.connectToWarden(WARDEN);
      await visit('/login', async (page) => {
        const popup = await tester.popup(page);
        await popup.waitForSelector('.choices .primary');
        check('signed out, the browser offers to save passwords', await browserOffersToSave());
        await shoot(popup, 'connect-light');
        await popup.click('.choices .primary');
        const denied = await waitingRequest();
        await shoot(popup, 'connect-waiting-light');
        await answerInWarden(['deny', denied]);
        await popup.waitForFunction(() => document.querySelector('.problem')?.textContent);
        await shoot(popup, 'connect-denied-light');
        await popup.click('.choices .primary');
        const cancelled = await waitingRequest();
        await popup.click('.choices .plain');
        await popup.waitForSelector('.choices .primary');
        await waitFor('the request to be withdrawn', async () => !(await Bun.$`${WARDEN} lease list --json`.json()).some((lease: { id: string; state: { Waiting?: object } }) => lease.id === cancelled && lease.state.Waiting));
        await popup.click('.choices .primary');
        const wanted = await waitingRequest();
        await popup.close();
        await answerInWarden(['approve', wanted]);
      });
      await waitFor('the extension to open', async () => (await tester.worker()).evaluate(async () => 'key' in (await chrome.storage.session.get('key'))));
      await waitFor('only Warden to offer to save passwords', async () => !(await browserOffersToSave()));
      await visit('/login', async (page) => {
        await pick(page, 'input[name=email]', 'Ext shop');
        await waitFor('the fill', async () => (await values(page))[1] === 'first-secret');
      });
      await visit('/login', async (page) => {
        const popup = await tester.popup(page);
        await popup.waitForSelector('[aria-label="Lock Warden"]');
        await popup.click('[aria-label="Lock Warden"]');
        await popup.waitForSelector('form ~ .button');
        await shoot(popup, 'locked-with-app-light');
        check('no old problem comes back', (await popup.$$eval('.problem', (lines) => lines.map((line) => line.textContent).join(''))) === '');
        const worker = await tester.worker();
        const saved = await worker.evaluate(async () => (await chrome.storage.local.get<{ account: string }>('account')).account);
        await worker.evaluate(async () => {
          const send = globalThis.fetch;
          globalThis.fetch = Object.assign(async (...request: Parameters<typeof fetch>) => {
            await new Promise((resolve) => setTimeout(resolve, 1500));
            return send(...request);
          }, send);
        });
        await popup.click('form ~ .button');
        await answerInWarden(['approve', await waitingRequest()]);
        await popup.click('.choices .plain');
        await popup.waitForSelector('form ~ .button');
        const after = await worker.evaluate(async () => ({ account: (await chrome.storage.local.get<{ account: string }>('account')).account, isOpen: 'key' in (await chrome.storage.session.get('key')) }));
        check('cancelling during the first sync leaves it locked, with its own account', !after.isOpen && after.account === saved);
        await worker.evaluate(async (account) => chrome.storage.local.set({ account: account.replace('warden-test@example.com', 'someone-else@example.com') }), saved);
        await popup.close();
        await tester.stopWorker();
      });
      await visit('/login', async (page) => {
        const popup = await tester.popup(page, 'dark');
        await popup.waitForSelector('form ~ .button');
        await popup.click('form ~ .button');
        await answerInWarden(['approve', await waitingRequest()]);
        await popup.waitForFunction(() => document.querySelector('form ~ .problem')?.textContent?.includes('signed in as'));
        await shoot(popup, 'connect-other-account-dark');
        const worker = await tester.worker();
        await worker.evaluate(async () => {
          const { account } = await chrome.storage.local.get<{ account: string }>('account');
          await chrome.storage.local.set({ account: account.replace('someone-else@example.com', 'warden-test@example.com') });
        });
        await popup.close();
        await tester.stopWorker();
      });
      await visit('/login', async (page) => {
        const popup = await tester.popup(page);
        await popup.waitForSelector('form ~ .button');
        await popup.click('form ~ .button');
        await answerInWarden(['approve', await waitingRequest()]);
        await popup.waitForSelector('.entry');
        await popup.click('[aria-label="Lock Warden"]');
        await popup.waitForSelector('form .plain');
        await popup.click('form .plain');
        await waitFor('the browser to offer again after signing out', browserOffersToSave);
      });
    } finally {
      await tester.close();
      tester = used;
    }
  });
  await step('after a restart of Chrome, an open Warden opens it without a password', async () => {
    if (ONLY) await enterPasswordInPopup();
    await restartChrome();
    const text = await menuText();
    check('the menu lists the login', Boolean(text?.includes('Ext shop')), text);
    await visit('/login', async (page) => {
      await pick(page, 'input[name=email]', 'Ext shop');
      await waitFor('the fill', async () => (await values(page))[1] === 'first-secret');
      await shoot(page, 'opened-by-the-app-light');
    });
  });
  await step('a sign-in typed while locked is saved only when Warden lacks it', async () => {
    await restartChrome();
    await visit('/login', async (page) => {
      await signInByHand(page, 'ext@shop.example', 'first-secret');
      await waitFor('the open Warden to open the extension', async () => (await tester.worker()).evaluate(async () => 'key' in (await chrome.storage.session.get('key'))));
      await waitFor('the offer to go away', async () => !tester.hasOverlay(page, 'save'));
    });
    await restartChrome();
    await visit('/login', async (page) => {
      await signInByHand(page, 'ext@shop.example', 'changed-while-locked');
      const offer = await tester.overlay(page, 'save');
      check('a changed password can be updated', await offer.$eval('h1', (title) => title.textContent === 'Update the saved password?'));
    });
  });
  await step('a page load alone does not open it', async () => {
    await restartChrome();
    await visit('/login', () => Bun.sleep(1000));
    const isOpen = await (await tester.worker()).evaluate(async () => 'key' in (await chrome.storage.session.get('key')));
    check('it stays locked until the person acts', !isOpen);
  });
  await step('locked by hand, it waits for the password', async () => {
    await visit('/login', async (page) => {
      const popup = await tester.popup(page);
      await popup.waitForSelector('[aria-label="Lock Warden"]');
      await popup.click('[aria-label="Lock Warden"]');
      await popup.waitForSelector('input[type=password]');
      await popup.close();
    });
    await restartChrome();
    const text = await menuText();
    check('the menu asks to unlock', Boolean(text?.startsWith('Unlock Warden')), text);
    await visit('/login', async (page) => {
      await signInByHand(page, 'ext@shop.example', 'first-secret');
      const offer = await tester.overlay(page, 'save');
      check('the offer asks to unlock', await offer.$eval('.note', (note) => note.textContent?.startsWith('Unlock Warden') === true));
      await shoot(page, 'save-locked-light');
      await enterPasswordInPopup();
      await waitFor('the offer to go away once Warden sees the saved login', async () => !tester.hasOverlay(page, 'save'));
    });
  });
  await step('once Warden is locked, a restarted Chrome asks for the password', async () => {
    await Bun.$`${WARDEN} lock`.quiet();
    await restartChrome();
    const text = await menuText();
    check('the menu asks to unlock', Boolean(text?.startsWith('Unlock Warden')), text);
  });
}

await tester.close();
site.close();
const made = (await account.find('')).filter(isMade);
await account.remove(made);
say(`Removed ${made.length} test items. ${failures === 0 ? 'Every step passed.' : `${failures} steps failed.`}`);
process.exit(failures === 0 ? 0 : 1);
