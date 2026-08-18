import type {
  AvailabilityDayReport,
  AvailabilityResult,
} from '@aura/shared-types';
import type { SiteConfig } from '@aura/validation';
import { queryAllBySpec, visibleText } from './element-query';

/**
 * Parse visible availability from the DOM.
 * Parses ONLY visible dates/time slots; never interacts with anything else.
 */
export function parseAvailability(doc: Document, config: SiteConfig): AvailabilityResult | null {
  const body = doc.body;
  if (!body) return null;
  const av = config.availability;

  const bodyText = visibleText(doc);

  const noSlots = av.noSlotsTexts.some((t) => bodyText.includes(t));
  if (noSlots) {
    return { status: 'no_slots', checkedAt: new Date().toISOString() };
  }

  const daySpec = av.dayContainer;
  const slotSpec = av.slotContainer;

  const days = daySpec ? queryAllBySpec(body, daySpec) : [];
  const reports: AvailabilityDayReport[] = [];

  for (const dayEl of days) {
    const date = readDate(dayEl, av.dayDateAttribute);
    if (!date) continue;
    const timeAttr = av.slotTimeAttribute ?? 'time';
    const slotEls =
      dayEl.querySelectorAll(`[data-${timeAttr}]`).length > 0
        ? Array.from(dayEl.querySelectorAll(`[data-${timeAttr}]`))
        : slotSpec
          ? queryAllBySpec(dayEl, slotSpec)
          : [];
    const slots = slotEls
      .map((el) => readSlotTime(el, av.slotTimeAttribute))
      .filter((t): t is string => t !== null)
      .map((time) => ({ time }));
    if (slots.length > 0) {
      reports.push({ date, slots });
    }
  }

  if (reports.length > 0) {
    return { status: 'slots_available', reports, checkedAt: new Date().toISOString() };
  }

  return null;
}

function readDate(el: Element, attribute: string | undefined): string | null {
  if (attribute) {
    const raw = el.getAttribute(attribute);
    if (raw && /^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  }
  const text = (el.textContent ?? '').trim();
  const m = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return null;
}

function readSlotTime(el: Element, attribute: string | undefined): string | null {
  if (attribute) {
    const raw = el.getAttribute(attribute);
    if (raw && /^(\d{1,2}):(\d{2})$/.test(raw)) return normalizeTime(raw);
  }
  const text = (el.textContent ?? '').trim();
  const m = text.match(/\b(\d{1,2}):(\d{2})\b/);
  if (m) return normalizeTime(`${m[1]}:${m[2]}`);
  return null;
}

function normalizeTime(raw: string): string {
  const [h, m] = raw.split(':');
  return `${h!.padStart(2, '0')}:${m}`;
}