# GitHub Upload Staging Report — 2026-12-30

Repo: `rjmobilewala/rjmobilewala` · Staging: `~/workspace/github-upload/`
**Push nahi kiya gaya — sirf taiyaar folder hai.** Snapshot push kuch delete nahi karta; purane folder (`rj-ai-assistant/`, `rj-mobile-store-website/`, `viewbyrj/`, `jh.html`) waisi hi naam se update honge, naye project naye folder me jaayenge.

Kul: **212 files (is report samet), ~2.78 MiB text** — limit (2000 files / 16 MiB) ke andar.

## Project-wise

| Folder | Source | Files | Size |
|---|---|---:|---:|
| rj-mobile-store-website | `preview-imei-link/site/` (live, sw v70 verify) | 30 | 1,118,970 B |
| rj-imei-check | `rj-imei-check-standalone/` + `rj-imei-check/android/` → `android/` | 21 | 624,977 B |
| viewbyrj | `viewbyrj-site/` + `viewbyrj-app/` source → `android-app/` | 21 | 50,156 B |
| rj-ai-assistant | `rj-ai-everywhere/` (demo-v4 samet) | 68 | 578,924 B |
| rj-microscope-windows | `rj-microscope-windows/` | 10 | 53,672 B |
| rj-cpplus-camera | `rj-cpplus-camera/` (+ tools/pack-neu.py) | 10 | 108,693 B |
| rj-diagnose | `rj-diagnose/` | 20 | 190,337 B |
| rj-travel-video | `rj-travel-video/make_video.py` | 2 | 5,875 B |
| rj-mobile-store-app | `rj-mobile-store-app/` sirf source (1.3 GB me se) | 26 | 175,981 B |
| rate-card | `your_files/rj-mobile-repairing-rate-card/.src/index.html` | 2 | 7,582 B |
| root README.md + ye report | — | 2 | — |

Har project folder me README hai (kya hai, live link, binary/Release note). Root README me poori project list + live links + Release note hai.

## Kya chhoda aur kyun

- **Binary (Release me jaayegi):** saare APK/EXE/PDF/MP4/ZIP/images/icons — website 39, imei-check 22 (screenshots samet), viewbyrj 19, ai-assistant 41, microscope 10, cpplus 3, diagnose 61, travel-video 11 (video+frames), mobile-store-app 54, rate-card PDF 1.
- **Build/vendor:** `node_modules`, `build`, `dist`, `.gradle`, `__pycache__`, `.git`, `bin`, `final`, `deps`, `android-sdk`, JDK/tools (mobile-store-app ka 1.3 GB zyadatar yahi tha), `*.muse-github-snapshot-sync.json`.
- **Secret-naam wali files:** `rj-mobile-store-app/rj-mobile-store.keystore`, `SIGNING-INFO.txt`, `local.properties` — kabhi repo me nahi.
- **Mock-credential test files (shak par roki):** `rj-imei-check/tests.mjs`, `screenshot.mjs`, `scan-tests.mjs` — inme test password / example IMEI-pattern hai; asli hai ya mock, pakka na hone par staging se bahar rakha.
- **Junk:** rate-card ke `render_report.json`, `url_baseline.json` (render bookkeeping, source nahi).
- **Customer data:** `icloud-album/`, records JSON, photos — bilkul nahi liya. `import-records.mjs` script liya hai (code hai, data nahi; code env var se aata hai).
- **rj-cashbook:** chhoda — cancelled/postponed project hai.
- **rj-display:** chhoda — sensitive (display-finder data wala purana project).
- **Blogger:** local source nahi mila — blog sirf Blogger par hai (https://rjmobilestore-darbhanga.blogspot.com/), workspace me uska code/template nahi hai. Sirf goal folder hai, source nahi.

## Secret scan result

Har staged file UTF-8 text verify + pattern scan (private key, api key/token/password assignment, bearer, AWS/GitHub token, Aadhaar/IMEI pattern, keystore/.env/credentials naam):

- **Asli secret koi nahi mila.**
- False positive verify karke rakhe: dono `_worker.js` me `*_SECRET_KEY` KV key ke naam hain (value secret nahi, secret KV me banta hai); `wrangler.toml` me password line comment/placeholder hai; admin/IMEI UI me password field ke placeholder hain; IMEI UI comment me example IMEI format hai, kisi customer ka number nahi.
- Final independent scan: private-key/AWS/GitHub-token/bearer/keystore-password pattern — **0 hit**. Saari files UTF-8, koi binary extension nahi (`_headers` text files samet).

## Push se pehle dhyaan

1. Binary (APK/EXE/PDF/video) GitHub Release me alag se jaayegi — root README me list hai.
2. Keystore/SIGNING-INFO kabhi upload mat karna — APK sign karne ke liye sirf RJ ke paas rahe.
3. `rj-imei-check` ke test files jaan-bujh kar bahar hain; chahiye to mock password badal kar alag se jodein.
