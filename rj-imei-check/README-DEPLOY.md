# RJ IMEI Check — Standalone Deploy Notes (PART A)

- Cloudflare Pages project: **rj-imei-check** → https://rj-imei-check.pages.dev
- KV binding name: **RJ_IMEI_STORE** (bilkul alag naya namespace, main site ke RJ_STORE se alag)
- Source: `site/` | Deploy zip: `../rj-imei-check-standalone.zip` (root zip, `_worker.js` root par, wrangler.toml/APK nahi hai)
- Tests: `node tests.mjs` (80 tests, mock KV) | Screenshots: `node screenshot.mjs` (390px, mock data)

## Parent deploy steps (browser)
1. Cloudflare dashboard → Workers & Pages → KV → **Create namespace** (naya, jaise `RJ_IMEI_STORE` naam se pehchan ke liye).
2. Workers & Pages → Create → Pages → **Upload assets** → project name **rj-imei-check** → `rj-imei-check-standalone.zip` upload karke deploy kijiye.
3. Project → Settings → Bindings → **Add KV namespace binding**: Variable name **RJ_IMEI_STORE**, namespace upar wala naya wala. **Production** ke liye add kijiye (Preview ke liye bhi wahi de sakte hain).
4. Binding ke baad **redeploy** kijiye (Deployments → Retry/Redeploy, ya zip dobara upload) — binding bina redeploy ke live nahi hota.
5. Verify kijiye:
   - https://rj-imei-check.pages.dev/ khule, pehli baar **Owner Setup** dikhe.
   - https://rj-imei-check.pages.dev/api/status → `{"ok":true,"setupDone":false,...}`
   - https://rj-imei-check.pages.dev/api/records bina login → 401
   - https://rj-imei-check.pages.dev/robots.txt → Disallow: /
6. RJ khud pehli baar Setup me apni ID + password banayenge aur Recovery Key kagaz par likhenge. Password/Recovery Key chat me kabhi mat mangaiye.

## Notes
- Sanchar Saathi official page iframe me nahi khulta (X-Frame-Options: sameorigin + CSP frame-ancestors 'self' — 2026-12-30 ko curl se confirm). Web par big button official page ko same tab me kholta hai, Back se wapas; IMEI session me bhara rehta hai. Android app (PART B) me ye andar khulega.
- Official check sirf SMS `KYM <IMEI>` → 14422 ya Sanchar Saathi website (OTP/captcha RJ khud). Koi bypass/fake API nahi.
- Customer ka Aadhaar/address/photo/note browser me encrypt hokar KV me sirf ciphertext save hota hai.
- Staff login bilkul nahi hai, sirf Owner.

## Photo Import Code (chat photo se entry, password bina)

RJ app me **Owner tab → 📥 Photo Import Code → Naya Import Code Banaiye** dabakar
10-minute valid, one-time code banata hai aur chat me Muse ko bhejta hai.
Code se sirf nayi encrypted entry add hoti hai; purana data read/edit/delete
bilkul nahi ho sakta. Server KV me code ka sirf SHA-256 hash save hota hai.

API:
- `POST /api/import-code` (Owner login) → `{code:"XXXX-XXXX", expiresAt, expiresInSec}`
- `POST /api/import/prepare` `{code}` → `{publicKeyJwk, expiresAt, maxRecords:20}`
- `POST /api/import/records` `{code, records:[...]}` →
  `{created:[ids], skipped:[{index,reason}], codeUsed}` (duplicate IMEI skip,
  plaintext sensitive field wala record skip; max 20 records/batch)

Muse script:
```
RJ_IMPORT_CODE=XXXX-XXXX node import-records.mjs --input records.json
node import-records.mjs --input records.json --dry-run
```

