# Client installation (operator guide)

## Requirements

- Windows 10/11 (target platform; other OSes untested)
- Chrome or Edge (Chromium-based)
- Node.js 22+ (development only; end users need the bundled app)
- Rust 1.97+ + MSVC toolchain (development only)

## 1. Build the extension

```powershell
npm install
npm run build:extension
```

Load in Chrome:
1. `chrome://extensions`
2. Enable **Developer mode**
3. **Load unpacked** → `apps/extension/dist`

Load in Edge: same steps at `edge://extensions`.

## 2. Control center

End users get the bundled installer (`npm run tauri build -w apps/control-center`
produces the MSI/NSIS in `apps/control-center/src-tauri/target/release/bundle/`).
Developers can run `npm run tauri -w apps/control-center dev`.

## 3. First connection (pairing)

Development builds auto-pair (`AURA_DEV_AUTO_PAIR=1`). For production:

1. Start the control center. The bridge listens on `ws://127.0.0.1:8765`.
2. Set `AURA_ALLOWED_EXTENSION_IDS` to the exact extension IDs (comma
   separated) — required in production builds.
3. Open the extension side panel → connect → the bridge responds
   `pairing_code_required`.
4. Enter the 6-character code (shown in the extension UI or registered from
   the control center's pairing box). Codes expire after 10 minutes.
5. A 32-byte secret is now shared; every future connection requires the HMAC
   challenge-response.

## 4. First run with a real account

1. Open the Almaviva site in the same browser profile as the extension.
2. **Log in manually.** Accept terms, enter applicant details and upload
   documents manually.
3. Stop at the booking-parameters / availability page so the extension reports
   `READY_FOR_AVAILABILITY`.
4. In the control center, create a profile and enable its scheduler (interval
   ≥ 30 s, max ≤ 10/min; defaults 60 s / 4/min).
5. Watch the log; on `SLOTS_AVAILABLE` a desktop notification fires and you
   complete the booking **by hand** (payment is never automated).

## 5. Safety

- The red **إيقاف الطوارئ (emergency stop)** in the control center halts the
  scheduler and refuses further checks.
- Critical warnings (rate limit, security challenge, CAPTCHA, payment) stop
  automation automatically.
- Never run checks faster than the site tolerates; the system enforces hard
  ceilings (10 s spacing, 6/min per profile, 30/min global) even if the UI is
  misconfigured.

## Troubleshooting

See [TROUBLESHOOTING.md](TROUBLESHOOTING.md).