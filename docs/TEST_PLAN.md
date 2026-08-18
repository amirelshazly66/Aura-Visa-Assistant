# Test plan

## Levels

### 1. Unit tests — vitest, 92 tests, 7 files

| Suite | Covers |
|---|---|
| `packages/protocol/src/protocol.test.ts` (16) | transport handshake, HMAC challenge, pairing code flow, **per-installation secrets (multi-install auto-pair, returning-client HMAC)**, envelope validation, BridgeServer + real `ws` client with Origin header |
| `packages/workflow-engine/src/state-machine.test.ts` (21) | `reduce()` transitions, adoption rules, terminal states, CAPTCHA/PAYMENT_HANDOFF edges, guard ceilings |
| `packages/almaviva-adapter/src/adapter.test.ts` (25) | page detection (exact/prefix/boundary matching + **explanation reasons**: route-matched, `markers-missing`, no-route-match, outside-origin, session-expired-text, `security_challenge`, rate-limit-text), availability parsing, warnings, session-expiry detection, jsdom environment |
| `apps/extension/src/background/account.test.ts` (8) | AccountSession boot, state flow, warning emission on critical states, chrome mock |
| `apps/extension/src/background/snapshot.test.ts` (10) | Developer Diagnostics snapshot builder (connection, page, detection explanation, pairing, protocol/error codes) |
| `apps/extension/src/manifest.test.ts` (6) | UTF-8 manifest, exact `host_permissions`, CSP, **no popup**, `side_panel.default_path` |
| `apps/control-center/src/labels.test.ts` (6) | Arabic state/gate/login/availability labels, `shortId` |

Run: `npm test` (all must pass: 92/92).

### 2. Type checking

`npm run typecheck` — every workspace compiles clean (extension, control
center, packages, mock, e2e).

### 3. Builds

- `npm run build:extension` → `apps/extension/dist` must contain:
  `background.js`, `content.js`, `sidepanel.js`, `sidepanel.html`,
  `manifest.json`, `assets/sidepanel.css`, `icons/icon128.png`.
- `npm run build:control-center` → `apps/control-center/dist`.
- `npm run check:rust` → `cargo check` clean; `cargo test` in `src-tauri`
  (14 tests: state parsing, gate inference, profile binding).

### 4. E2E — Playwright, 11 tests (chromium MV3, headless)

`npm run test:e2e` — harness starts the mock simulator (4100), a `BridgeServer`
(8765), and the control HTTP server (8799); the fixture launches Chromium with
`--load-extension`, waits for pairing, resets events. Dev simulator default
port is 4110 (`AURA_SIM_PORT` overrides; the harness pins 4100).

`e2e/flow.spec.ts` (6 tests):

| Test | Scenario |
|---|---|
| 1 | booking-flow: page-detection lifecycle home → login → parameters → availability |
| 2 | `check_once` → `availability_result` `slots_available` |
| 3 | `no_slots` result |
| 4 | rate-limited page → checks blocked + critical warning |
| 5 | security-warning page → no automation |
| 6 | `STOP` is terminal and blocks further checks |

`e2e/regressions.spec.ts` (4 tests):

| Test | Scenario |
|---|---|
| 7 | `state_changed` always carries the detection **with explanation** (route/reason/markers) |
| 8 | page reload reinjects cleanly: second `check_once` works, exactly one `availability_result` per check, no duplicates |
| 9 | `/nonsense/route` → `UNKNOWN_PAGE` with reason `no-route-match` |
| 10 | markers-missing regression: `/booking/parameters` with its elements stripped → `UNKNOWN_PAGE` with reason `markers-missing`, `expectedMarkers` listed |

`e2e/multi-install.spec.ts` (1 test):

| Test | Scenario |
|---|---|
| 11 | three separate browser profiles, each running the real extension, connect to ONE bridge → distinct installation ids, isolated workflow states, commands route to the right installation (only the targeted one produces an `availability_result`) |

## Manual verification checklist

1. Load `apps/extension/dist` unpacked in Chrome; side panel opens.
2. Bridge connects to `ws://127.0.0.1:8765` (auto-pair in dev).
3. Control center (browser mode `npm run dev -w apps/control-center`, or Tauri)
   shows the connected installation.
4. Mock simulator (`npm run simulator` — port 4110) → open booking parameters
   page → enable scheduler in the control center → `check_once` events appear
   in the log.
5. `/api/check` with `mode=no_slots` → `no_slots`; `mode=rate_limit` →
   `RATE_LIMITED` + auto emergency stop.
6. On `slots_available`, the control center raises a desktop notification.
7. Pairing flow without auto-pair: set `AURA_DEV_AUTO_PAIR=0`, restart control
   center, connect extension → code requested → enter code → paired.

## CI (proposed)

```
npm ci
npm run typecheck
npm test
npm run build:extension
npm run build:control-center
npm run check:rust
npm run test:e2e
```

E2E requires Windows (or a runner with Chrome + the `--load-extension` flag
supported; Playwright `channel: 'chromium'` MV3 support is documented).