// Usage: node packages/site/update_suffixes.mjs   Rewrites suffix_rules.blood from publicsuffix.org.
import { writeFileSync } from 'node:fs';
import { domainToASCII } from 'node:url';

const source = 'https://publicsuffix.org/list/public_suffix_list.dat';
const list = await (await fetch(source)).text();
const version = list.match(/VERSION: (\S+)/)[1];

const ascii = (rule) => {
  const [, mark, domain] = rule.match(/^(!|\*\.)?(.+)$/);
  const converted = domainToASCII(domain);
  if (!converted) throw new Error(`Cannot convert ${rule}`);
  return (mark ?? '') + converted;
};
const rules = list
  .split('\n')
  .map((line) => line.trim())
  .filter((line) => line && !line.startsWith('//'))
  .map(ascii)
  .sort((a, b) => (a < b ? -1 : 1));
if (rules.length < 9000) throw new Error(`Only ${rules.length} rules, so the download is incomplete`);

writeFileSync(
  new URL('suffix_rules.blood', import.meta.url),
  `namespace site

// Made by update_suffixes.mjs from ${source}, version ${version}.
// The list is under the Mozilla Public License 2.0, https://mozilla.org/MPL/2.0/.
priv const SUFFIX_RULES: str = """
${rules.join('\n')}
"""
`,
);
console.log(`${rules.length} rules, version ${version}`);
