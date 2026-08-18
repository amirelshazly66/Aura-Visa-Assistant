# Live mapping guide (Phase 8)

The selector configuration in `packages/selector-config` is **data only** and
is currently aligned to the **mock simulator's** `data-aura` DOM. Live selectors
were deliberately **not guessed**: guessing selectors against a production site
risks misclicks, false availability readings, and account actions we cannot
verify. Phase 8 replaces the mock-aligned values with human-verified ones.

## What needs mapping

1. **Routes** (`page-detector`): exact URLs for login, booking parameters,
   terms, applicant details, documents, availability, payment.
2. **Elements** (`element-query` / `field-access`): per page, the selector for
   the form fields and buttons AURA may read (never credentials).
3. **Availability DOM** (`availability-parser`): the container(s) that expose
   appointment slots and their status, plus the "check availability" trigger.
4. **Warnings** (`warnings-detector`): rate-limit banners, security
   challenges, session-expiry markers.
5. **Diagnostics** (`diagnostics`): what to expose in the capture dump —
   exports from the side panel are **sanitized** (never passwords, OTPs,
   passport/phone/email numbers, form values, filenames, payment data,
   cookies, or tokens). Since Phase 1 the capture also carries the page
   `host`, semantic **roles** (tag/role/name) and **data-marker names** with
   counts (attribute names only, never values) — use these to find stable
   `data-*` hooks for the elements table.

## Preflight فحص الجاهزية as the mapping gate

The `preflight` desktop command (side panel button or control center
فحص الجاهزية) runs 8 checks in fixed order — `backend, extension, page,
host, auth, page-known, human, ready` — and reports one Arabic simple status.
Eligibility is strict: logged in alone is NOT eligible; the account must
genuinely be on the availability page with no human action pending. During
Phase 8, run preflight on each real page you map:

- `auth` failing → you are on a login/expired page (expected while mapping
  those pages).
- `page-known` failing → the route/elements table needs that page
  (`no-route-match` or `markers-missing` with `expectedMarkers`).
- `human` failing → a human gate (OTP, CAPTCHA, payment, …) is open; AURA
  must never automate it.
- `ready` = everything else green: the account is genuinely on the
  availability page.

Preflight never force-refreshes the page in protective states
(`STOPPED`, `RATE_LIMITED`, `SECURITY_WARNING`, `UNKNOWN_PAGE`,
`CAPTCHA_HANDOFF`, `PAYMENT_HANDOFF`, `SESSION_EXPIRED`) — a refresh would
re-adopt the page and silently undo an operator stop. Supported hosts:
`127.0.0.1`, `localhost`, `egy.almavisa-visa.it` (host:port accepted).

## Using the detection explanation while mapping

Every `page_detected` report (side panel Developer Diagnostics, and the
control center's last detection) carries an explanation:
`{ route, reason, matchedRoute?, expectedMarkers[], foundMarkers[] }`.
During mapping, the reasons tell you exactly why a page was classified:

- `markers-missing` — the URL matched a route but zero expected markers were
  found; `expectedMarkers` lists the missing selectors. This is the signal to
  update the elements section of the config.
- `no-route-match` — add the page to the routes table.
- `outside-origin` / `session-expired-text` / `security_challenge` /
  `rate-limit-text` — page-level guards; verify the warning detector text.

## Procedure (must be done by a human with a real account)

1. Build the extension and load it into a dedicated Chrome profile.
2. Enable `AURA_DEV_AUTO_PAIR` and connect the control center.
3. Log in manually, reach the booking parameters page, and complete a real
   flow. Do **not** use the check automation while doing this — mapping is
   observational only.
4. Use the extension's side panel Developer Diagnostics (Copy/Export/Collect —
   sanitized) to record: page URL, DOM outline, candidate `data-*` attributes,
   the availability payload shape, and the latest detection explanation
   (`expectedMarkers` / `foundMarkers` per page).
5. Record selectors in `packages/selector-config/src/default-config.ts`
   **with the source capture attached** (file name + URL + date).
6. Run the adapter unit tests and the E2E suite against the **mock** with the
   new config to verify schema compatibility.
7. Only after a config is verified by two separate captures (two dates, two
   accounts) may it be enabled for automated checks.

## Rules

- Never store credential field selectors. The config file is shipped to
  clients; it must contain zero password/OTP selectors.
- Every selector change requires a config version bump and a changelog entry.
- Availability parsing must be verified against real payloads before enabling
  scheduler automation (the mock returns the documented shape).
- If a page does not match the route table, the extension reports
  `UNKNOWN_PAGE` and stops — never click blindly.