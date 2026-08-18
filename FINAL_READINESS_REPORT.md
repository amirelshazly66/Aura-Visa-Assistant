# Final readiness report

Date: 2026-08-17
Milestones: 1 (foundation, protocol, extension, control center, mock, tests)
+ Phase 1 single-account operator MVP (simple Arabic status, preflight
فحص الجاهزية, operator actions, command response correlation, diagnostics)

## Overall verdict

**READY_FOR_SINGLE_ACCOUNT_LIVE_MAPPING** — the single-account operator loop
(preflight → prepare → check once → stop, all with a simple Arabic status) is
implemented and fully verified against the mock environment. It must NOT be
pointed at the production Almaviva site until Phase 8 (LIVE_MAPPING) replaces
the mock-aligned selector config with human-verified mappings. This is an
engineering decision, not a schedule constraint: guessing live selectors is the
fastest way to trigger account blocks.

## What is delivered and verified

| Capability | Verification |
|---|---|
| MV3 extension (SW + content + side panel, Arabic RTL, **no popup — opens via `openPanelOnActionClick`**; operator dashboard + collapsible Developer Diagnostics with sanitized Copy/Export/Collect; `sw_ready` re-report broadcast after SW boot; **simple-status banner + فحص الجاهزية button + preflight result card**) | build green; E2E green; manifest tests (UTF-8, host_permissions, CSP, side_panel path) |
| Bridge protocol v1 (WS 127.0.0.1, **per-installation secrets** (Node + Rust), HMAC challenge, pairing codes, envelope validation; **extension `response` envelopes forwarded to `onEvent`**) | 19 unit tests incl. real-`ws` handshake with Origin, multi-install auto-pair, preflight envelopes, response forwarding |
| Workflow state machine + safety guards (one in-flight, 4/min default, terminal blocking) | 21 tests |
| Page detection (exact/prefix/boundary + **explanation reasons**: `route-matched`, `markers-missing`, `no-route-match`, `outside-origin`, `session-expired-text`, `security_challenge`, `rate-limit-text`) + availability parsing + warnings | 25 adapter tests incl. explanation tests |
| **Preflight فحص الجاهزية** (8 checks: backend/extension/page/host/auth/page-known/human/ready; eligible only when genuinely ready; no forced refresh in protective states; host:port matching; auth from engine state) | 6 E2E scenarios + protocol envelope tests |
| **Simple Arabic operator statuses** (`simpleStatusFrom`, 11 statuses + tones, Arabic labels) | 10 unit tests |
| Control center (Tauri 2 + React RTL; Rust bridge server, scheduler with hard ceilings, emergency stop, notifications; **operator commands `preflight_profile`/`prepare_profile`/`check_once_profile`/`stop_profile`/`focus_account` + `sanitize_external_url`; response correlation via pending oneshot map; OperatorPanel with big status badge + action bar + preflight panel**) | cargo check + build green; **cargo test 18 passed**; frontend build + typecheck green; label helpers unit-tested (6) |
| Diagnostics enrichment (**host, roles, data-markers — names only, never values**, capped 200) | adapter tests incl. sanitization + caps |
| Mock Almaviva simulator (slots / no-slots / rate-limit modes) | unit + E2E |
| E2E suite (17 scenarios, real MV3 Chromium + bridge + harness): flow 6 + regressions 4 (detection payload, reload reinjection with exactly one `availability_result` per check, UNKNOWN_PAGE explanation, markers-missing) + multi-install 1 (three browser profiles → one bridge, distinct ids, isolated states, command routing) + mvp-phase1 6 (preflight eligible / login not-eligible / unknown page / stop surfaces as توقف للحماية / focus_page focuses without navigating / operator check_once lands exactly one result) | 17/17 green |
| Docs (architecture, security, site flow, account model, live mapping guide, test plan, installation, troubleshooting, release checklist, status, stabilization report, **Phase 1 status, smoke checklist**) | written |

## Hard guarantees

1. No bypass of login, OTP, terms, document upload, CAPTCHA, or payment —
   these gates are human-only by construction (workflow + scheduler both
   enforce it).
2. The browser owns sessions; the desktop owns only the schedule and never
   receives credentials.
3. The scheduler only issues checks from `READY_FOR_AVAILABILITY`, honoring
   per-profile and global ceilings that the UI cannot override (10 s spacing,
   6/min, 30/min).
4. Unknown pages stop automation; the extension reports instead of guessing,
   always with an **explanation** (`route`, `reason`, `matchedRoute`,
   `expectedMarkers`, `foundMarkers`) so the operator can see why.
5. The bridge binds loopback, validates origins, and rejects malformed
   envelopes.
6. Diagnostics exports are **sanitized**: no passwords, OTPs, passport/phone/
   email numbers, form values, filenames, payment data, cookies, or tokens.
7. No message is lost to service-worker boot races: content scripts re-report
   the page on the `sw_ready` broadcast (sent immediately after boot and again
   at 2 s / 5 s / 10 s), and re-detection runs on boot, mutation, visibility,
   command, and rehydration.

## Gate for going live

- [ ] Phase 8 mapping session completed (two independent captures; config
      versioned; zero credential selectors)
- [ ] Bridge secret persistence + rotation (hardening) — the per-installation
      secret map is in-memory for M1
- [ ] `AURA_ALLOWED_EXTENSION_IDS` pinned; negative origin test passed
- [ ] Signed extension + signed installer
- [ ] Manual windowed smoke checklist executed (SMOKE_CHECKLIST.md, A–Q)
- [ ] Post-release smoke checklist (RELEASE_CHECKLIST.md) executed on a real
      account

Local milestone status: **READY_FOR_SINGLE_ACCOUNT_LIVE_MAPPING** (see
PHASE1_MVP_STATUS.md; milestone 1 evidence in LOCAL_STABILIZATION_REPORT.md).
The verdict remains the ceiling until Phase 8.

Until those items close, run automation only against `mock/almaviva-simulator`.

## Residual risks

- Site layout changes after mapping → mitigated by `UNKNOWN_PAGE` + warnings
  detector; re-mapping procedure documented.
- Rate-limit policies of the live site unknown → ceilings are conservative
  (4/min default) and the operator can lower them further; auto emergency
  stop on `RATE_LIMITED`/`SECURITY_WARNING`.
- Local malware on the operator machine defeats the loopback model → operator
  guidance documented (SECURITY.md).

## Sign-off summary

Milestone 1 + Phase 1 single-account MVP: complete and verified
(**READY_FOR_SINGLE_ACCOUNT_LIVE_MAPPING**). Next milestone: Phase 8
LIVE_MAPPING with a human operator on a real account.