type Attributes = { class?: string; type?: string; title?: string; role?: string; id?: string; for?: string; 'aria-label'?: string; 'aria-live'?: string; 'aria-selected'?: string; placeholder?: string; autocomplete?: string; value?: string; spellcheck?: string; name?: string; tabindex?: string; inputmode?: string };

export function h<Tag extends keyof HTMLElementTagNameMap>(tag: Tag, attributes: Attributes = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[Tag] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  element.append(...children);
  return element;
}

const shapes = {
  key: 'M8 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm4-4h8.500M17 12v3.500M20 12v2.500',
  person: 'M12 12a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm-6.5 7.5c.6-3.3 3.2-5 6.5-5s5.9 1.7 6.5 5',
  clock: 'M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm0-12.5V12l3 2',
  lock: 'M7 11h10v8H7zM9 11V8a3 3 0 0 1 6 0v3',
  search: 'M10.5 16a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11Zm4-1.5 5 5',
  close: 'M7 7l10 10M17 7 7 17',
  check: 'M5.5 12.5l4.5 4.5 8.5-9.5',
  spark: 'M12 4.5l1.8 5.7 5.7 1.8-5.7 1.8L12 19.5l-1.8-5.7L4.5 12l5.7-1.8L12 4.5Z',
  passkey: 'M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm-6 8.5c.4-3.4 2.7-5.2 6-5.2 1 0 1.9.2 2.7.5M17.5 15.5a2.300 2.300 0 1 0-1.500 0V20l1.200 1 1.300-1.300-1-1 1-1-1-1',
  chevron: 'M10 7l5 5-5 5',
};
export type IconName = keyof typeof shapes;

export function icon(name: IconName): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', shapes[name]);
  svg.append(path);
  return svg;
}

const firstLetter = (name: string): string => new Intl.Segmenter().segment(name.trim())[Symbol.iterator]().next().value?.segment.toUpperCase() ?? '?';

export const monogram = (name: string): HTMLElement => h('span', { class: 'tile' }, firstLetter(name));
export const iconTile = (name: IconName): HTMLElement => h('span', { class: 'tile tile-icon' }, icon(name));

export const labels = (title: string, detail: string): HTMLElement => h('span', { class: 'labels' }, h('span', { class: 'title', title }, title), h('span', { class: 'detail', title: detail }, detail));

export function button(kind: 'primary' | 'plain', text: string, act: (event: MouseEvent) => void): HTMLButtonElement {
  const made = h('button', { class: `button ${kind}`, type: 'button' }, text);
  made.addEventListener('click', act);
  return made;
}

let fieldCount = 0;

export function field(label: string, attributes: Attributes): { row: HTMLElement; input: HTMLInputElement } {
  const id = `field-${++fieldCount}`;
  const input = h('input', { spellcheck: 'false', autocomplete: 'off', ...attributes, id });
  return { row: h('div', { class: 'field' }, h('label', { for: id }, label), input), input };
}

export const problemLine = (): HTMLElement => h('p', { class: 'problem', role: 'alert' });

/** A form that keeps what was typed when it is refused, and shows why. */
export function form(fields: HTMLElement[], action: string, send: (event: SubmitEvent) => Promise<void>, ...extra: HTMLElement[]): HTMLFormElement {
  const problem = problemLine();
  const submit = h('button', { class: 'button primary', type: 'submit' }, action);
  const made = h('form', {}, ...fields, problem, h('div', { class: 'actions' }, ...extra, submit));
  made.addEventListener('submit', async (event) => {
    event.preventDefault();
    problem.textContent = '';
    submit.disabled = true;
    try {
      await send(event);
    } catch (reason) {
      problem.textContent = reason instanceof Error ? reason.message : 'Something went wrong.';
      made.querySelector<HTMLInputElement>('input[type=password]')?.select();
    } finally {
      submit.disabled = false;
    }
  });
  return made;
}
