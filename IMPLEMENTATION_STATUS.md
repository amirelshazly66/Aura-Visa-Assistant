# Implementation status

Updated: 2026-08-17 — Milestone 1 + Phase 1 single-account MVP

## Legend

- ✅ done & verified
- 🟡 partial / dev-mode only
- ⬜ not started (planned)

## Core deliverables

| Item | Status | Notes |
|---|---|---|
| Monorepo workspaces (packages/apps/mock) | ✅ | npm workspaces, `file:` deps (npm 11 has no `workspace:*`) |
| `shared-types` | ✅ | WorkflowState, accounts, availability, diagnostics, license, logging |
| `workflow-engine` | ✅ | state machine + Guard (one in-flight, 4/min default, terminal blocking); 21 tests |
| `almaviva-adapter` | ✅ | PageDetector (exact/prefix/boundary + explanation reasons incl. `markers-missing`/`security_challenge`/`rate-limit-text`), element-query `visibleText`, availability parser, warnings, diagnostics; jsdom-safe (no NodeFilter/HTMLInputElement globals); 25 tests |
| `selector-config` | ✅ (mock-aligned) | data-only; live mapping = Phase 8, **not guessed** |
| `validation` | ✅ | config schema, message validation, log sanitizer, command kinds incl. `preflight` |
| `protocol` (WS client + BridgeServer) | ✅ | **per-installation secrets** (installationId → secret map in Node + Rust), HMAC challenge-response, pairing codes, envelope validation, origin checks, **extension `response` envelopes forwarded to `onEvent`**; 19 tests incl. multi-install auto-pair, returning-client HMAC, preflight envelopes, response forwarding |
| `shared-types` simple status | ✅ | `SimpleStatus` + Arabic labels + tones + `simpleStatusFrom()`; 10 tests |
| `shared-types` preflight + diagnostics | ✅ | `PreflightReport`/`PreflightItem`/`PREFLIGHT_ITEM_IDS`; diagnostics + `host`/`roles`/`dataMarkers` (names only, capped 200) |
| Extension (MV3) | ✅ | background SW + content script + side panel; **side panel opens from the action icon (`openPanelOnActionClick`), no popup**; `sw_ready` broadcast to all tabs after boot (immediate + 2/5/10 s) fixes dropped messages during SW boot; `content_ready` + `page_detected` with explanation on every detection; **`runPreflight` (فحص الجاهزية) with `PROTECTIVE_STATES` guard + `SUPPORTED_HOSTS` + engine-state auth**; **simple-status banner + preflight button/card in the side panel**; CSP with `connect-src ws://127.0.0.1:*`; boot order fix (bridge before session init); manifest tests (UTF-8, host_permissions, CSP, no popup, side_panel path) |
| Extension build | ✅ | dual Vite configs; content build keeps `emptyOutDir: false` |
| Control center frontend | ✅ | React 18 RTL, tabs (overview/accounts/scheduler/logs), polling via invoke; **OperatorPanel: big Arabic simple-status badge, action bar (فتح الحساب / فحص الجاهزية / تجهيز / فحص مرة واحدة / إيقاف), preflight result panel, auto-select of single unbound installation** |
| Control center Rust backend | ✅ | bridge server (8765), scheduler, safety controller, profile store, notifications, browser focus; **operator commands `preflight_profile`/`prepare_profile`/`check_once_profile`/`stop_profile`/`focus_account`, response correlation via pending oneshot map, `sanitize_external_url` (http/https only)**; `cargo check` + `cargo build` clean |
| Mock simulator | ✅ | pages with `data-aura` DOM; `/api/check` modes: slots / no-slots / rate-limit; loading-state availability + click-to-fetch; `/api/state` GET/POST + `/set-availability` harness route |
| E2E harness + Playwright suite | ✅ | 17/17 green: flow (6) + regressions (4: detection payload, reload reinjection, UNKNOWN_PAGE explanation, markers-missing) + multi-install (1: three browser profiles → one bridge, distinct ids, isolated states, command routing) + mvp-phase1 (6: preflight eligible / login not-eligible / unknown page / stop surfaces as توقف للحماية / focus_page no-navigation / operator check_once with exactly one availability_result) |
| Unit tests | ✅ | 107/107 (8 files: state-machine, protocol, adapter, manifest, snapshot, account, labels, simple-status) |
| Docs | ✅ | this set + README + PHASE1_MVP_STATUS.md + SMOKE_CHECKLIST.md |

## Verification evidence (last full run)

- `npm test` → **107 passed** (8 files)
- `npm run typecheck` → clean across workspaces
- `npm run build:extension` → dist complete
- `npm run build:control-center` → built
- `npm run check:rust` → **Finished** (dev profile); `cargo build` links OK; `cargo test` → **18 passed** (state/store parsing, binding, gate inference, sanitize_external_url)
- `npm run test:e2e` → **17 passed** (flow 6, regressions 4, multi-install 1, mvp-phase1 6; harness ports: simulator 4100, bridge ws 8765, control http 8799)

## Known gaps / deliberate non-goals

| Item | Status | Why |
|---|---|---|
| Live selectors/routes | ⬜ Phase 8 | never guessed; needs human mapping session (LIVE_MAPPING_GUIDE) |
| Login/OTP/CAPTCHA/payment automation | ⬜ never | hard security rule — human-only gates |
| Bridge secret persistence | 🟡 | in-memory per-installation map for M1; encrypted-at-rest = release hardening |
| Signed extension / signed installer | ⬜ | enterprise/CWS + code signing at release time |
| CI pipeline | ⬜ | proposed steps in TEST_PLAN.md; no runner configured |
| Tauri end-to-end smoke (windowed) | 🟡 | frontend+Rust verified separately; full windowed run is a manual smoke step |
| macOS/Linux support | ⬜ | Windows-only this milestone |

## Phases

| Phase | Scope | Status |
|---|---|---|
| 1 | Protocol + bridge + security | ✅ |
| 2 | Workflow engine + guards | ✅ |
| 3 | Adapter + detection + parsing | ✅ |
| 4 | Extension | ✅ |
| 5 | Mock simulator | ✅ |
| 6 | Control center | ✅ (M1 scope) |
| 7 | E2E + docs | ✅ |
| 1-MVP | Single-account operator MVP (simple Arabic status, preflight فحص الجاهزية, operator actions, response correlation, diagnostics) | ✅ → see PHASE1_MVP_STATUS.md |
| 8 | LIVE_MAPPING | ⬜ next |