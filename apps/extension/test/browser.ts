import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import type { Session } from './account.ts';
import puppeteer, { type Browser, type Extension, type Frame, type Page, type WebWorker } from 'puppeteer-core';

export async function waitFor<Value>(what: string, look: () => Promise<Value | null | undefined | false>, within = 5000): Promise<Value> {
  const end = Date.now() + within;
  while (Date.now() < end) {
    const found = await look().catch(() => null);
    if (found) return found;
    await Bun.sleep(40);
  }
  throw new Error(`Waited ${within} ms for ${what}`);
}

export type Theme = 'light' | 'dark';
export type OverlayName = 'menu' | 'save' | 'passkey';

/** Lets this profile start `warden`, as the Mac app does for the person's own Chrome. */
function registerWithChrome(profile: string, program: string, id: string): void {
  mkdirSync(`${profile}/NativeMessagingHosts`, { recursive: true });
  const host = { name: 'com.ograbek.warden', description: 'test', path: program, type: 'stdio', allowed_origins: [`chrome-extension://${id}/`] };
  writeFileSync(`${profile}/NativeMessagingHosts/com.ograbek.warden.json`, JSON.stringify(host));
}

export class TestBrowser {
  readonly browser: Browser;
  readonly extension: Extension;

  readonly profile: string;

  private constructor(browser: Browser, extension: Extension, profile: string) {
    this.profile = profile;
    this.browser = browser;
    this.extension = extension;
  }

  static async open(chrome: string, extensionPath: string, sitePort: number, profile = mkdtempSync(`${tmpdir()}/warden-ext-`)): Promise<TestBrowser> {
    console.log(`Chrome's profile for this run is ${profile}`);
    const browser = await puppeteer.launch({
      executablePath: chrome,
      userDataDir: profile,
      enableExtensions: true,
      pipe: true,
      defaultViewport: null,
      args: ['--no-sandbox', '--ignore-certificate-errors', `--host-resolver-rules=MAP ext-shop.test:443 127.0.0.1:${sitePort}, MAP ext-slow.test:443 127.0.0.1:${sitePort}, MAP *.test 127.0.0.1, MAP *.example.com 127.0.0.1`, '--window-size=1000,740'],
    });
    return new TestBrowser(browser, await browser.installExtension(extensionPath), profile);
  }

  connectToWarden(program: string): void {
    registerWithChrome(this.profile, program, this.extension.id);
  }

  close(): Promise<void> {
    return this.browser.close();
  }

  async restore(session: Session): Promise<void> {
    const worker = await this.worker();
    await worker.evaluate(async ({ account, key }) => {
      await chrome.storage.local.set({ account });
      await chrome.storage.session.set({ key });
    }, session);
    await this.stopWorker();
  }

  async page(theme: Theme = 'light'): Promise<Page> {
    const page = await this.browser.newPage();
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: theme }]);
    return page;
  }

  async popup(page: Page, theme: Theme = 'light'): Promise<Page> {
    await page.bringToFront();
    await page.triggerExtensionAction(this.extension);
    return this.openedPopup(theme);
  }

  async openedPopup(theme: Theme = 'light'): Promise<Page> {
    const target = await this.browser.waitForTarget((candidate) => candidate.url().endsWith('/popup.html'), { timeout: 5000 });
    const popup = await target.asPage();
    await popup.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: theme }]);
    await popup.waitForSelector('main > *');
    return popup;
  }

  async worker(): Promise<WebWorker> {
    const target = await this.browser.waitForTarget((candidate) => candidate.type() === 'service_worker');
    const worker = await target.worker();
    if (!worker) throw new Error('The extension has no worker');
    return worker;
  }

  async stopWorker(): Promise<void> {
    await (await this.worker()).close();
    await waitFor('the worker to stop', async () => !this.browser.targets().some((candidate) => candidate.type() === 'service_worker'));
  }

  async overlay(page: Page, name: OverlayName, within?: number): Promise<Frame> {
    const frame = await waitFor(`the ${name} overlay`, async () => page.frames().find((candidate) => candidate.url().includes(`/${name}.html`)), within);
    await waitFor(`the ${name} overlay's content`, () => frame.$('main > *'));
    return frame;
  }

  hasOverlay(page: Page, name: OverlayName): boolean {
    return page.frames().some((candidate) => candidate.url().includes(`/${name}.html`));
  }
}

export async function placeOf(overlay: Frame, selector: string): Promise<{ x: number; y: number }> {
  const inside = await overlay.$eval(selector, (element) => {
    const box = element.getBoundingClientRect();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  });
  let x = inside.x + 1;
  let y = inside.y + 1;
  let around = overlay.parentFrame();
  const host = await around?.evaluate(() => {
    const box = [...document.querySelectorAll('[popover=manual]')].at(-1)?.getBoundingClientRect();
    return { x: box?.x ?? 0, y: box?.y ?? 0 };
  });
  x += host?.x ?? 0;
  y += host?.y ?? 0;
  while (around?.parentFrame()) {
    const box = await (await around.frameElement())?.boundingBox();
    x += box?.x ?? 0;
    y += box?.y ?? 0;
    around = null;
  }
  return { x, y };
}

export async function clickIn(page: Page, overlay: Frame, selector: string): Promise<void> {
  const { x, y } = await placeOf(overlay, selector);
  await page.mouse.move(x - 4, y - 2);
  await Bun.sleep(450);
  await page.mouse.click(x, y);
}
