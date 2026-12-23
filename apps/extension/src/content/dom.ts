const shadowOf = (element: Element): ShadowRoot | null => (element instanceof HTMLElement ? chrome.dom.openOrClosedShadowRoot(element) : null);

export type Root = Document | ShadowRoot;

export function* rootsWithin(root: Root): Generator<Root> {
  yield root;
  for (const element of root.querySelectorAll('*')) {
    const shadow = shadowOf(element);
    if (shadow) yield* rootsWithin(shadow);
  }
}

export function parentAcrossShadows(node: Node): Node | null {
  return node.parentNode ?? (node instanceof ShadowRoot ? node.host : null);
}

export function closestAcrossShadows(node: Node, isWanted: (element: Element) => boolean): Element | null {
  let current: Node | null = node;
  while (current) {
    if (current instanceof Element && isWanted(current)) return current;
    current = parentAcrossShadows(current);
  }
  return null;
}

export function focusedField(): HTMLInputElement | null {
  let active = document.activeElement;
  while (active) {
    const inner: Element | null = shadowOf(active)?.activeElement ?? null;
    if (!inner) break;
    active = inner;
  }
  return active instanceof HTMLInputElement ? active : null;
}

export function isShown(element: Element): boolean {
  const { width, height } = element.getBoundingClientRect();
  return width >= 8 && height >= 8 && element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
}

export function labelText(input: HTMLInputElement): string {
  const labels = [...(input.labels ?? [])].map((label) => label.textContent);
  const root = input.getRootNode();
  const described = (input.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean).map((id) => (root instanceof Document || root instanceof ShadowRoot ? root.getElementById(id)?.textContent : ''));
  return [...labels, ...described, input.getAttribute('aria-label'), input.placeholder].filter(Boolean).join(' ').slice(0, 200);
}
