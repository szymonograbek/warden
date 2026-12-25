import { isShown, rootsWithin } from './dom.ts';

const CAPTCHA = /recaptcha\/(api2|enterprise)\/(anchor|bframe)|hcaptcha\.com|challenges\.cloudflare\.com|arkoselabs|funcaptcha|captcha-delivery\.com|geetest/;
const NEEDS_NOBODY = /size=invisible/;

export function hasCaptcha(): boolean {
  const frames = [...rootsWithin(document)].flatMap((root) => [...root.querySelectorAll('iframe')]);
  return frames.some((frame) => CAPTCHA.test(frame.src) && !NEEDS_NOBODY.test(frame.src) && isShown(frame));
}
