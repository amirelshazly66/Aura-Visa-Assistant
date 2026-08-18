import type { SanitizedWarning } from '@aura/shared-types';
import type { SiteConfig } from '@aura/validation';
import { visibleText } from './element-query';

/**
 * Detect warnings: rate limit, security challenges, session expiration.
 * Text-only matching against configured patterns (no regex capture of user data).
 */
export function detectWarnings(doc: Document, config: SiteConfig): SanitizedWarning[] {
  const body = doc.body;
  if (!body) return [];
  const bodyText = visibleText(doc);
  const out: SanitizedWarning[] = [];
  for (const pattern of config.warnings) {
    const hit = pattern.texts.some((t) => bodyText.includes(t));
    if (hit) {
      out.push({
        severity: pattern.severity,
        code: pattern.code,
        message: pattern.texts[0] ?? pattern.code,
        detectedAt: new Date().toISOString(),
      });
    }
  }
  return out;
}

/** Detect session expiration text/forms. */
export function detectSessionExpired(doc: Document, config: SiteConfig): boolean {
  const body = doc.body;
  if (!body) return false;
  const bodyText = visibleText(doc);
  return config.sessionExpiredTexts.some((t) => bodyText.includes(t));
}