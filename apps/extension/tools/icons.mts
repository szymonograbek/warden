// Draws the toolbar icons from the shapes below: CHROME=/path/to/chrome node tools/icons.mts
import { writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const states = { unlocked: '#0b7a6b', locked: '#747c7a' };
const sizes = [16, 32, 48, 128];

const browser = await puppeteer.launch({ executablePath: process.env['CHROME']!, args: ['--no-sandbox'] });
const page = await browser.newPage();
for (const [state, fill] of Object.entries(states)) {
  for (const size of sizes) {
    await page.setViewport({ width: size, height: size });
    await page.setContent(`<style>*{margin:0}svg{display:block}</style><svg width="${size}" height="${size}" viewBox="196 196 632 640"><path d="M440 380h144v320H440Z" fill="#fff"/><path fill="${fill}" fill-rule="evenodd" d="M512 212c78 58 166 86 264 88 12 0 20 9 20 21v182c0 160-108 262-271 317-9 3-17 3-26 0-163-55-271-157-271-317V321c0-12 8-21 20-21 98-2 186-30 264-88ZM512 400a80 80 0 0 0-38 150.4l-22 104c-3 13 7 25 20 25h80c13 0 23-12 20-25l-22-104A80 80 0 0 0 512 400Z"/></svg>`);
    writeFileSync(new URL(`../icons/${state}-${size}.png`, import.meta.url), await page.screenshot({ omitBackground: true, type: 'png' }));
  }
}
await browser.close();
