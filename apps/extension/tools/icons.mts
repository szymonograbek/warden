// Draws the toolbar icons from the shapes below: CHROME=/path/to/chrome node tools/icons.mts
import { writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const states = { unlocked: '#9333ea', locked: '#77717f' };
const sizes = [16, 32, 48, 128];

const browser = await puppeteer.launch({ executablePath: process.env['CHROME']!, args: ['--no-sandbox'] });
const page = await browser.newPage();
for (const [state, fill] of Object.entries(states)) {
  for (const size of sizes) {
    await page.setViewport({ width: size, height: size });
    await page.setContent(`<style>*{margin:0}svg{display:block}</style><svg width="${size}" height="${size}" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${fill}"/><path d="M13 20 L22.5 45 L32 24 L41.5 45 L51 20" fill="none" stroke="#fff" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`);
    writeFileSync(new URL(`../icons/${state}-${size}.png`, import.meta.url), await page.screenshot({ omitBackground: true, type: 'png' }));
  }
}
await browser.close();
