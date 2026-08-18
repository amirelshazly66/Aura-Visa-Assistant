# Site flow & page detection

## Almaviva booking flow (as modeled)

```
1. Home                     OUTSIDE_TARGET_SITE
2. Login page               SIGNED_OUT            ← human: credentials
3. OTP challenge            (login gate)          ← human: OTP code
4. Booking parameters       BOOKING_PARAMETERS    ← human: center / visa type
5. Terms acceptance         NEEDS_TERMS_ACCEPTANCE ← human: consent
6. Applicant details        APPLICANT_DETAILS     ← human: passport info
7. Document upload          NEEDS_DOCUMENT_UPLOAD ← human: files
8. Availability             READY_FOR_AVAILABILITY ← automation allowed
9. Check                    CHECKING_AVAILABILITY
10. Result                  NO_SLOTS | SLOTS_AVAILABLE
11. Appointment handoff     PAYMENT_HANDOFF       ← human: pay & confirm
```

**Automation starts only at step 8 and only on the operator's schedule.**

## WorkflowState (packages/shared-types)

`OUTSIDE_TARGET_SITE`, `SIGNED_OUT`, `AUTHENTICATED`, `BOOKING_PARAMETERS`,
`NEEDS_TERMS_ACCEPTANCE`, `APPLICANT_DETAILS`, `PASSPORT_DETAILS`,
`NEEDS_DOCUMENT_UPLOAD`, `READY_FOR_AVAILABILITY`, `CHECKING_AVAILABILITY`,
`NO_SLOTS`, `SLOTS_AVAILABLE`, `CAPTCHA_HANDOFF`, `PAYMENT_HANDOFF`,
`SESSION_EXPIRED`, `RATE_LIMITED`, `SECURITY_WARNING`, `UNKNOWN_PAGE`,
`NETWORK_ERROR`, `STOPPED`.

## Page detection (packages/almaviva-adapter)

`PageDetector` matches the current URL against route configs:

- exact: `path === m`
- prefix: `path.startsWith(m + '/')`
- boundary: `path.startsWith(m + '?')`

The bare `includes` match was removed: it let the home route (`/`) shadow every
other page. Route config is **data only** and is aligned to the mock simulator;
live routes are recorded during Phase 8 LIVE_MAPPING.

### Transition table (workflow-engine)

`PAGE_DETECTED` adopts the new page when:

- cause is `rehydration` | `navigation` | `command`, or
- the transition is listed in the table (e.g. RATE_LIMITED → CAPTCHA_HANDOFF), or
- the target state is blocking/problem (`UNKNOWN_PAGE`, `RATE_LIMITED`,
  `SECURITY_WARNING`, `CAPTCHA_HANDOFF`, `SESSION_EXPIRED`,
  `PAYMENT_HANDOFF`, `NETWORK_ERROR`).

Mutations never leave terminal states (`STOPPED`, `SLOTS_AVAILABLE`, `NO_SLOTS`).

## Safety guards (Guard)

- one in-flight check at a time
- `maxChecksPerMinute` (default 4)
- no checks from terminal states
- checks only from `READY_FOR_AVAILABILITY` (scheduler side)

## Human gates

`login`, `otp`, `terms`, `document_upload`, `captcha`, `payment`.

When a gate is pending, AURA emits `human_required` and marks the profile
`lastHumanGate`; the scheduler never issues checks while a gate is open.

## Rate limiting

- Extension: `maxChecksPerMinute` default 4, one in-flight check.
- Control center: 10 s minimum spacing, 6 checks/min per profile, 30/min global
  hard ceiling (Rust scheduler enforces regardless of UI settings).
- On `RATE_LIMITED` or `SECURITY_WARNING`, automation stops for that profile
  (critical warning) and, in the control center, engages global emergency stop.