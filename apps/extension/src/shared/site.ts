export function isWithin(address: string, site: string): boolean {
  if (!URL.canParse(address)) return false;
  const { protocol, hostname } = new URL(address);
  return protocol === 'https:' && (hostname === site || hostname.endsWith(`.${site}`));
}
