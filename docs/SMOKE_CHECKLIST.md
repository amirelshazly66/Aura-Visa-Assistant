# Phase 1 smoke checklist (windowed, human)

Run this on a real Windows desktop with the Tauri control center windowed
(`npm run tauri -w apps/control-center dev`), a real Chrome/Edge profile with
the unpacked extension, and the mock simulator + harness running
(`npm run simulator` / `npm run test:e2e` is NOT required — this is the manual
windowed pass the automated suite cannot cover). One column per run.

| # | Check | Expected | Pass |
|---|---|---|---|
| A | Extension icon opens the side panel (no popup) | Panel opens with Arabic RTL dashboard | |
| B | Pairing | Side panel shows paired / status becomes `غير متصل`→ real state; control center ProfileRow shows the installation bound to the profile | |
| C | Fتح account (فتح الحساب) on the parameters page | Browser tab focuses; no navigation happens; state stays `BOOKING_PARAMETERS` | |
| D | فحص الجاهزية on the availability page (mock signed in) | Report: all 8 items pass, `جاهز لفحص المواعيد`, eligible=true | |
| E | فحص الجاهزية on the login page | Not eligible, item `auth` fails, status `يحتاج تسجيل دخول` | |
| F | فحص الجاهزية on an unmapped route | Not eligible, `page-known` fails, status `حدث خطأ` | |
| G | فحص الجاهزية right after إيقاف (stop) | Eligible=false, status `توقف للحماية`; the page is NOT re-adopted/refreshed | |
| H | تجهيز (prepare) on parameters | Response ok; availability page appears | |
| I | فحص مرة واحدة (check once) | Response ok; `availability_result` visible in the log tab; badge shows `تم العثور على موعد` (with slots) | |
| J | Check with no slots | Status `لا توجد مواعيد` (set simulator availability `none`/`no_slots` first) | |
| K | Stop mid-session | Status `توقف للحماية`; preflight afterwards is not eligible (F/G) | |
| L | Rate limit page | Auto emergency stop; status `توقف للحماية` | |
| M | Reload the tab mid-session | Content script re-reports the page; panel shows the page again | |
| N | Diagnostics | Side panel Developer Diagnostics: host/roles/data-marker names present; exports never contain values (no OTP, no passwords, no applicant data) | |
| O | Control center actions on a DIFFERENT profile than the bound one | Commands fail gracefully with an error message (single-account MVP) | |
| P | Control center restart | Extension reconnects/re-pairs; no stuck `غير متصل` | |
| Q | Stop everything, relaunch, run A–P again on a fresh day | All green | |

Notes: all checks run against `mock/almaviva-simulator` only. Nothing in this
checklist touches the production site. Interval wording: use AURA's defaults
(10 s spacing / 6 per minute / 30 per minute, engine default 4/min) — present
them as application defaults, not as claims about Almaviva limits.
