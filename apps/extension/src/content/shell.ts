export type Shell = { host: HTMLElement; shadow: ShadowRoot; moveTo(left: number, top: number): boolean };

/**
 * An element of Warden's own in a web page. Its place and look come from rules inside its closed shadow root,
 * which win over anything the page's own styles say about the element.
 */
export function makeShell(style: string): Shell {
  const host = document.createElement('div');
  const shadow = host.attachShadow({ mode: 'closed' });
  const look = new CSSStyleSheet();
  look.replaceSync(style);
  const place = new CSSStyleSheet();
  shadow.adoptedStyleSheets = [look, place];
  let at = '';
  return {
    host,
    shadow,
    moveTo(left, top) {
      const next = `left: ${left}px !important; top: ${top}px !important;`;
      if (next === at) return false;
      at = next;
      place.replaceSync(`:host { ${next} }`);
      return true;
    },
  };
}
