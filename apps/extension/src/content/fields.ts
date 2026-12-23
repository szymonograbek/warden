import type { Role } from '../shared/messages.ts';
import { isShown, labelText, parentAcrossShadows, rootsWithin } from './dom.ts';

export type Field = { input: HTMLInputElement; role: Role };
/** The fields a person fills together. `boxes` holds a code that is typed one digit per input. */
export type Group = { container: Node; fields: Field[]; boxes: HTMLInputElement[] };

const TYPED = new Set(['text', 'email', 'tel', 'number', 'password', 'url', '']);

const CODE = /\b(otp|totp|2fa|mfa|tfa)\b|one.?time|verif\w*.?code|(auth\w*|security|login|sms|access).?code|passcode|two.?factor|kod.?(jednorazowy|weryf)|bestätigungscode|code.?de.?(vérif|sécur)|código/i;
const NOT_CODE = /card|cvv|cvc|postal|zip|promo|coupon|discount|country|area/i;
const NAME = /user.?(name|id)?\b|e-?mail|log.?in|account|identifier|member|nazwa.?użytkownika|benutzer|utilisateur|usuario/i;
const NOT_NAME = /search|newsletter|subscribe|coupon|promo|first.?name|last.?name|full.?name|company|phone.?number/i;
const SIGN_IN = /log.?in|sign.?in|zaloguj|logowanie|anmelden|einloggen|connexion|iniciar.?ses|accedi/i;
const SIGN_UP = /sign.?up|regist|create.?(an?.?)?account|join|zarejestruj|utwórz.?konto|konto.?erstellen|inscri|crear.?cuenta/i;
const NEW = /new|create|choose|confirm|repeat|retype|again|nowe|powtórz|neues|wiederholen|nouveau|nueva/i;
const OLD = /current|old|existing|obecne|stare|aktuelles|actuel|actual/i;

const tokens = (input: HTMLInputElement): string[] => (input.getAttribute('autocomplete') ?? '').toLowerCase().split(/\s+/);
const words = (input: HTMLInputElement): string => `${input.name} ${input.id} ${labelText(input)}`.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]/g, ' ');

const isUsable = (input: HTMLInputElement): boolean => TYPED.has(input.type) && !input.disabled && !input.readOnly && isShown(input);

function containerOf(input: HTMLInputElement, all: HTMLInputElement[]): Node {
  if (input.form) return input.form;
  let current: Node | null = parentAcrossShadows(input);
  while (current && current !== document.body) {
    const around = current;
    const others = all.filter((other) => other !== input && !other.form && containsAcrossShadows(around, other));
    if (others.length > 0) return current;
    current = parentAcrossShadows(current);
  }
  return document.body;
}

function containsAcrossShadows(container: Node, node: Node): boolean {
  let current: Node | null = node;
  while (current) {
    if (current === container) return true;
    current = parentAcrossShadows(current);
  }
  return false;
}

function purposeOf(container: Node): string {
  if (!(container instanceof Element) && !(container instanceof ShadowRoot)) return '';
  const actions = [...container.querySelectorAll('button, [type=submit], [role=button], h1, h2, h3, legend')].map((element) => (element instanceof HTMLInputElement ? element.value : element.textContent));
  const form = container instanceof HTMLFormElement ? `${container.getAttribute('action') ?? ''} ${container.id} ${container.getAttribute('name') ?? ''}` : '';
  return `${form} ${actions.join(' ')}`.slice(0, 600);
}

function digitBoxes(inputs: HTMLInputElement[]): HTMLInputElement[] {
  const boxes = inputs.filter((input) => input.maxLength === 1);
  return boxes.length >= 4 && boxes.length <= 8 ? boxes : [];
}

function isCode(input: HTMLInputElement): boolean {
  if (tokens(input).includes('one-time-code')) return true;
  const described = words(input);
  return CODE.test(described) && !NOT_CODE.test(described) && input.type !== 'email';
}

function passwordRoles(passwords: HTMLInputElement[], purpose: string): Role[] {
  const isSignUp = SIGN_UP.test(purpose) && !SIGN_IN.test(purpose);
  return passwords.map((input, index): Role => {
    if (tokens(input).includes('new-password')) return 'new_password';
    if (tokens(input).includes('current-password')) return 'password';
    const described = words(input);
    if (OLD.test(described)) return 'password';
    if (NEW.test(described)) return 'new_password';
    if (passwords.length === 1) return isSignUp ? 'new_password' : 'password';
    if (passwords.length === 2) return 'new_password';
    return index === 0 ? 'password' : 'new_password';
  });
}

function usernameOf(others: HTMLInputElement[], firstPassword: HTMLInputElement | undefined, purpose: string): HTMLInputElement | undefined {
  const declared = others.find((input) => tokens(input).some((token) => token === 'username' || token === 'webauthn'));
  if (declared) return declared;
  const candidates = others.filter((input) => input.type !== 'number' && !NOT_NAME.test(words(input)));
  const named = candidates.filter((input) => input.type === 'email' || tokens(input).includes('email') || NAME.test(words(input)));
  if (firstPassword) {
    const before = candidates.filter((input) => firstPassword.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_PRECEDING);
    return named.at(-1) ?? before.at(-1);
  }
  return SIGN_IN.test(`${purpose} ${location.pathname}`) || SIGN_UP.test(purpose) ? named[0] : undefined;
}

function groupOf(container: Node, inputs: HTMLInputElement[]): Group {
  const purpose = purposeOf(container);
  const boxes = digitBoxes(inputs);
  const rest = inputs.filter((input) => !boxes.includes(input));
  const codes = boxes[0] ? [boxes[0]] : rest.filter(isCode);
  const passwords = rest.filter((input) => !codes.includes(input) && (input.type === 'password' || tokens(input).some((token) => token.endsWith('-password'))));
  const roles = passwordRoles(passwords, purpose);
  const username = usernameOf(rest.filter((input) => !codes.includes(input) && !passwords.includes(input)), passwords[0], purpose);
  const fields: Field[] = [
    ...(username ? [{ input: username, role: 'username' as const }] : []),
    ...passwords.map((input, index) => ({ input, role: roles[index] ?? 'password' })),
    ...codes.map((input) => ({ input, role: 'code' as const })),
  ];
  return { container, fields, boxes };
}

export function findGroups(): Group[] {
  const inputs: HTMLInputElement[] = [];
  for (const root of rootsWithin(document)) inputs.push(...root.querySelectorAll('input'));
  const usable = inputs.filter(isUsable);
  const byContainer = Map.groupBy(usable, (input) => containerOf(input, usable));
  return [...byContainer].map(([container, members]) => groupOf(container, members)).filter((group) => group.fields.length > 0);
}
