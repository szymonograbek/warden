/** Whether a page belongs to a site such as `https://example.com`. A site kept with `http` also matches its `https` pages. */
export function isWithin(address: string, site: string): boolean {
  if (!URL.canParse(address) || !URL.canParse(site)) return false;
  const page = new URL(address);
  const { protocol, hostname } = new URL(site);
  if (page.protocol !== 'https:' && page.protocol !== protocol) return false;
  return page.hostname === hostname || page.hostname.endsWith(`.${hostname}`);
}