Input JSON format (sensitive fields script encrypt karke bhejti hai, server par
sirf ciphertext jata hai; photo paths local files ke hain, script compress karti hai):
```json
{
  "records": [
    {
      "customerName": "Customer Naam",
      "mobile": "9876543210",
      "brand": "Vivo",
      "model": "Y28 5G",
      "imei1": "15-digit IMEI",
      "imei2": "",
      "result": "genuine",
      "checkMethod": "website",
      "consent": true,
      "sensitive": {
        "aadhaar": "12-digit ya khali",
        "address": "Poora address",
        "note": "Optional note"
      },
      "photos": {
        "aadhaarFront": "/path/front.jpg",
        "aadhaarBack": "/path/back.jpg",
        "resultScreenshot": "/path/result.jpg"
      }
    }
  ]
}
```
`result`: genuine / blacklist / duplicate / pending.
`checkMethod`: sms / website / manual. `mobile` optional hai — khali chhod sakte hain; agar bhara hai to 10 digit sahi hona chahiye. Imported record par `source:"photo-import"` lagta hai.

**Adhura record:** photo me model/IMEI na dikhe to `brand`, `model` aur `imei1`
khali chhod sakte hain — record **Pending** save hoga ("Model nahi diya" /
"IMEI nahi diya" dikhega) aur RJ baad me History me record kholkar
brand/model/IMEI/mobile/result poora kar sakta hai. `imei1` bhara ho to 15 digit
sahi hona chahiye; `imei2` tabhi jab `imei1` ho. `customerName` zaroori hai —
naam na mile to `"Naam nahi diya"` likhkar bhejo.

## Photo quality + purane record ki photo update (2026-12-30)

Photo ab **badhiya quality** me save hoti hai: max **2400px**, JPEG quality
high (import script ffmpeg `q:v 2`, app entry canvas `0.92`), per-photo cap
**~2.5M chars** dataURL. Photo pehle se chhoti ho to upscale nahi hota.
Server caps: ciphertext max 10.5M chars (3 photos), owner record body 12M,
import body 80M. Pehle 1200px / 280K chars tha, Aadhaar naam padha nahi ja raha tha.

Purane records ki photo nayi quality se badalne ke liye wahi Photo Import Code:
- `POST /api/import/update-photos` `{code, records:[{imei1, imei2, aadhaarLast4,
  customerName, photoFlags, encrypted}]}` →
  `{updated:[ids], notFound:[index], ambiguous:[index], skipped:[{index,reason}],
  counts, codeUsed}`
- Match pehle IMEI se, na mile to Aadhaar last4 + naam (case/space normalize).
  Ek se zyada match = ambiguous, update nahi hota. Sirf sensitive ciphertext +
  photoFlags + photoUpdatedAt/updatedAt badalte hain; naam/model/IMEI/result/
  mobile bilkul nahi badalte. Plaintext sensitive reject. Code one-time,
  10-minute, hash stored, lockout — bilkul import jaisa. Sirf galat/plaintext
  records aaye to code consume nahi hota.
- Script: `RJ_IMPORT_CODE=XXXX-XXXX node import-records.mjs --input records.json --update-photos`
  (wahi records JSON format; match key ke liye imei1/imei2 ya naam+aadhaar chahiye,
  max 20/batch, high-quality compress + encrypt script karti hai)

## Field update + model-wise History section (2026-12-30)

RJ ki shikayat par: kuch record me naam/model/IMEI/Aadhaar khali reh gaya tha
jabki photo me saaf tha. Ab wahi Import Code purane record ke field bhi
poore/sudhaar sakta hai, aur History model ke section me dikhti hai.

- `POST /api/import/update-photos` records me optional `updates` object:
  `{customerName, brand, model, imei1, imei2, mobile, result, aadhaarLast4}`
  — jo field aaye wahi update, baaki waisa hi. Match key upar wale
  `imei1/imei2` ya `aadhaarLast4 + customerName` hain aur `updates` ki nayi
  value unse alag hai, isliye "Naam nahi diya" → asli naam aur galat IMEI →
  sahi IMEI dono ho sakte hain. Response me `updatedDetails:[{id,fields}]`
  bhi aata hai.
