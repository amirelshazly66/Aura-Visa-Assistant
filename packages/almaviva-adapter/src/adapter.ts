import type {
  AvailabilityResult,
  DiagnosticsReport,
  PageDetection,
  SanitizedWarning,
} from '@aura/shared-types';
import type { SiteConfig } from '@aura/validation';
import type { SiteAdapter } from './types';
import { detectPage } from './page-detector';
import { parseAvailability } from './availability-parser';
import { detectWarnings, detectSessionExpired } from './warnings-detector';
import { collectDiagnostics } from './diagnostics';

export class AlmavivaSiteAdapter implements SiteAdapter {
  readonly siteId = 'almaviva' as const;

  constructor(readonly config: SiteConfig) {}

  detectPage(doc: Document, url: URL): PageDetection {
    return detectPage(doc, url, this.config);
  }

  parseAvailability(doc: Document): AvailabilityResult | null {
    return parseAvailability(doc, this.config);
  }

  detectWarnings(doc: Document): SanitizedWarning[] {
    return detectWarnings(doc, this.config);
  }

  detectSessionExpired(doc: Document): boolean {
    return detectSessionExpired(doc, this.config);
  }

  collectDiagnostics(doc: Document, url: URL, detection: PageDetection): DiagnosticsReport {
    return collectDiagnostics(doc, url, detection);
  }
}