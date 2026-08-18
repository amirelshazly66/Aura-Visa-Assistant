import type { DiagInputInfo, DiagSelectInfo } from '@aura/shared-types';
import type { ElementSpec } from '@aura/validation';
import { queryBySpec } from './element-query';

/**
 * Field access.
 *
 * READING is structural ONLY (name/type/id/aria - never values).
 * WRITING is limited to configured, approved non-sensitive fields,
 * invoked only on explicit operator commands (PREPARE).
 */

export interface FieldStructure {
  type: string;
  name?: string;
  id?: string;
  ariaLabel?: string;
  placeholder?: string;
  required?: boolean;
}

export function readFieldStructure(el: Element): FieldStructure {
  const out: FieldStructure = { type: el.getAttribute('type') ?? el.tagName.toLowerCase() };
  const name = el.getAttribute('name');
  if (name) out.name = name;
  const id = el.getAttribute('id');
  if (id) out.id = id;
  const aria = el.getAttribute('aria-label');
  if (aria) out.ariaLabel = aria;
  const placeholder = el.getAttribute('placeholder');
  if (placeholder) out.placeholder = placeholder;
  out.required = el.hasAttribute('required') || el.getAttribute('aria-required') === 'true';
  return out;
}

const isFormField = (el: Element | null): el is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement =>
  el !== null &&
  (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement);

/**
 * Fill a configured field with a non-sensitive value.
 * Uses the native value setter so framework-managed inputs receive proper events.
 */
export function fillField(doc: Document, spec: ElementSpec, value: string): boolean {
  const el = queryBySpec(doc.body, spec);
  if (!isFormField(el)) return false;

  if (el instanceof HTMLInputElement) {
    if (el.type === 'file') return false; // never programmatically choose files
    if (el.disabled || el.readOnly) return false;
    const proto = Object.getPrototypeOf(el) as HTMLInputElement;
    const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
    if (descriptor?.set) {
      descriptor.set.call(el, value);
    } else {
      el.value = value;
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }

  if (el instanceof HTMLSelectElement) {
    const option = Array.from(el.options).find((o) => o.value === value || o.text === value);
    if (!option) return false;
    el.value = option.value;
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }

  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}

/** True only when the element is an upload control (file input). */
export const isUploadControl = (el: Element | null): el is HTMLInputElement =>
  el instanceof HTMLInputElement && el.type === 'file';