- Naya IMEI kisi **dusre** record me pehle se ho to poora update skip
  (`duplicate_imei`), photo bhi nahi badalti — aadha update kabhi nahi.
  Galat field (mobile/IMEI/result) par bhi skip aur code consume nahi hota,
  theek karke wahi code chalega. IMEI khali karne par result Pending ho
  jata hai (entry/edit jaisa niyam).
- Script `--update-photos` records JSON ke bhare hue
  naam/brand/model/IMEI/mobile/result khud `updates` me bhejti hai. Khali
  field nahi jata (purani value nahi mitegi), "Naam nahi diya" aur result
  `pending` bhi nahi jata (asli naam/result nahi dabega). Naam/IMEI sudhaar
  me purani value match ke liye JSON me `matchName` / `matchImei1` /
  `matchImei2` alag se de sakte hain; `rec.updates` diya ho to wahi sabse upar.
- History ab **model ke naam se alag section** me dikhti hai: header me
  📱 brand + model aur record count, model A-Z, "Model nahi diya" section
  sabse neeche. Search/result/date filter pehle jaisa hi kaam karta hai,
  badge waisa hi hai.
- Tests: `node tests.mjs` 145/145 (field update, duplicate IMEI skip me
  photo bhi nahi badli, galat result par code bacha, model grouping),
  `node scan-tests.mjs` 17/17. Photo quality 2400px waisi hi hai.

## Bada Update Code — ek code, poora update kaam (2026-12-30)

RJ bola "sab code ek sath lelo" — baar-baar code banana pareshan kar raha tha.
Ab Owner tab me do option hain:

- **Normal Import Code** (pehle jaisa): 10-minute, one-time. Nayi entry
  (`/api/import/records`) aur photo/detail update (`/api/import/update-photos`)
  dono me chalta hai.
- **🔁 Bada Update Code**: **60-minute valid, zyada se zyada 30 baar use**,
  sirf `/api/import/update-photos` ke liye. Isse **nayi entry bilkul nahi**
  hogi (`/api/import/records` aur prepare-purpose=import par 401). UI me saaf
  likha hai: 1 ghanta chalega, sirf photo/detail update ke liye hai, kisi ko
  mat do.

Server: KV me alag keys — `import-code.json` (normal) aur `update-code.json`
(bada); dono me sirf SHA-256 hash + `purpose` + `expiresAt` + `usesLeft` +
`maxUses` save hota hai, plaintext code kabhi nahi. Naya code bante hi **usi
purpose** ka purana code band hota hai (normal banne se bada band nahi hota,
ulta bhi nahi). Galat koshish par lockout pehle jaisa (5 galat → 15-minute).
Har successful update batch par bada code ka ek use kharch hota hai
(`usesLeft` ghat-ta hai); sirf galat/plaintext records aaye to use kharch
nahi hota. Uses khatm ya 60-minute poore → code band.

API:
- `POST /api/import-code` (Owner) `{purpose:"update"}` →
  `{code, purpose:"update", maxUses:30, expiresAt, expiresInSec:3600}`;
  bina purpose / `purpose:"import"` → normal code pehle jaisa.
- `POST /api/import/prepare` `{code, purpose:"update"|"import"}` →
  `{publicKeyJwk, purpose, usesLeft, expiresAt, maxRecords:20}`.
  Bada code purpose=import par 401.
- `POST /api/import/update-photos` response me `codeUsed` ke saath
  `usesLeft` + `purpose` bhi aata hai; script bache hue use bata deti hai
  ("Bada Update Code me abhi N use bache hain").
- Script waisi hi: `RJ_IMPORT_CODE=XXXX-XXXX node import-records.mjs --input records.json --update-photos`
  — ek hi Bada Update Code se saare batch ek ke baad ek chal jayenge.

