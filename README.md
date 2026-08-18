# AURA Visa Operations System

Automated visa appointment operations platform for the Almaviva visa system.
**Milestone 1 + Phase 1 single-account MVP**: extension + control center + protocol + mock simulator + tests.

- [Architecture](docs/ARCHITECTURE.md)
- [Site flow & page detection](docs/SITE_FLOW.md)
- [Security model](docs/SECURITY.md)
- [Account model & human gates](docs/ACCOUNT_MODEL.md)
- [Live mapping guide (Phase 8)](docs/LIVE_MAPPING_GUIDE.md)
- [Test plan](docs/TEST_PLAN.md)
- [Client installation](docs/CLIENT_INSTALLATION.md)
- [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Release checklist](docs/RELEASE_CHECKLIST.md)
- [Implementation status](IMPLEMENTATION_STATUS.md)
- [Final readiness report](FINAL_READINESS_REPORT.md)
- [Local stabilization report](LOCAL_STABILIZATION_REPORT.md)
- [Phase 1 single-account MVP status](PHASE1_MVP_STATUS.md)
- [Smoke checklist (windowed, human)](docs/SMOKE_CHECKLIST.md)

## Non-negotiable rules

1. **Never bypass authentication, OTP, CAPTCHA, or rate limits.**
2. **The browser owns sessions.** Login, OTP, terms, document upload, CAPTCHA and payment are performed by a human in the browser; AURA never automates them.
3. **The desktop never owns sessions.** The control center only schedules availability checks when the human has already reached the booking parameters page.
4. Arabic-first RTL UI.

## Layout

```
apps/extension            MV3 Chrome/Edge extension (background SW + content script + side panel)
apps/control-center       Desktop control center (Tauri 2 + React RTL, Rust backend)
packages/shared-types     Workflow states, accounts, availability, diagnostics, license, logging
packages/protocol         Bridge protocol: WS client, BridgeServer, HMAC security, mock bridge
packages/workflow-engine  Workflow state machine + safety guards
packages/almaviva-adapter Page detection, element queries, availability parsing, warnings
packages/selector-config  Data-only selector configuration (aligned to the mock simulator)
packages/validation       Config/message validation + log sanitization
mock/almaviva-simulator   Mock Almaviva site for development and E2E
e2e                       Playwright E2E suite (harness + specs)
```

## Quick start

```powershell
npm install
npm test                      # 107 unit tests (vitest, 8 files)
npm run typecheck             # all workspaces
npm run build:extension       # dist/ with MV3 artifacts
npm run build:control-center  # frontend bundle
npm run check:rust            # cargo check for the Tauri backend
npm run simulator             # mock Almaviva site on http://127.0.0.1:4110 (AURA_SIM_PORT overrides)
npm run test:e2e              # Playwright E2E (17 tests: flow + regressions + multi-install + mvp-phase1)
```

Control center (dev):

```powershell
npm run dev -w apps/control-center      # React dev server (browser-only mode)
npm run tauri -w apps/control-center dev  # full Tauri window
```

Load the extension in Chrome/Edge via `chrome://extensions` → Developer mode → **Load unpacked** → `apps/extension/dist`. The action icon opens the **side panel** (no popup): an Arabic RTL operator dashboard with a **simple status banner** (جاهز لفحص المواعيد / توقف للحماية / يحتاج تسجيل دخول / …), a **فحص الجاهزية (preflight)** button with its result card, account status, availability slot dates/times, action buttons (refresh, prepare, check once, stop, focus page), the pairing code card, a label input, and a collapsible **Developer Diagnostics** section. Diagnostics can be copied/exported/collected with a **sanitized export**: values are never included — no passwords, OTPs, passport/phone/email numbers, form values, filenames, payment data, cookies, or tokens. The control center offers the same operator actions (فتح الحساب / فحص الجاهزية / تجهيز / فحص مرة واحدة / إيقاف) with a big Arabic status badge and a preflight report panel. In development the bridge auto-pairs per installation (`AURA_DEV_AUTO_PAIR=1`); production requires pairing codes.

## Extension ↔ desktop wiring

- Content scripts send `content_ready` on boot and `page_detected` with a **detection explanation** on every detection (causes: `boot`, `mutation`, `visibility`, `command`, `rehydration`).
- The explanation payload carries `{ route, reason, matchedRoute?, expectedMarkers[], foundMarkers[] }` with reasons `route-matched`, `markers-missing` (route matched by URL but zero expected markers found → `UNKNOWN_PAGE`), `no-route-match`, `outside-origin`, `session-expired-text`, `security_challenge`, `rate-limit-text`.
- After the MV3 service worker finishes booting it broadcasts `sw_ready` to **all tabs** (immediately, then at 2 s / 5 s / 10 s) so content scripts re-report their pages — a message sent while the worker was still booting is otherwise dropped. The side panel reflects the last detection, `lastContentMessageAt`, and protocol events for diagnosis.

## Bridge protocol (v1)

Transport handshake: `hello_request → hello → challenge/challenge_response` (HMAC-SHA256 over the **per-installation** secret) or `pairing_code_required → pairing_code → paired`. Secrets are stored **per installation** (installationId → secret map, both Node and Rust implementations): every new installation pairs independently, and returning installations authenticate with their own secret. Then versioned envelopes:

```json
{ "version": 1, "direction": "d2c", "installationId": "...", "kind": "check_once", "payload": {}, "sentAt": "...", "requestId": "..." }
```

Desktop → extension commands: `ping`, `get_state`, `refresh_state`, `prepare`, `check_once`, `stop`, `focus_page`, `set_label`, `preflight` (فحص الجاهزية). Commands may carry a `requestId`; the extension answers with a `response` envelope carrying the same `requestId` (desktop → extension only; extension → desktop events are never responses).
Extension → desktop events: `state_changed`, `availability_result`, `human_required`, `warning`, `log`, `health`, `response`.

## Status

Milestone 1 + Phase 1 single-account MVP are complete: see [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md) and [PHASE1_MVP_STATUS.md](PHASE1_MVP_STATUS.md). Live selector mapping is deliberately **not** guessed; the system is `READY_FOR_SINGLE_ACCOUNT_LIVE_MAPPING` (Phase 8) with a human-verified mapping session.