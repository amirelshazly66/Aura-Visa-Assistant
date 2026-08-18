import type {
  AvailabilityResult,
  DiagnosticsReport,
  PageDetection,
  SanitizedWarning,
} from '@aura/shared-types';
import type { SiteConfig } from '@aura/validation';

/**
 * Site adapter contract. All Almaviva-specific DOM knowledge lives in one
 * implementation of this interface; nothing else in the system touches
 * site-specific selectors.
 */
export interface SiteAdapter {
  readonly siteId: 'almaviva';
  readonly config: SiteConfig;

  /** Classify the current page into a workflow state. */
  detectPage(doc: Document, url: URL, now?: () => string): PageDetection;

  /** Parse visible appointment availability, or null when unavailable. */
  parseAvailability(doc: Document): AvailabilityResult | null;

  /** Detect warning / rate-limit / security states. */
  detectWarnings(doc: Document): SanitizedWarning[];

  /** True when the current DOM signals a session expiration. */
  detectSessionExpired(doc: Document): boolean;

  /** Collect sanitized structural diagnostics (developer mode). */
  collectDiagnostics(doc: Document, url: URL, detection: PageDetection): DiagnosticsReport;
}