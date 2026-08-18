# Local Stabilization Report — AURA Visa Operations System

Date: 2026-08-17
Milestone: 1 stabilization pass (foundation verified end-to-end on the local stack)

## Summary

This pass closed the local-stabilization work items for Milestone 1: the
reported `UNKNOWN_PAGE`-on-`/booking/parameters` reproduction, a rewritten
extension background + Arabic RTL operator side panel with developer
diagnostics, explicit account↔installation binding, multi-install simulation,
regression tests, and a full verification of every layer of the local stack
(extension, protocol, adapter, workflow engine, control center frontend + Rust
backend, mock simulator, E2E).

The production Almaviva site was **not** touched. The maximum status of the
stack remains `READY_FOR_LIVE_MAPPING`; the local milestone verdict below is
`LOCAL_STACK_VERIFIED_READY_FOR_AUDIT`.

## 1. Reproduced and fixed: UNKNOWN_PAGE on /booking/parameters

**Report:** with the correct URL the extension sometimes reported
`UNKNOWN_PAGE` (diagnosed as: page matched by URL, elements not found).

**Root cause (two layers):**

1. **Control center Rust backend** read `state_changed` payloads as
   `{ state, humanGate }` while the extension sends `{ status, detection }`
   (same mismatch for `availability_result`/`warning`). Fixed in
   `apps/control-center/src-tauri/src/state.rs`; 14 Rust tests cover state
   parsing, gate inference, and profile binding.
2. **Adapter detection** had no markers-required downgrade: a URL-matched
   route with **zero expected markers found** fell through to a generic
   outcome instead of an explained `UNKNOWN_PAGE`. Fixed in
   `packages/almaviva-adapter/src/page-detector.ts`: the detection now returns
   `UNKNOWN_PAGE` with explanation reason `markers-missing` and
   `expectedMarkers`/`foundMarkers` lists.

**Regression coverage:** `e2e/regressions.spec.ts` strips the parameters
page's elements and asserts the `markers-missing` explanation; unit tests
cover `markers-missing`, `route-matched`, `no-route-match`,
`outside-origin`, `session-expired-text`, `security_challenge`, and
`rate-limit-text`.

## 2. Detection explanation payload

Every `page_detected` report now carries:

```json
{ "route": "...", "reason": "route-matched | markers-missing | no-route-match | outside-origin | session-expired-text | security_challenge | rate-limit-text", "matchedRoute": "...", "expectedMarkers": ["..."], "foundMarkers": ["..."] }
```

Sent on every detection cause (`boot`, `mutation`, `visibility`, `command`,
`rehydration`) and included in `state_changed` so the side panel and control
center always show *why* a page was classified as it was.

## 3. Extension background + side panel (rewritten)

- **No popup.** The action icon opens the side panel via
  `chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })`
  (asserted by `manifest.test.ts`).
- **Arabic RTL operator dashboard**: connection state, pairing code card,
  current page + detection explanation, account status, availability slot
  dates/times, action buttons (refresh, prepare, check once, stop, focus
  page), label input, live error/protocol codes.
- **Developer Diagnostics** (collapsible): full snapshot (adapter version,
  config version, matched route, expected/found markers, last content message
  time, last protocol event, last error code, recent events).
- **Sanitized export**: Copy / Export / Collect buttons; values are never
  included — no passwords, OTPs, passport/phone/email numbers, form values,
  filenames, payment data, cookies, or tokens.
- Snapshot builder extracted to a pure module with tests
  (`background/snapshot.ts` + `snapshot.test.ts`).

## 4. Real production bug found & fixed: dropped messages during SW boot

While debugging multi-install E2E it surfaced that messages sent to the
**MV3 service worker while it is still booting (or re-booting after idle)
were silently dropped**. This is a genuine production defect (first page
detection lost after SW restart; stale state until the next re-detection).

**Fix:** after boot the background broadcasts `sw_ready` to **all tabs**
(immediately, then at 2 s / 5 s / 10 s); each content script forces a fresh
report (cause `rehydration`). E2E-verified by the multi-install spec (fresh
profiles connect while their SWs are still booting) and the reload
reinjection regression test.

## 5. Protocol: per-installation secrets

The bridge's **single shared secret** (single-secret MVP) made it impossible
for a second browser/extension to ever pair after the first one had —
verified by the failing multi-install E2E. Replaced with a **per-installation
secret map** (installationId → secret) in both the Node reference server
(`packages/protocol`) and the Rust backend (`src/bridge.rs`):

- dev auto-pair works independently for every new installation;
- returning installations authenticate with their own secret via HMAC
  challenge;
- production pairing-code flow unchanged;
- 16 protocol tests incl. a dedicated multi-install auto-pair test.

## 6. Multi-install simulation

`e2e/multi-install.spec.ts` launches **three separate Chromium profiles**,
each running the real extension, connected to **one** bridge:

- distinct installation ids; no cross-talk of workflow states;
- explicit profile↔installation binding rules verified (Rust store tests);
- commands route to the right installation (only the targeted one produces an
  `availability_result`).

## 7. Regression E2E suite

`e2e/regressions.spec.ts` (4 tests):

1. `state_changed` always carries the detection **with explanation**;
2. page reload reinjects cleanly: second `check_once` works and there is
   **exactly one** `availability_result` per check (a duplicate-message bug
   in the content script was found and removed by this test);
3. unmapped route → `UNKNOWN_PAGE` with reason `no-route-match`;
4. `markers-missing` regression (parameters page without its elements).

## 8. Full verification results (final run)

| Check | Result |
|---|---|
| `npm test` (vitest, 7 files) | **92/92 passed** |
| `npm run typecheck` (all workspaces) | clean |
| `npm run build:extension` | dist complete |
| `npm run build:control-center` | built |
| `npm run check:rust` (+ `cargo build`) | clean (1 pre-existing dead-code warning in `store.rs`) |
| `cargo test` (src-tauri) | **14/14 passed** |
| `npm run test:e2e` (Playwright, chromium MV3) | **11/11 passed** (flow 6, regressions 4, multi-install 1) |

Harness ports: simulator **4100**, bridge ws **8765**, control http **8799**.
Dev simulator default: **4110** (`AURA_SIM_PORT`).

## 9. Scope discipline

- No bypass of login / OTP / CAPTCHA / payment / rate limits (human-only).
- No hard-coded one-off fixes; every issue fixed at its root layer with a
  regression test.
- No generic host permissions; `host_permissions` stays
  `http://127.0.0.1/*`, `http://localhost/*`, `https://egy.almaviva-visa.it/*`
  (asserted by `manifest.test.ts`).
- No remote code; CSP `script-src 'self'` + loopback `connect-src`.
- Production site untouched; live selectors remain **not guessed**.

## 10. Open items (non-blocking for the local milestone)

- Manual windowed Tauri smoke (frontend + Rust are verified separately;
  `cargo build` links OK).
- Bridge secret map persistence encrypted at rest + rotation (release
  hardening).
- CI pipeline (proposed steps in `docs/TEST_PLAN.md`).
- Phase 8 LIVE_MAPPING with a human operator on a real account (the next
  milestone; status ceiling stays `READY_FOR_LIVE_MAPPING`).

---

**Local milestone verdict:**

`LOCAL_STACK_VERIFIED_READY_FOR_AUDIT`
