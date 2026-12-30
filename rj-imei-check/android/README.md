# RJ IMEI Check — Android app (owner-only, public nahi)

Build: `bash build.sh` → `../RJIMEICheck-v2.apk`
Package `com.rjmobilestore.imeicheck`, same keystore as RJ Mobile Store app
(password `SIGNING-INFO.txt` se script padhta hai, kabhi print nahi hota).
App chhota hai (~38 KB) kyunki data Cloudflare par hai — app sirf darwaza hai.

## v2.0 (2026-12-30)
RJ ki correction: Sanchar Saathi app ke andar, main website app me kahin nahi.
- Neeche 3 tabs hamesha visible: 🔍 Sanchar Saathi | ➕ Entry | 🕘 History.
  Upar header me "RJ IMEI Check v2.0" hamesha dikhta hai.
- Sanchar Saathi tab: official KYM page
  `https://ceir.sancharsaathi.gov.in/Device/SancharSaathiKym.jsp`
  alag WebView me app ke andar (OTP/captcha/result andar hi).
  Pehli baar tab dabane par load hota hai; tab switch par OTP page
  reload nahi hota. WebView pehchan ("; wv") hatayi gayi hai taaki
  sarkari site page na roke; mixed content compatibility mode.
- Entry/History: standalone site `https://rj-imei-check.pages.dev/#entry`
  aur `#history`, ek hi shared WebView me hash navigation se — owner
  login session (cookie + DOM/session storage) dono tab par ek rehta
  hai, app band karke kholne par bhi login bacha rehta hai (cookie flush).
- Entry/History page se Sanchar Saathi link dabaye to browser me nahi,
  app ke Sanchar Saathi tab me khulta hai.
- Back: pehle WebView history; root par non-Entry tab se Entry tab;
  Entry root par app band.
- sms:/tel:/mailto:/WhatsApp/UPI external sahi app me; file chooser
  camera+gallery (Aadhaar photo); JS, DOM storage, cookies +
  third-party cookies on.
- Loading progress bar + splash; offline/SSL error par Hindi message +
  "Dobara try kijiye" button (blank safed screen nahi). SSL error
  ignore nahi hota — page rok kar bataya jata hai.
- versionCode 2 / versionName 2.0, same package+keystore — v1.0 ke
  upar seedha update install hota hai.

## v1.0
Main site admin IMEI tab kholta tha — RJ ne mana kiya, v2.0 me hata diya.
