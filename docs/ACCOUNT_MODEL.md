# Account model & human gates

## Profile (control center)

A profile represents one human-operated account on the Almaviva site. The
control center stores operational metadata only:

```json
{
  "id": "uuid",
  "label": "operator-chosen name",
  "center": "القاهرة",
  "visaType": "tourism-c",
  "enabled": false,
  "intervalSeconds": 60,
  "maxPerMinute": 4,
  "installationId": "extension installation that owns this profile",
  "lastState": "READY_FOR_AVAILABILITY",
  "lastHumanGate": "none",
  "connected": true
}
```

- `installationId` links the profile to exactly one extension installation
  (one browser profile = one logged-in session).
- `center` / `visaType` are informational (used in availability notifications).
  They are *not* injected into the site — the human selects them in the browser.
- The desktop never stores passwords, OTPs, or cookies.

## Workflow states and gates

| State | Gate implied | Automated? |
|---|---|---|
| OUTSIDE_TARGET_SITE | — | no |
| SIGNED_OUT | login | **no** (human logs in) |
| AUTHENTICATED | — | no |
| BOOKING_PARAMETERS | — | no (human picks center/type) |
| NEEDS_TERMS_ACCEPTANCE | terms | **no** (human consents) |
| APPLICANT_DETAILS | — | no |
| PASSPORT_DETAILS | — | no |
| NEEDS_DOCUMENT_UPLOAD | document_upload | **no** (human uploads) |
| READY_FOR_AVAILABILITY | — | **yes** — scheduler only |
| CHECKING_AVAILABILITY | — | in-flight |
| NO_SLOTS | — | terminal |
| SLOTS_AVAILABLE | — | terminal + notification |
| CAPTCHA_HANDOFF | captcha | **no** (human solves) |
| PAYMENT_HANDOFF | payment | **no** (human pays) |
| SESSION_EXPIRED | — | human re-logs in |
| RATE_LIMITED | — | automation stopped |
| SECURITY_WARNING | — | automation stopped |
| UNKNOWN_PAGE | — | automation stopped |
| NETWORK_ERROR | — | retry only via operator |
| STOPPED | — | terminal (manual stop) |

`human_required` events carry the gate id; the control center shows
"مطلوب: <gate>" and blocks scheduling until the gate clears.

## Multi-installation model

The protocol is per-installation: every extension installation has its own
`installationId` and its own bridge connection. A production deployment runs
one browser profile per account; the control center assigns profiles to the
installations it sees. Milestone 1: a profile auto-binds to the first
connected installation (single-browser setups).