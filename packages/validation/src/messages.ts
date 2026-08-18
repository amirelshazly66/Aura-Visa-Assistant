import { z } from 'zod';

/**
 * Strict message schemas for the AURA local protocol.
 * All messages crossing the LocalBridge MUST validate against these schemas.
 */

export const PROTOCOL_VERSION = 1;

export const PROTOCOL_MAX_MESSAGE_BYTES = 64 * 1024;

export const DIRECTION = z.enum(['d2c', 'c2d']);
export type Direction = z.infer<typeof DIRECTION>;

const installationIdSchema = z
  .string()
  .min(8)
  .max(64)
  .regex(/^[a-zA-Z0-9-]+$/);

const isoTimeSchema = z.string().datetime({ offset: true });

const availabilityResultSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('no_slots'),
    checkedAt: isoTimeSchema,
  }),
  z.object({
    status: z.literal('slots_available'),
    checkedAt: isoTimeSchema,
    reports: z
      .array(
        z.object({
          date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          slots: z.array(z.object({ time: z.string() })).max(50),
        }),
      )
      .max(31),
  }),
  z.object({
    status: z.literal('unknown'),
    checkedAt: isoTimeSchema,
  }),
]);
export type AvailabilityResultSchema = z.infer<typeof availabilityResultSchema>;

const workflowStateSchema = z.enum([
  'OUTSIDE_TARGET_SITE',
  'SIGNED_OUT',
  'AUTHENTICATED',
  'BOOKING_PARAMETERS',
  'NEEDS_TERMS_ACCEPTANCE',
  'APPLICANT_DETAILS',
  'NEEDS_APPLICANT_INPUT',
  'PASSPORT_DETAILS',
  'NEEDS_DOCUMENT_UPLOAD',
  'READY_FOR_AVAILABILITY',
  'CHECKING_AVAILABILITY',
  'NO_SLOTS',
  'SLOTS_AVAILABLE',
  'CAPTCHA_HANDOFF',
  'PAYMENT_HANDOFF',
  'SESSION_EXPIRED',
  'RATE_LIMITED',
  'SECURITY_WARNING',
  'UNKNOWN_PAGE',
  'NETWORK_ERROR',
  'STOPPED',
]);

const humanGateSchema = z.enum([
  'login',
  'otp',
  'terms',
  'document_upload',
  'captcha',
  'payment',
  'none',
]);

const accountStatusSchema = z.object({
  accountId: z.string().min(1).max(64),
  label: z.string().min(1).max(120),
  profileId: z.string().min(1).max(64),
  visaType: z.string().min(1).max(40),
  center: z.string().min(1).max(120),
  connected: z.boolean(),
  profileState: z.string().min(1).max(24),
  loginState: z.enum(['signed_in', 'signed_out', 'unknown']),
  workflowState: workflowStateSchema,
  humanGate: humanGateSchema,
  lastCheckAt: isoTimeSchema.optional(),
  lastResult: availabilityResultSchema.optional(),
  warnings: z
    .array(
      z.object({
        severity: z.enum(['info', 'warning', 'critical']),
        code: z.string().min(1).max(48),
        message: z.string().min(1).max(240),
        detectedAt: isoTimeSchema,
      }),
    )
    .max(20),
  updatedAt: isoTimeSchema,
});

/** ---- command payloads (desktop -> extension) ---- */

const pingPayload = z.object({});
const getStatePayload = z.object({});
const refreshStatePayload = z.object({});
const preflightPayload = z.object({});
const preparePayload = z.object({});
const checkOncePayload = z.object({
  /** desktop-generated id to correlate the result with the scheduled attempt */
  attemptId: z.string().min(1).max(64),
});
const stopPayload = z.object({});
const focusPagePayload = z.object({});
const setLabelPayload = z.object({ label: z.string().min(1).max(120) });

/** ---- event payloads (extension -> desktop) ---- */

