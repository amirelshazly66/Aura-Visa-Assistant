# Security model

## Principles

1. **No automation of authentication.** Login, OTP, terms acceptance, document
   upload, CAPTCHA and payment are human actions in the browser. AURA's code
   never fills these forms and never bypasses rate limits.
2. **Browser owns the session.** Credentials, cookies and the session live only
   in the user's browser profile. The control center can query the *state* of
   the session (`get_state`) but cannot read credentials or replay requests.
3. **Desktop never owns credentials.** The Rust backend stores no passwords,
   no OTPs, no payment data. It stores only operational data: profiles, labels,
   and the bridge secret.
4. **Local-only bridge.** The WebSocket bridge binds to `127.0.0.1` only.

## Bridge transport (packages/protocol, control center bridge.rs)

```
extension                desktop
   │  hello_request          │
   │────────────────────────►│
   │  hello (installationId) │
   │────────────────────────►│
   │  challenge (nonce)      │   (secret already shared)
   │◄────────────────────────│
   │  challenge_response     │   HMAC-SHA256(secret, nonce)
   │────────────────────────►│
   │  paired                 │
   │◄────────────────────────│
```

First pairing (no secret yet): the desktop generates a 6-character code
(alphabet excludes ambiguous characters), the operator enters it in the
browser (or desktop UI registers it); on success a fresh 32-byte secret is
delivered and the secret is then required for every future connection.

- Secrets are compared/verified with constant-time comparison.
- Pairing codes expire after 10 minutes and are single-use.
- In milestone 1 the secret lives in the bridge process memory. Persisting it
  (encrypted at rest in the app data dir) is a release-hardening item.

## Origin validation

- The bridge checks the WebSocket `Origin` header.
- Development builds (`debug` or `AURA_DEV_AUTO_PAIR=1`): auto-pair and any
  extension origin are allowed (with a warning log).
- Production: only `chrome-extension://<id>` / `edge-extension://<id>` origins;
  set `AURA_ALLOWED_EXTENSION_IDS` to pin exact extension IDs (empty list in
  production is refused — extension IDs are mandatory).

## Envelope validation

Every message after pairing is validated before dispatch:

- `version === 1`
- `direction` matches the allowed set for the direction (d2c commands / c2d events)
- `installationId` ≥ 8 chars
- `payload` must be an object
- `kind` must be on the allowlist
- message size ≤ 256 KB

Unknown or malformed messages terminate the connection.

## Extension CSP

`content_security_policy.extension_pages`:

```
script-src 'self'; object-src 'self'; connect-src 'self' ws://127.0.0.1:* ws://localhost:*
```

Without the `connect-src` entries the service worker cannot open the bridge
WebSocket (this was the main E2E blocker).

## Content script isolation

The adapter (`__AURA_ADAPTER__`) lives in the isolated world: the target site's
JavaScript cannot see or tamper with it, and page `evaluate` cannot read it.

## Data minimization

- Logs contain no credentials, no OTPs, no PII beyond the label/center the
  operator chooses to store.
- `validation/log-sanitizer` strips sensitive patterns before logging.
- Availability results carry only `status`, `center`, `visaType`, and timing.

## Known limitations (milestone 1)

- Bridge secret is in-memory (see above).
- No TLS on the bridge — acceptable for a loopback-only control channel; the
  attacker model assumes no local malware on the operator machine.
- Desktop notifications may show center/visa-type labels (operator data).