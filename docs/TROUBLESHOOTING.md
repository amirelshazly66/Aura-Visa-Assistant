# Troubleshooting

## Extension does not appear in the browser

- Rebuild: `npm run build:extension` (the content build uses
  `emptyOutDir: false`; if `dist` looks incomplete, delete `dist` and rebuild).
- Check `chrome://extensions` for load errors; the service worker can be
  inspected there ("service worker" link) — console shows bridge errors.
- MV3 + Playwright: headless MV3 works only with `channel: 'chromium'`
  (see `playwright.config.ts`).

## Bridge connection fails

- **CSP error in the service worker** — `content_security_policy.extension_pages`
  must contain `connect-src 'self' ws://127.0.0.1:* ws://localhost:*`.
- **Port busy** — nothing else may bind `8765`. Check `netstat -ano | findstr 8765`.
- **Origin rejected** — the bridge logs `origin not allowed`. In production,
  set `AURA_ALLOWED_EXTENSION_IDS` to the extension's ID. Development builds
  accept any `chrome-extension://` origin (auto-pair on).
- **New installation cannot pair after another paired** — secrets are
  **per installation** (installationId → secret map, Node + Rust). If a fresh
  extension is still refused, the bridge process is probably stale (old binary
  with the single-secret MVP): restart the control center / harness so the
  per-installation map is used.
- **Secret mismatch after restart** — the per-installation secret map is
  in-memory (milestone 1); after restarting the control center, each extension
  pairs again (dev auto-pair) or goes through the pairing-code flow.

## Page not reported / missing first detection after boot

- The MV3 service worker may still be booting when the content script sends its
  first report; such messages are dropped by design. After boot finishes the
  background broadcasts `sw_ready` to **all tabs** (immediately, then at 2 s /
  5 s / 10 s) and each content script re-reports its page (cause
  `rehydration`). If the side panel still shows no page:
  - restart the service worker (chrome://extensions → service worker →
    restart) and reload the tab;
  - check the side panel's Developer Diagnostics for
    `lastContentMessageAt` / `lastProtocolEvent` / `lastErrorCode`;
  - make sure the page URL matches the `content_scripts` host permissions
    (`http://127.0.0.1/*`, `http://localhost/*`).

## Diagnosing UNKNOWN_PAGE

Every `page_detected` report carries an explanation:
`{ route, reason, matchedRoute?, expectedMarkers[], foundMarkers[] }`.
Reasons:

- `route-matched` — URL matched a configured route; detection continued.
- `markers-missing` — the URL matched a route but **zero** expected markers
  were found → `UNKNOWN_PAGE`. `expectedMarkers` lists what was looked for;
  this is the classic "page loaded without its elements" case.
- `no-route-match` — the URL is not mapped at all.
- `outside-origin` — page is outside the target site.
- `session-expired-text` / `security_challenge` / `rate-limit-text` —
  text-based guards (session expiry, security check, rate limiting).

The side panel Developer Diagnostics shows the full explanation for the
current page, plus Copy/Export/Collect buttons — exports are **sanitized**
(no passwords, OTPs, passport/phone/email numbers, form values, filenames,
payment data, cookies, or tokens).

## Pairing code issues

- Codes expire after 10 minutes and are single-use — request a new one.
- The alphabet excludes `0/O`, `1/I` — double-check the entered code.
- If the extension UI doesn't show the request, restart the service worker
  (chrome://extensions → the extension → service worker → restart).

## Checks do not run

The scheduler only checks when ALL of these hold:

1. Profile `enabled` = true and interval ≥ 30 s.
2. Installation `connected`.
3. Extension state is exactly `READY_FOR_AVAILABILITY`.
4. No human gate is open (`lastHumanGate` = none).
5. No emergency stop; ceilings respected (10 s spacing, 6/min, 30/min global).
6. The page the browser shows is the availability page (navigate there).
7. **Engine cooldown** — the workflow engine allows max one in-flight check and
   4 checks/minute per extension instance. A `check_once` that is denied
   returns an error `response` (with your `requestId`) and emits **no**
   `availability_result`. If an operator action "does nothing", wait 60 s or
   check the log tab for the error response.

## Preflight فحص الجاهزية says NOT eligible

The report has 8 checks in fixed order: `backend, extension, page, host,
auth, page-known, human, ready`.

- `auth` fails → the account is signed out / session expired (derived from
  engine state; `loginState` is `unknown` on non-login pages, that is normal).
- `page-known` fails → unmapped route (`no-route-match`) or the page loaded
  without its markers (`markers-missing`) — see "Diagnosing UNKNOWN_PAGE".
- `human` fails → OTP/CAPTCHA/payment/… human gate open — AURA never
  automates it.
- `ready` fails with everything else green → the account is not on the
  availability page yet (logged in alone is NOT eligible).
- **Host rejected** → the page must be on `127.0.0.1`, `localhost`, or
  `egy.almavisa-visa.it` (host:port accepted). A different host fails `host`
  and `page`.
- Preflight never force-refreshes the page in protective states
  (`STOPPED`, `RATE_LIMITED`, `SECURITY_WARNING`, `UNKNOWN_PAGE`,
  `CAPTCHA_HANDOFF`, `PAYMENT_HANDOFF`, `SESSION_EXPIRED`) — after إيقاف
  (stop) the page is deliberately NOT re-adopted; that is by design.

## Availability always says no slots / wrong result

- The parser only trusts the `data-aura` structure (mock) or the human-verified
  mapping (Phase 8). If the site changed, the extension reports `UNKNOWN_PAGE`
  with reason `markers-missing` (see "Diagnosing UNKNOWN_PAGE") instead of
  guessing.
- Check the extension's Developer Diagnostics (side panel) for the parsed DOM
  and the expected/found markers of the last detection.
- The mock simulator's default availability is `none` — tests and manual runs
  that need a result must set `slots` first (`POST /set-availability
  {"availability":"slots"}` on the harness, port 8799).

## Mojibake / garbled Arabic in logs

Console output on Windows PowerShell may show `?`/garbage for Arabic — the
files are UTF-8; this is a console codepage artifact, not a data problem.
Use `chcp 65001` or a UTF-8 terminal to view.

## Control center

- **Browser mode stubs** — running `npm run dev -w apps/control-center` without
  Tauri disables backend calls (UI shows "وضع التطوير"). Full functionality
  requires the Tauri shell.
- **Port 1420 busy** — `strictPort` is on; stop the other dev server.
- **cargo errors** — MSVC toolchain required; `cargo build --manifest-path
  apps/control-center/src-tauri/Cargo.toml`.
- **Notification permission** — Windows notifications require the
  `notification:default` capability (already in `capabilities/default.json`).

## E2E

- Run `npx playwright install chromium` if the browser binary is missing.
- The harness state persists between runs (`/reset` clears it); if a test
  fails unexpectedly, restart and run the suite fresh.
- Extension IDs are random per profile — the harness uses the bridge's
  development `allowAnyExtensionOrigin` mode.
- All specs in a worker share ONE extension instance and its engine, so
  `check_once` calls across spec files accumulate against the 4/min engine
  cooldown. Tests that need guaranteed checks run in a fresh browser profile
  (own engine) — keep that pattern when adding check-based tests.
- `availability_result` is emitted BEFORE the correlated `response` envelope;
  wait in that order.
- The simulator's default availability is `none`; tests that need a result
  must set `slots` first (`POST /set-availability {"availability":"slots"}`).