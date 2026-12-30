# rj-mobile-store-app

RJ Mobile Store Android app + owner app source

Live: https://rjmobilestore.pages.dev

Binary note: APK dono, keystore (kabhi repo me nahi), SDK/tools — Release me sirf APK

---

# RJ Mobile Store Android Apps

Free Android apps (WebView wrappers of https://rjmobilestore.pages.dev).

## 1. Customer App — RJ Mobile Store
- Package: `com.rjmobilestore.app`, versionCode 3, versionName 1.2, minSdk 24, targetSdk 34
- Bottom navigation: 🛍️ Store (`/`) · 🔧 Repair (`/repair/`) · 📍 Tracking (`/repair/#track`),
  active button highlights by current page.
- Final APK: `RJMobileStore.apk` (also copied to website at `/app/RJMobileStore.apk`
  for customer download). Same package + same signing key as v1.1, so it updates
  over the old app.
- Rebuild: `KS_PASS=<password> ./build.sh`

## 2. Owner Repair App — RJ Repair Owner (sirf owner ke liye)
- Package: `com.rjmobilestore.owner`, versionCode 1, versionName 1.0, minSdk 24, targetSdk 34
- Source: `owner/` (alag folder), rebuild: `KS_PASS=<password> ./build-owner.sh`
- Khulte hi `https://rjmobilestore.pages.dev/admin/?tab=repairs` khulta hai —
  login ke baad seedha Repair Job Card form. Bottom navigation:
  🔧 Job Card (`?tab=repairs`) · 🛍️ Products (`?tab=products`) · 🧾 Orders (`?tab=orders`).
- Admin deep link website ke `admin/index.html` me hai (`?tab=` whitelist:
  products/customers/orders/repairs/visitors/theme).
- Product photo upload ke liye WebView file chooser hai; receipt ka
  `window.open` dialog WebView me khulta hai upar Print/PDF + Band button ke saath.
- Final APK: `RJRepairOwner.apk` — **ye PUBLIC website/zip me kabhi mat dalo**,
  sirf owner ko chat me bhejo. Customer ko ye app nahi dena hai.

## Signing (dono apps)
- `rj-mobile-store.keystore`, alias `rjmobilestore` — password in `SIGNING-INFO.txt`.
  **Keep keystore + password safe forever; updates must use the same key.**
- Bundled JDK in `tools/` and SDK in `android-sdk/` use hote hain.
- External links (UPI, WhatsApp, tel, social, Maps) open in their own apps.
- Publish free: share the customer APK link from the website / WhatsApp. Google Play
  needs a one-time $25 developer account (not free); direct APK sharing is free.
