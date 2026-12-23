import { cp, mkdir, rm } from 'node:fs/promises';
import { $ } from 'bun';

const here = import.meta.dir;
const root = `${here}/../..`;
const out = `${root}/build/extension`;
const pages = ['menu', 'save', 'passkey', 'popup', 'clipboard'];

async function buildCore(): Promise<string> {
  const wasm = `${root}/build/warden.wasm`;
  if (process.argv.includes('--skip-core')) return wasm;
  await $`blood build bridge --target wasm32-unknown-unknown --emit cdylib -o ${wasm}`.cwd(root).env({ ...process.env, BLOOD_WASM_LD: `${here}/tools/wasm-ld` });
  return wasm;
}

async function bundle(entry: string, name: string, format: 'esm' | 'iife'): Promise<void> {
  await Bun.build({ entrypoints: [`${here}/src/${entry}`], outdir: out, naming: `${name}.js`, target: 'browser', format });
}

await mkdir(`${root}/build`, { recursive: true });
const wasm = await buildCore();
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await Promise.all([
  bundle('worker/worker.ts', 'worker', 'esm'),
  bundle('content/content.ts', 'content', 'iife'),
  bundle('page/passkeys.ts', 'page', 'iife'),
  ...pages.map((page) => bundle(`ui/${page}.ts`, page, 'esm')),
  ...pages.map((page) => cp(`${here}/src/ui/${page}.html`, `${out}/${page}.html`)),
  cp(`${here}/src/ui/theme.css`, `${out}/theme.css`),
  cp(`${here}/src/manifest.json`, `${out}/manifest.json`),
  cp(`${here}/icons`, `${out}/icons`, { recursive: true }),
  cp(wasm, `${out}/warden.wasm`),
]);
console.log(`Built the extension in ${out}`);
