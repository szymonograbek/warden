import { askFromContent, type FillValues, type PasskeyGet } from '../shared/messages.ts';
import { focusedField } from './dom.ts';
import type { Field, Group } from './fields.ts';
import { fillGroup } from './fill.ts';
import { openOverlay, type Overlay } from './overlay.ts';

type Open = { overlay: Overlay; field: Field; group: Group; hasSelection: boolean };

const GESTURE_MS = 700;

function wantedFrom(group: Group): ('username' | 'password')[] {
  const roles = group.fields.map((field) => field.role);
  return [...(roles.includes('username') ? ['username' as const] : []), ...(roles.some((role) => role === 'password' || role === 'new_password') ? ['password' as const] : [])];
}

/** The menu under a field: when it opens, how keys reach it, and where a choice is filled. */
export class FieldMenu {
  #open: Open | null = null;
  #last: HTMLInputElement | null = null;
  #isFilling = false;
  #gesture: { at: number; reaches: (input: HTMLInputElement) => boolean } | null = null;
  readonly #find: (input: HTMLInputElement) => { field: Field; group: Group } | null;
  readonly #passkey: () => PasskeyGet | null;

  constructor(find: (input: HTMLInputElement) => { field: Field; group: Group } | null, passkey: () => PasskeyGet | null) {
    this.#find = find;
    this.#passkey = passkey;
    window.addEventListener('pointerdown', (event) => this.#pressed(event), { capture: true });
    window.addEventListener('keydown', (event) => this.#key(event), { capture: true });
    window.addEventListener('focusin', () => this.focused(), { capture: true });
    window.addEventListener('focusout', () => requestAnimationFrame(() => this.#closeIfLeft()), { capture: true });
    window.addEventListener('input', (event) => {
      if (event.isTrusted) this.close();
    }, { capture: true });
  }

  get ticket(): string | null {
    return this.#open?.overlay.ticket ?? null;
  }

  close(): void {
    this.#open?.overlay.close();
  }

  focused(): void {
    const input = focusedField();
    if (!input || this.#isFilling || this.#open?.field.input === input) return;
    void this.open(input, this.#wasReachedByPerson(input));
  }

  reopen(): void {
    if (this.#last?.isConnected) void this.open(this.#last, true);
  }

  async open(input: HTMLInputElement, byPerson: boolean): Promise<void> {
    const found = this.#find(input);
    if (!found) return;
    this.close();
    const { field, group } = found;
    const wants = wantedFrom(group);
    const longest = Math.max(0, input.maxLength);
    const passkey = field.role === 'username' || field.role === 'password' ? this.#passkey() : null;
    const opened = await askFromContent('open_menu', { role: field.role, wants, longest, byPerson, passkey }).catch(() => null);
    if (!opened || this.#open || !input.isConnected) return;
    const overlay = openOverlay({
      page: 'menu',
      ticket: opened.ticket,
      anchor: input,
      onClose: () => {
        this.#open = null;
        void askFromContent('close', { ticket: opened.ticket }).catch(() => null);
      },
    });
    this.#last = input;
    this.#open = { overlay, field, group, hasSelection: false };
  }

  fill(ticket: string, values: FillValues): void {
    if (this.#open?.overlay.ticket !== ticket) return;
    const { field, group } = this.#open;
    this.close();
    this.fillInto(this.#find(field.input)?.group ?? group, values);
  }

  fillInto(group: Group, values: FillValues): void {
    this.#isFilling = true;
    try {
      fillGroup(group, values);
    } finally {
      this.#isFilling = false;
    }
  }

  /** Pages can focus a field to pull the menu under the pointer, so only a press on the field itself or a Tab counts. */
  #wasReachedByPerson(input: HTMLInputElement): boolean {
    const gesture = this.#gesture;
    return gesture !== null && performance.now() - gesture.at < GESTURE_MS && gesture.reaches(input);
  }

  #pressed(event: PointerEvent): void {
    if (!event.isTrusted) return;
    const { clientX: x, clientY: y } = event;
    const reaches = (input: HTMLInputElement): boolean => {
      const labels = [...(input.labels ?? [])];
      return [input, ...labels].some((element) => {
        const box = element.getBoundingClientRect();
        return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
      });
    };
    this.#gesture = { at: performance.now(), reaches };
    const input = focusedField();
    if (input && !this.#open && reaches(input)) void this.open(input, true);
  }

  #key(event: KeyboardEvent): void {
    if (!event.isTrusted) return;
    if (event.key === 'Tab') this.#gesture = { at: performance.now(), reaches: () => true };
    const input = focusedField();
    if (!this.#open) {
      if (event.key === 'ArrowDown' && input && !event.altKey && this.#find(input)) {
        event.preventDefault();
        void this.open(input, true);
      }
      return;
    }
    const { overlay } = this.#open;
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp':
        this.#open.hasSelection = true;
        overlay.send({ kind: 'key', key: event.key === 'ArrowDown' ? 'down' : 'up' });
        break;
      case 'Enter':
        if (!this.#open.hasSelection) return;
        overlay.send({ kind: 'key', key: 'choose' });
        break;
      case 'Escape':
        this.close();
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  #closeIfLeft(): void {
    if (!this.#open) return;
    const { overlay, field } = this.#open;
    if (document.activeElement === overlay.host || focusedField() === field.input || !document.hasFocus()) return;
    this.close();
  }
}
