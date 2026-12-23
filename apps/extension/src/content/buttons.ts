import { layerFor } from './overlay.ts';
import type { Field } from './fields.ts';
import { makeShell, type Shell } from './shell.ts';

const SIZE = 22;
const STEP = 30;

const STYLE = `
  :host { all: initial !important; position: fixed !important; inset: auto !important; z-index: 2147483647 !important; width: ${SIZE}px !important; height: ${SIZE}px !important; }
  :host([hidden]) { display: none !important; }
  button { all: unset; display: grid; place-items: center; width: ${SIZE}px; height: ${SIZE}px; border-radius: 6px; cursor: pointer; }
  button:hover { background: rgb(147 51 234 / 0.14); }
  svg { width: 16px; height: 16px; display: block; }
`;

function icon(): SVGSVGElement {
  const make = <Name extends 'svg' | 'rect' | 'path'>(name: Name, attributes: Record<string, string>): SVGElementTagNameMap[Name] => {
    const element = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    return element;
  };
  const svg = make('svg', { viewBox: '0 0 64 64', 'aria-hidden': 'true' });
  svg.append(
    make('rect', { width: '64', height: '64', rx: '16', fill: '#9333ea' }),
    make('path', { d: 'M13 20 22.5 45 32 24 41.5 45 51 20', fill: 'none', stroke: '#fff', 'stroke-width': '7', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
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
