type StandIns = Record<string, string>;

async function kept(): Promise<StandIns> {
  const { standIns = {} } = await chrome.storage.session.get<{ standIns?: StandIns }>('standIns');
  return standIns;
}

export async function rememberStandIn(tabId: number, standIn: string): Promise<void> {
  await chrome.storage.session.set({ standIns: { ...(await kept()), [tabId]: standIn } });
}

export async function isStandIn(tabId: number, password: string): Promise<boolean> {
  return password !== '' && (await kept())[tabId] === password;
}

export async function forgetStandIn(tabId: number): Promise<void> {
  const { [tabId]: gone, ...others } = await kept();
  if (gone) await chrome.storage.session.set({ standIns: others });
}
