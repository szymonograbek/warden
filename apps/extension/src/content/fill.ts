import type { FillValues } from '../shared/messages.ts';
import type { Group } from './fields.ts';

/** This script's own view of the input has the browser's setter, so React and Vue still see the value change. */
function type(input: HTMLInputElement, value: string): void {
  if (!input.isConnected || input.disabled || input.readOnly) return;
  input.focus({ preventScroll: true });
  input.value = value;
  input.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertReplacementText', data: value }));
  input.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
}

export function fillGroup(group: Group, values: FillValues): void {
  const asksForCurrent = group.fields.some((field) => field.role === 'password');
  const byRole = { username: values.username, password: values.password, new_password: values.newPassword ?? (asksForCurrent ? undefined : values.password), code: values.code };
  for (const { input, role } of group.fields) {
    const value = byRole[role];
    if (!value) continue;
    if (role === 'code' && group.boxes.length > 0) group.boxes.forEach((box, index) => type(box, value[index] ?? ''));
    else type(input, value);
  }
}
