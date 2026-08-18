import { z } from 'zod';

/**
 * Data-driven selector configuration.
 * Contains DATA only - never executable code.
 */

export const elementSpecSchema = z.object({
  /** HTML role (button, textbox, checkbox, ...). */
  role: z.string().optional(),
  /** visible text candidates (exact or substring match). */
  textCandidates: z.array(z.string().min(1)).max(8).optional(),
  ariaLabel: z.string().optional(),
  name: z.string().optional(),
  id: z.string().optional(),
  dataAttribute: z.string().optional(),
  dataValue: z.string().optional(),
  /** structural fallback, e.g. "input[type=file]". Plain CSS selectors only. */
  structural: z.array(z.string().min(1)).max(4).optional(),
  required: z.boolean().optional(),
});

export type ElementSpec = z.infer<typeof elementSpecSchema>;

export const pageConfigSchema = z.object({
  route: z.string().min(1).max(64),
  /** substring matchers for URL path (e.g. "/login"). */
  urlMatches: z.array(z.string().min(1)).max(8),
  /** element specs grouped by logical name (e.g. "checkAvailabilityButton"). */
  elements: z.record(elementSpecSchema).optional(),
});

export type PageConfig = z.infer<typeof pageConfigSchema>;

export const availabilityConfigSchema = z.object({
  /** container matching availability day cards */
  dayContainer: elementSpecSchema.optional(),
  dayDateAttribute: z.string().optional(),
  slotContainer: elementSpecSchema.optional(),
  slotTimeAttribute: z.string().optional(),
  /** texts indicating no slots (Arabic) */
  noSlotsTexts: z.array(z.string().min(1)).max(8),
  /** texts indicating slots exist */
  slotsTexts: z.array(z.string().min(1)).max(8).optional(),
});

export const warningPatternSchema = z.object({
  code: z.string().min(1).max(48),
  /** plain text substrings; never regex with capture of user data */
  texts: z.array(z.string().min(1)).max(8),
  severity: z.enum(['info', 'warning', 'critical']),
  /** optional page route restriction */
  route: z.string().optional(),
});

export const siteConfigSchema = z.object({
  siteId: z.literal('almaviva'),
  baseUrl: z.string().url(),
  pages: z.array(pageConfigSchema).min(1),
  availability: availabilityConfigSchema,
  warnings: z.array(warningPatternSchema).default([]),
  sessionExpiredTexts: z.array(z.string().min(1)).max(8).default([]),
  /** defaults applied to any page (login form, etc.) */
  defaultElements: z.record(elementSpecSchema).optional(),
  /** config signature placeholder for future signed updates (MVP: local only) */
  configVersion: z.number().int().nonnegative().default(1),
  signature: z.string().optional(),
});

export type SiteConfig = z.infer<typeof siteConfigSchema>;

export const parseSiteConfig = (input: unknown): SiteConfig | null => {
  const parsed = siteConfigSchema.safeParse(input);
  return parsed.success ? parsed.data : null;
};