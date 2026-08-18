# Release checklist

## Milestone gate

Before any release build:

- [ ] `npm test` — 107/107 unit tests green (8 files, incl. protocol
      multi-install pairing + preflight envelopes + response forwarding,
      adapter explanation + diagnostics sanitization tests, simple-status,
      manifest tests, snapshot builder, control-center labels)
- [ ] `npm run typecheck` — all workspaces clean
- [ ] `npm run build:extension` — dist complete (background.js, content.js,
      sidepanel.js, manifest.json, sidepanel.html, assets/, icons/)
- [ ] `npm run build:control-center` — frontend bundle builds
- [ ] `npm run check:rust` — cargo check clean (also `cargo build` + `cargo test`,
      18 Rust tests incl. `sanitize_external_url`)
- [ ] `npm run test:e2e` — 17/17 Playwright tests green (flow 6, regressions 4,
      multi-install 1, mvp-phase1 6) — proves detection explanations, clean
      reload reinjection (exactly one `availability_result` per check), three
      browser profiles pairing to one bridge with isolated states, preflight
      eligibility rules, stop → توقف للحماية, focus without navigation, and
      operator check_once result ordering
- [ ] Manual windowed smoke checklist (SMOKE_CHECKLIST.md, A–Q) executed

## Phase 8 gate (live mapping)

- [ ] Live routes recorded with captures (two independent sessions, see
      `LIVE_MAPPING_GUIDE.md`)
- [ ] `selector-config` bumped + changelog; zero credential selectors
- [ ] Availability parser verified against real payloads
- [ ] Adapter unit + E2E suites re-run with the new config

## Hardening (before production)

- [ ] Persist the **per-installation** bridge secret map encrypted at rest
      (app data dir; installationId → secret); document rotation procedure —
      currently in-memory (M1)
- [ ] Pin `AURA_ALLOWED_EXTENSION_IDS` in the production config; verify the
      bridge refuses unknown origins (negative test)
- [ ] Restrict `AURA_DEV_AUTO_PAIR` to development builds (assert in code,
      not just env)
- [ ] Signed extension (Chrome Web Store or enterprise policy) — unpacked
      loads are for development only
- [ ] Installer signing (code-sign certificate) for the Tauri bundle
- [ ] Notification sound/action review; sensitive labels opt-in
- [ ] Backup/restore of `profiles.json` documented

## Release artifacts

```powershell
npm run build:extension
npm run tauri build -w apps/control-center
```

- Extension zip: `apps/extension/dist/`
- Control center installer:
  `apps/control-center/src-tauri/target/release/bundle/`
- Bundle all docs + this checklist with the release notes.

## Post-release smoke test (with a real account)

1. Fresh Chrome profile; install the signed extension; load control center.
2. Pair (code flow) — verify HMAC challenge on reconnect after control center
   restart.
3. Manual login → terms → documents → `READY_FOR_AVAILABILITY`.
4. فحص الجاهزية on the ready page → eligible, `جاهز لفحص المواعيد`; on the
   login page → not eligible (`auth` fails). One scheduled check → verify
   `availability_result` in log + notification.
5. Trigger rate limit (mock or site) → verify auto emergency stop.
6. Verify `UNKNOWN_PAGE` behavior after a site layout change — open the side
   panel Developer Diagnostics and confirm the reason is `markers-missing`
   with `expectedMarkers`/`foundMarkers` listed (never a silent guess).
7. Reload the tab mid-check → the extension re-reports its page (side panel
   shows the page again; exactly one `availability_result` per check).
8. إيقاف (stop) → status `توقف للحماية`; preflight afterwards is not eligible
   and the page is not re-adopted/refreshed.