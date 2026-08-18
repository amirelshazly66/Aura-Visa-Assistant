import type { DiagnosticsReport, PageDetection } from '@aura/shared-types';
import { readFieldStructure } from './field-access';

/**
 * Diagnostic mode (SITE_DIAGNOSTICS=true).
 * Collects structural information ONLY:
 *   URL path, title, forms, button labels, input types/names/ids,
 *   aria labels, select labels/options, detection result.
 * NEVER collects: input values, passwords, OTP, passport, phone,
 * email, applicant data, filenames, payment details.
 */
export function collectDiagnostics(
  doc: Document,
  url: URL,
  detection: PageDetection,
): DiagnosticsReport {
  const forms: DiagnosticsReport['forms'] = [];
  const buttons: DiagnosticsReport['buttons'] = [];
  const labels: string[] = [];
  const roles: DiagnosticsReport['roles'] = [];
  const dataMarkers: DiagnosticsReport['dataMarkers'] = [];

  for (const form of doc.querySelectorAll<HTMLFormElement>('form')) {
    const inputs = Array.from(form.querySelectorAll<HTMLInputElement>('input, textarea')).map(
      (el) => readFieldStructure(el),
    );
    const selects = Array.from(form.querySelectorAll<HTMLSelectElement>('select')).map(
      (el) => ({
        name: el.getAttribute('name') ?? undefined,
        id: el.getAttribute('id') ?? undefined,
        ariaLabel: el.getAttribute('aria-label') ?? undefined,
        options: Array.from(el.options).map((o) => o.text.trim()),
        selectedIndex: el.selectedIndex >= 0 ? el.selectedIndex : undefined,
      }),
    );
    forms.push({
      action: form.getAttribute('action') ?? undefined,
      method: form.getAttribute('method') ?? undefined,
      inputs,
      selects,
    });
  }

  for (const el of doc.querySelectorAll<HTMLElement>(
    'button, [role="button"], input[type="submit"], input[type="button"]',
  )) {
    const text =
      'value' in el && typeof (el as HTMLInputElement).value === 'string'
        ? ((el as HTMLInputElement).value ?? '')
        : (el.textContent ?? '').trim();
    if (!text) continue;
    buttons.push({
      text: text.slice(0, 80),
      type: el.getAttribute('type') ?? undefined,
      id: el.getAttribute('id') ?? undefined,
      ariaLabel: el.getAttribute('aria-label') ?? undefined,
    });
  }

  for (const el of doc.querySelectorAll<HTMLLabelElement>('label')) {
    const text = (el.textContent ?? '').trim();
    if (text && text.length <= 80) labels.push(text);
  }

  // Semantic roles: elements that explicitly expose an ARIA role.
  for (const el of doc.querySelectorAll<HTMLElement>('[role]')) {
    const role = el.getAttribute('role') ?? '';
    if (!role) continue;
    const ariaName = el.getAttribute('aria-label') ?? el.getAttribute('title') ?? '';
    const textName = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 60);
    roles.push({
      tag: el.tagName.toLowerCase(),
      role,
      name: ariaName || textName || undefined,
    });
    if (roles.length >= 200) break;
  }

  // data-* markers: attribute NAMES only, with element tag + count. Never values.
  const markerCounts = new Map<string, { tag: string; count: number }>();
  for (const el of Array.from(doc.querySelectorAll<HTMLElement>('*'))) {
    const tag = el.tagName.toLowerCase();
    for (const attr of Array.from(el.attributes)) {
      if (!attr.name.startsWith('data-')) continue;
      const existing = markerCounts.get(attr.name);
      if (existing) {
        existing.count += 1;
      } else {
        markerCounts.set(attr.name, { tag, count: 1 });
      }
    }
    if (markerCounts.size >= 200) break;
  }
  for (const [name, { tag, count }] of markerCounts) {
    dataMarkers.push({ name: name.slice(0, 80), tag, count });
  }

  return {
    capturedAt: new Date().toISOString(),
    urlPath: url.pathname + url.search,
    host: url.host,
    pageTitle: (doc.title ?? '').slice(0, 120),
    route: detection.route,
    detectedState: detection.state,
    confidence: detection.confidence,
    explanation: detection.explanation,
    adapterVersion: ADAPTER_VERSION,
    configVersion: 1,
    forms,
    buttons,
    labels,
    roles,
    dataMarkers,
  };
}

export const ADAPTER_VERSION = '0.1.0';