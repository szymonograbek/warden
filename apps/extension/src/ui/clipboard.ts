import type { ClearClipboard } from '../shared/messages.ts';
import { digestOf } from './digest.ts';

const page = document.querySelector('textarea');

function read(): string {
  if (!page) return '';
  page.value = '';
  page.focus();
  document.execCommand('paste');
  return page.value;
}

document.addEventListener('copy', (event) => {
  event.preventDefault();
  event.clipboardData?.setData('text/plain', '');
});

async function clearIfUnchanged(digest: string): Promise<void> {
  if ((await digestOf(read())) !== digest) return;
  if (page) page.value = '';
  document.execCommand('copy');
}

chrome.runtime.onMessage.addListener((message: ClearClipboard, _sender, reply: (done: boolean) => void) => {
  if (message.kind !== 'clear_clipboard') return false;
  void clearIfUnchanged(message.digest).finally(() => reply(true));
  return true;
});