Tests: `node tests.mjs` 160/160 (15 naye: bada code multiple update +
usesLeft 29/28/27, nayi entry par reject, plaintext par use kharch nahi,
normal/bada ek dusre ko band nahi karte, naya bada purane bade ko band,
uses khatm, expiry, normal code ab bhi one-time). Service worker v7.

## Photo Viewer — detail photo bada karke dekhna (2026-12-30)

RJ screenshot bhejkar bola photo me naam nahi dikh raha — photo 2400px
quality me save thi lekin record detail me chhoti width me dikhti thi.
Ab detail me har photo ke neeche "🔍 Photo पर tap करके बड़ा देखिए" likha hai:

- Photo par tap/click → **full-screen viewer**: poori photo badi, upar
  title (Aadhaar आगे/पीछे/Result) + count (1/3), laal **✕ बंद कीजिए** button.
- **Zoom:** do ungli pinch, laptop par mouse scroll, **➕ बड़ा / ➖ छोटा**
  button, do baar tap = bada/chhota. Zoom 1x–8x.
- **Drag:** zoom karke photo kheenchkar idhar-udhar; zoom na ho to
  left/right swipe se agli-pichhli photo.
- **🔄 घुमाइए** button: sideways photo 90° ghumti hai (har photo ki
  rotation alag yaad rehti hai jab tak viewer khula hai).
- **◀ पिछली / अगली ▶** se Aadhaar front/back/result ke beech aage-peeche,
  **⛶ पूरा** se photo wapas poori screen me fit. Keyboard: Esc band,
  ←/→ photo, +/− zoom, R ghumana.
- Mobile + laptop dono par kaam karta hai, saare label Hindi me.
- Tests: `node tests.mjs` 166/166 (6 naye viewer fit/zoom/button/gesture),
  `node scan-tests.mjs` 14 pass. Service worker v8.
  Screenshot (mock): `screenshot-photo-viewer.png`.

## Sanchar Saathi poora flow app ke andar (2026-12-30, v2.2 / sw v9)

RJ ki maang: searching app/website ke andar hi ho, bahar redirect na ho,
yahin blacklist/genuine pata chale. Sarkari rok jo reh gayi: official KYM
page iframe block karta hai (X-Frame-Options sameorigin), captcha+OTP
sarkari hai (bypass nahi), koi public API nahi — isliye result khud
app me nahi aa sakta, RJ official page par check karke result yahin
bharta hai.

- Web Check screen ek hi jagah 3 step: (1) IMEI daalo/barcode scan,
  (2) bada button "Sanchar Saathi par Check kijiye" + IMEI Copy +
  SMS KYM 14422, (3) result yahin bharo — Genuine/Blacklist/Duplicate
  button, result me dikha brand/model, screenshot, customer naam/Aadhaar
  (lock) + sahmati — ek tap save. Entry form me poori detail (Aadhaar
  photo) le jaane ka button bhi hai, IMEI/result/screenshot bhara hua.
- Web par official page same tab me khulta hai; Back aane par IMEI aur
  pending record sessionStorage se yaad rehta hai, Step 3 dikhta hai.
- History ke har Pending record (IMEI wala) par "🔍 Sanchar Saathi Check
  kijiye" button — IMEI apne aap bharta hai, result usi record me update
  hota hai (naya record nahi). Screenshot ho to purana secret browser me
  decrypt karke sirf resultScreenshot badalkar dobara encrypt hota hai;
  server PATCH ab `encrypted`+`photoFlags` leta hai (plaintext reject).
- Android v2.2 (versionCode 4, RJIMEICheck-v22.apk, same keystore):
  Sanchar Saathi tab app ke andar hi hai; Check screen ka button ab
  JS bridge (RJApp.openSanchar, sirf apni site wale WebView me) se IMEI
  clipboard par copy karke seedha Sanchar tab kholta hai — wahan paste
  karke OTP/captcha khud daalna hai. Entry/History se Sanchar link bhi
  app ke andar wale tab me hi khulta hai, browser me nahi.
- Tests: node tests.mjs 178 pass; scan-tests 14 pass.
