import type { ContentRequests, Role } from '../shared/messages.ts';
import { isShown } from './dom.ts';
import type { Group } from './fields.ts';

type Typed = ContentRequests['submitted'];

const valueOf = (group: Group, role: Role): string => group.fields.find((field) => field.role === role && field.input.value)?.input.value ?? '';

export function typedInto(group: Group): Typed | null {
  const username = valueOf(group, 'username').trim();
  const current = valueOf(group, 'password');
  const chosen = group.fields.filter((field) => field.role === 'new_password').map((field) => field.input.value);
  if (chosen.length > 0) {
    const [password = ''] = chosen;
    const isConfirmed = chosen.every((value) => value === password);
    return password && isConfirmed ? { username, password, oldPassword: current || null, isNew: true } : null;
  }
  return username || current ? { username, password: current, oldPassword: null, isNew: false } : null;
}

const SENDS = 'button, [type=submit], [type=button], [type=image], [role=button], a';

/** Sites send forms in many ways, so each thing that could send one is reported, and the page's next state decides. */
export class Submissions {
  #sent: HTMLInputElement[] = [];
  readonly #groups: () => Group[];
  readonly #report: (typed: Typed) => void;

  constructor(groups: () => Group[], report: (typed: Typed) => void) {
    this.#groups = groups;
    this.#report = report;
    window.addEventListener('submit', () => this.#record(), { capture: true });
    window.addEventListener('click', (event) => {
      const [target] = event.composedPath();
      if (event.isTrusted && target instanceof Element && target.closest(SENDS)) this.#record();
    }, { capture: true });
    window.addEventListener('keydown', (event) => {
      if (event.isTrusted && event.key === 'Enter') this.#record();
    }, { capture: true });
  }

  #record(): void {
    for (const group of this.#groups()) {
      const typed = typedInto(group);
      if (!typed) continue;
      this.#sent = group.fields.map((field) => field.input);
      this.#report(typed);
    }
  }

  /** True once, when the form that was sent is no longer on the page. */
  takeGone(): boolean {
    if (this.#sent.length === 0 || this.#sent.some((input) => input.isConnected && isShown(input))) return false;
    this.#sent = [];
    return true;
  }
}
