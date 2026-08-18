# Architecture

## Components

```
┌────────────────────────────┐        ┌──────────────────────────────┐
│   Chrome/Edge (MV3)        │        │  AURA Control Center (Tauri) │
│  ┌──────────────────────┐  │        │  ┌────────────────────────┐  │
│  │ Content script       │  │        │  │ React RTL dashboard   │  │
│  │ (isolated world)     │  │        │  └──────────┬─────────────┘  │
│  └──────────┬───────────┘  │        │             │ invoke         │
│             │ port         │        │  ┌──────────▼─────────────┐  │
│  ┌──────────▼───────────┐  │        │  │ Rust backend          │  │
│  │ Service worker       │  │        │  │  • bridge server      │  │
│  │  • AccountSession    │  │        │  │  • scheduler          │  │
│  │  • Bridge client     │  │        │  │  • safety controller  │  │
│  └──────────┬───────────┘  │        │  │  • profiles store     │  │
└─────────────┼──────────────┘        │  │  • notifications      │  │
              │                       │  └──────────┬─────────────┘  │
              │ WebSocket (127.0.0.1) └─────────────┼────────────────┘
              └─────────────────────────────────────┘
                                   │
                                   │ ws://127.0.0.1:8765
                                   │
```

- **Browser profile owns the session.** Credentials and the logged-in session live only in the browser profile. The control center cannot read or replay them.
- **Desktop owns the schedule.** The scheduler lives in the Rust backend and is the only component that may issue `check_once`.
- **The extension never starts checks on its own.**

## Workspace packages

| Package | Purpose |
|---|---|
| `shared-types` | `WorkflowState`, account model, availability results, diagnostics, license, log levels |
| `protocol` | `WsBridge` (extension-side client), `BridgeServer` (desktop/harness), HMAC challenge-response, mock bridge |
| `workflow-engine` | `reduce()` state machine + `Guard` (one in-flight check, per-minute ceiling, terminal-state blocking) |
| `almaviva-adapter` | `PageDetector` (exact/prefix/boundary route matching), `element-query` (`visibleText`, env-agnostic), availability parser, warnings detector, diagnostics |
| `selector-config` | Data-only selector configuration, aligned to the mock simulator DOM |
| `validation` | Config schema validation, message validation, log sanitizer |

## Extension (apps/extension)

- `manifest.json`: MV3, `content_security_policy.extension_pages` allows `connect-src ws://127.0.0.1:* ws://localhost:*`.
- `src/background/index.ts`: boot sequence — bridge is assigned **before** `session.initialize()` so early `page_detected` events never hit an unassigned bridge.
- `src/background/account.ts`: `AccountSession` — page detection, workflow reduction, warning emission on state entry (RATE_LIMITED / SECURITY_WARNING), Arabic human messages.
- `src/content/index.ts`: adapter injection + `__AURA_ADAPTER__` diagnostics hook (isolated world — invisible from page JS).
- `src/sidepanel/App.tsx`: pairing, status, manual controls.
- Build: two Vite configs (`vite.config.ts` ESM background+sidepanel, `vite.content.config.ts` content IIFE with `emptyOutDir: false`).

## Control center (apps/control-center)

- `src-tauri/src/bridge.rs`: WS server on `127.0.0.1:8765`; origin check (`chrome-extension://`/`edge-extension://` prefix or allowlist), transport handshake, envelope validation (version 1, direction, kind allowlists, payload object, ≤256 KB), pairing codes (10 min expiry), HMAC challenge.
- `src-tauri/src/scheduler.rs`: 1 s tick; only `READY_FOR_AVAILABILITY` + no human gate + connected + enabled; hard ceilings (10 s min spacing, 6/min per profile, 30/min global); honors global emergency stop.
- `src-tauri/src/state.rs`: `AppState`; event handling; auto emergency-stop on RATE_LIMIT / SECURITY_CHALLENGE / CAPTCHA / PAYMENT warnings; desktop notifications on `slots_available`.
- `src-tauri/src/store.rs`: JSON profile store in the app data dir.
- Frontend: React 18 RTL, polls backend every 2 s (invoke), tabs: overview / accounts / scheduler / logs.

## Mock simulator (mock/almaviva-simulator)

Serves Almaviva-like pages on `http://127.0.0.1:4100` with `data-aura` attributes; `/api/check` returns configurable availability (slots / no-slots / rate-limited). Used by unit tests (adapter) and E2E.

## E2E harness (e2e/)

- `harness.ts`: starts the simulator (4100), a `BridgeServer` (8765), and a control HTTP server (8799) with `/command`, `/reset`, `/installed`, plus a cursor-based event reader.
- `fixtures.ts`: launches Chromium with `--load-extension`, waits for bridge pairing, resets events.
- `flow.spec.ts`: 6 scenarios covering the full booking lifecycle, safety stops, and terminal states.