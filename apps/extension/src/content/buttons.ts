import { layerFor } from './overlay.ts';
import type { Field } from './fields.ts';
import { makeShell, type Shell } from './shell.ts';

const SIZE = 22;
const STEP = 30;

const STYLE = `
  :host { all: initial !important; position: fixed !important; inset: auto !important; z-index: 2147483647 !important; width: ${SIZE}px !important; height: ${SIZE}px !important; }
  :host([hidden]) { display: none !important; }
  button { all: unset; display: grid; place-items: center; width: ${SIZE}px; height: ${SIZE}px; border-radius: 6px; cursor: pointer; }
  button:hover { background: rgb(11 122 107 / 0.16); }
  svg { width: 16px; height: 16px; display: block; }
`;

function icon(): SVGSVGElement {
  const make = <Name extends 'svg' | 'path'>(name: Name, attributes: Record<string, string>): SVGElementTagNameMap[Name] => {
    const element = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    return element;
  };
  const svg = make('svg', { viewBox: '212 196 600 640', 'aria-hidden': 'true' });
  svg.append(
    make('path', { d: 'M440 380h144v320H440Z', fill: '#ffffff' }),
    make('path', { d: 'M512 212c78 58 166 86 264 88 12 0 20 9 20 21v182c0 160-108 262-271 317-9 3-17 3-26 0-163-55-271-157-271-317V321c0-12 8-21 20-21 98-2 186-30 264-88ZM512 400a80 80 0 0 0-38 150.4l-22 104c-3 13 7 25 20 25h80c13 0 23-12 20-25l-22-104A80 80 0 0 0 512 400Z', fill: '#0b7a6b', 'fill-rule': 'evenodd' }),
  );
  return svg;
}

/** The small buttons inside fields. They only open a menu, so a page that moves or hides one gains nothing. */
export class FieldButtons {
  readonly #shells = new Map<HTMLInputElement, Shell>();
  readonly #resized = new ResizeObserver(() => this.place());
  readonly #open: (input: HTMLInputElement) => void;

  constructor(open: (input: HTMLInputElement) => void) {
    this.#open = open;
  }

  show(fields: Field[]): void {
    const wanted = new Set(fields.map((field) => field.input));
    for (const [input, { host }] of this.#shells) {
      if (wanted.has(input) && host.isConnected) continue;
      host.remove();
      this.#resized.unobserve(input);
      this.#shells.delete(input);
    }
    for (const input of wanted) {
      if (this.#shells.has(input)) continue;
      this.#shells.set(input, this.#button(input));
      this.#resized.observe(input);
    }
    this.place();
  }

  isOwn(node: Node): boolean {
    return [...this.#shells.values()].some(({ host }) => host === node);
  }

  place(): void {
    for (const [input, { host, moveTo }] of this.#shells) {
      const left = this.#freeSpot(input);
      host.hidden = left === null;
      if (left === null) continue;
      const { top, height } = input.getBoundingClientRect();
      moveTo(left, top + (height - SIZE) / 2);
    }
  }

  /** Moves left past what the page itself put in the field, such as an eye that shows the password. */
  #freeSpot(input: HTMLInputElement): number | null {
    const field = input.getBoundingClientRect();
    const middle = field.top + field.height / 2;
    const root = input.getRootNode();
    if (!(root instanceof Document || root instanceof ShadowRoot)) return null;
    for (const shift of [0, STEP, 2 * STEP]) {
      const left = field.right - SIZE - 6 - shift;
      if (left < field.left + field.width / 2) return null;
      const under = root.elementsFromPoint(left + SIZE / 2, middle).find((element) => !this.isOwn(element));
      if (under === input) return left;
    }
    return null;
  }

  #button(input: HTMLInputElement): Shell {
    const shell = makeShell(STYLE);
    const button = document.createElement('button');
    button.tabIndex = -1;
    button.ariaLabel = 'Open Warden';
    button.append(icon());
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', (event) => {
      if (event.isTrusted) this.#open(input);
    });
    shell.shadow.append(button);
    layerFor(input).append(shell.host);
    return shell;
  }
}
