export interface AvailabilitySlot {
  /** time of the slot, e.g. "09:15" (24h local). */
  time: string;
}

export interface AvailabilityDayReport {
  /** ISO date "YYYY-MM-DD". */
  date: string;
  slots: AvailabilitySlot[];
}

export type AvailabilityResult =
  | {
      status: 'no_slots';
      checkedAt: string;
    }
  | {
      status: 'slots_available';
      reports: AvailabilityDayReport[];
      checkedAt: string;
    }
  | {
      status: 'unknown';
      checkedAt: string;
    };

export const isSlotsAvailable = (r: AvailabilityResult | undefined): r is Extract<AvailabilityResult, { status: 'slots_available' }> =>
  r !== undefined && r.status === 'slots_available';

export const isNoSlots = (r: AvailabilityResult | undefined): r is Extract<AvailabilityResult, { status: 'no_slots' }> =>
  r !== undefined && r.status === 'no_slots';