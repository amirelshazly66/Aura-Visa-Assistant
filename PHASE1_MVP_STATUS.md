# Phase 1 single-account MVP — status

Date: 2026-08-17
Milestone: Phase 1 MVP (single-account operator journey)

## Overall verdict

**READY_FOR_SINGLE_ACCOUNT_LIVE_MAPPING** — the single-account MVP is
implemented and fully verified against the mock environment:

- 107/107 unit tests, 18/18 Rust tests, 17/17 E2E tests
- extension + control center typechecks and builds clean
- cargo check clean (2 pre-existing dead_code warnings in `store.rs`, harmless)

It must NOT be pointed at the production Almaviva site until the Phase 8
live-mapping session replaces the mock-aligned selectors with human-verified
values (see `docs/LIVE_MAPPING_GUIDE.md`). This verdict is the Phase 1 ceiling;
`CLIENT_READY` is never emitted before that gate closes.

## What Phase 1 added (on top of Milestone 1)

| Item | Detail |
|---|---|
| Simple operator statuses | `simpleStatusFrom()` maps raw workflow state into one coarse Arabic status shown as the headline everywhere: `جاهز لفحص المواعيد`, `توقف للحماية`, `يحتاج تسجيل دخول`, `يحتاج تدخل`, `جاري الفحص`, `لا توجد مواعيد`, `تم العثور على موعد`, `حدث خطأ`, `غير متصل`. Pure function, unit-tested (10 tests). |
| Preflight فحص الجاهزية | `preflight` desktop command → one report with 8 checks in fixed order: `backend, extension, page, host, auth, page-known, human, ready`. `eligible` only when genuinely ready (logged in alone is NOT ready). Never forces a page refresh in protective states (`STOPPED`, `RATE_LIMITED`, `SECURITY_WARNING`, `UNKNOWN_PAGE`, `CAPTCHA_HANDOFF`, `PAYMENT_HANDOFF`, `SESSION_EXPIRED`) — a refresh would re-adopt the page and undo an operator stop. Supported hosts: `127.0.0.1`, `localhost`, `egy.almavisa-visa.it` (host:port accepted). Auth is derived from engine state, not `status.loginState` (which is `unknown` on non-login pages). |
| Operator actions | Rust Tauri commands: `preflight_profile`, `prepare_profile`, `check_once_profile`, `stop_profile`, `focus_account` (+ `focus_browser` URL sanitized via `sanitize_external_url` — http/https only, no shell metachars). Control center `OperatorPanel` with a big Arabic status badge + action bar + preflight result panel; single unbound installation auto-selected. |
| Command response correlation | Commands accept an optional `requestId`; the extension replies with a `response` envelope carrying it. Rust bridge resolves responses via a pending oneshot map (`send_command_with_response`); the Node reference bridge forwards extension `response` envelopes to `onEvent` (was dropped before). |
| Diagnostics enrichment | `DiagnosticsReport` now carries `host`, `roles` (tag/role/name) and `dataMarkers` (attribute NAMES only + tag + count, never values; capped at 200 each). `collectDiagnostics` collects semantic roles and all `data-*` marker names. |
| Side panel | Simple-status banner + فحص الجاهزية button + preflight result card (Arabic). |

## Verification evidence (last full run, 2026-08-17)

- `npm test` → **107 passed** (8 files; incl. 10 simple-status, protocol
  response-forwarding + preflight envelope tests, diagnostics roles/markers)
- `npm run typecheck -w aura-extension` / `-w aura-control-center` → clean
- `npm run build:extension` / `npm run build:control-center` → green
- `cargo check` → clean (2 pre-existing dead_code warnings); `cargo test` →
  **18 passed** (14 + 4 `sanitize_external_url`)
- `npm run test:e2e` → **17 passed** (flow 6, regressions 4, multi-install 1,
  mvp-phase1 6): preflight eligible / login not-eligible / unknown page /
  stop surfaces as توقف للحماية / focus_page focuses without navigating /
  operator check_once lands exactly one `availability_result` before the
  correlated response

## E2E determinism notes (read before editing the suite)

- The harness keeps ONE extension instance per worker; its workflow engine
  enforces one in-flight check and 4 checks/minute (cooldown timestamps).
  Checks from different spec files accumulate against that engine. The MVP
  check test therefore runs in a **fresh browser profile** (own SW + engine)
  so it cannot starve the shared engine's budget — the same pattern as
  `multi-install.spec.ts`. Keep this when adding check-based tests.
- The simulator's default availability is `none`; tests that need a result
  must `POST /set-availability {availability:'slots'}` first.
- `availability_result` is emitted BEFORE the correlated `response` envelope;
  `waitFor` cursors must expect that ordering.

## Manual smoke checklist (windowed Tauri, human)

See `docs/SMOKE_CHECKLIST.md` (items A–Q). Non-blocking for this status, but
required before the live-mapping run.

## Known gaps / Phase 1 limits

| Item | Status | Why |
|---|---|---|
| Live selectors/routes | ⬜ Phase 8 | never guessed; needs the human mapping session |
| Bridge secret persistence (encrypted at rest) | ⬜ hardening | in-memory per-installation map |
| Signed extension / signed installer | ⬜ release time | enterprise/CWS + code signing |
| Multi-account UX | deliberately out of scope | Phase 1 is single-account by design |
| Manual windowed Tauri smoke | 🟡 | documented manual step, non-blocking |