const stateChangedPayload = z.object({ status: accountStatusSchema });
const availabilityResultPayload = z.object({
  accountId: z.string().min(1).max(64),
  result: availabilityResultSchema,
  attemptId: z.string().min(1).max(64).optional(),
});
const humanRequiredPayload = z.object({
  gate: humanGateSchema,
  message: z.string().min(1).max(240),
});
const warningPayload = z.object({
  severity: z.enum(['info', 'warning', 'critical']),
  code: z.string().min(1).max(48),
  message: z.string().min(1).max(240),
});
const logPayload = z.object({
  level: z.enum(['debug', 'info', 'warning', 'error']),
  message: z.string().min(1).max(240),
});
const healthPayload = z.object({
  connected: z.boolean(),
  state: workflowStateSchema,
  uptimeMs: z.number().int().nonnegative(),
});

const responseResult = z.union([
  z.object({ ok: z.literal(true), result: z.unknown().optional() }),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string().max(48), message: z.string().max(240) }) }),
]);

/** Command payload map - each kind has exactly one payload schema. */
export const commandPayloadSchema = {
  ping: pingPayload,
  get_state: getStatePayload,
  refresh_state: refreshStatePayload,
  preflight: preflightPayload,
  prepare: preparePayload,
  check_once: checkOncePayload,
  stop: stopPayload,
  focus_page: focusPagePayload,
  set_label: setLabelPayload,
} as const;

export type CommandKind = keyof typeof commandPayloadSchema;

export const COMMAND_KINDS = Object.keys(commandPayloadSchema) as readonly CommandKind[];

export const eventPayloadSchema = {
  state_changed: stateChangedPayload,
  availability_result: availabilityResultPayload,
  human_required: humanRequiredPayload,
  warning: warningPayload,
  log: logPayload,
  health: healthPayload,
  response: responseResult,
} as const;

export type EventKind = keyof typeof eventPayloadSchema;

export const EVENT_KINDS = Object.keys(eventPayloadSchema) as readonly EventKind[];

export const ALL_KINDS = [...COMMAND_KINDS, ...EVENT_KINDS] as const;
export type MessageKind = (typeof ALL_KINDS)[number];

export const messageKindSchema = z.enum(ALL_KINDS as unknown as [string, ...string[]]);

/** Application envelope (used after pairing is complete). */
export const envelopeSchema = z
  .object({
    version: z.literal(PROTOCOL_VERSION),
    direction: DIRECTION,
    installationId: installationIdSchema,
    kind: messageKindSchema,
    payload: z.unknown(),
    requestId: z.string().min(1).max(64).optional(),
    sentAt: isoTimeSchema,
  })
  .superRefine((env, ctx) => {
    const isCommand = (COMMAND_KINDS as readonly string[]).includes(env.kind);
    const expectedDirection = isCommand ? 'd2c' : 'c2d';
    if (env.direction !== expectedDirection) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `direction ${env.direction} not valid for kind ${env.kind}`,
      });
      return;
    }
    const schema =
      env.kind in commandPayloadSchema
        ? commandPayloadSchema[env.kind as CommandKind]
        : env.kind in eventPayloadSchema
          ? eventPayloadSchema[env.kind as EventKind]
          : undefined;
    if (!schema) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `unknown kind ${env.kind}` });
      return;
    }
    const parsed = schema.safeParse(env.payload);
    if (!parsed.success) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `payload for ${env.kind} invalid: ${parsed.error.issues
          .map((i) => i.path.join('.') + ':' + i.message)
          .join('; ')}`,
      });
    }
  });

export type Envelope = z.infer<typeof envelopeSchema>;

export function parseEnvelope(input: unknown): Envelope | null {
  const parsed = envelopeSchema.safeParse(input);
  return parsed.success ? parsed.data : null;
}

export const isEnvelope = (v: unknown): v is Envelope => envelopeSchema.safeParse(v).success;

/** Response payload helper (typed). */
export type OkResponse<T = unknown> = { ok: true; result?: T };
export type ErrResponse = { ok: false; error: { code: string; message: string } };
export type ResponsePayload = OkResponse | ErrResponse;

export const okResponse = <T>(result?: T): OkResponse<T> => ({ ok: true, result });
export const errResponse = (code: string, message: string): ErrResponse => ({
  ok: false,
  error: { code, message },
});