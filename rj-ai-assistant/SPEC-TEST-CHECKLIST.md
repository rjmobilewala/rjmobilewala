# RJ AI Assistant v3.0 — Spec + Test Checklist (2026-12-29)

RJ ki maang: ek hi AI assistant laptop + phone dono par, sab knowledge,
"Hey RJ" bolne se active, jo bole kaam shuru. Aaram se, ek-ek part test karke.

## Spec checklist
- [x] Ek shared core (`web/`) — PWA (manifest + service worker + RJ icon),
      phone home-screen install + laptop Chrome/Edge install/app-window
- [x] Android APK v3.0 (versionCode 20, same package com.rjdisplay.finder,
      purane v2.5 ka update), RECORD_AUDIO, native Hindi speech + Hindi TTS,
      "Hey RJ" home-screen widget
- [x] Laptop setup wizard (Welcome/Next/progress/Finish, Desktop + Start Menu
      RJ-logo shortcut, optional auto-start), localhost server + Chrome/Edge
      --app window, khulte hi Hey RJ mode
- [x] Local repairing data FIRST (RJ ke A12/A15/Vivo Y16 groups + pehle groups),
      exact list pehle, koi lecture/junk link nahi; apni list add/edit (localStorage)
- [x] Shop knowledge (website, offer 30% prepaid UPI 30 Jan 2027 tak, delivery,
      COD 50% advance, repair, Spin, Refer, Prime) — number/UPI/private data NAHI
- [x] Free live chain: Pollinations -> LLM7 -> Wikipedia hi/en -> DuckDuckGo ->
      imaandaar fail + Google search button. Koi paid service nahi
- [x] Commands: website/repair/admin kholo, YouTube/Instagram/Google search,
      WhatsApp kholo, time/date, calculator, note save/list, caption, compat,
      general sawal. Message bhejna = pehle confirm, auto-send kabhi nahi
- [x] Voice: bada mic button, "Hey RJ"/"RJ bhai" continuous wake (app khula ho),
      Hindi sunna + Hindi bolna, mute/stop hamesha dikhta hai
- [x] Offline repairing guides (10) bina net
- [ ] Phone lock / app band par wake — Android/iPhone free app ko background me
      sunne nahi deta. Ye limit hai, jhooth nahi bola gaya. Widget tap = sunna chalu

## Test results (is VM par, 2026-12-29)
`node tests/test-core.js` — **25 PASS, 0 FAIL**. Ek asli bug mila aur fix hua:
"Redmi Note 13" ko note command samajh raha tha.
- "Vivo Y16 ka folder kis kis me lagega" -> local exact, 26 models ki poori list
- "Samsung A12 display compatibility" -> local, A12 Universal Folder 11 models
- "Samsung A15 folder" -> local, F15 5G samet list
- "RJ Mobile Store par offer kya hai?" -> 30% OFF (30 Jan 2027 tak) + delivery
- "website kholo" -> https://rjmobilestore.pages.dev khulta hai
- "time kya hai" -> sahi time/date Hindi me
- "250 guna 4" -> 1000; note/caption/YouTube/Google/Instagram sab PASS
- "whatsapp par message bhej do" -> confirm maangta hai, auto-send nahi
- Wake: "Hey RJ website kholo", "RJ bhai", Hindi "आरजे भाई" PASS;
  aam baat par wake nahi hota
- Data me na ho (Redmi Note 13) -> guess nahi, AI/research chain par jata hai
- UI: headless Chrome screenshot se verify — saaf navy/gold, mic + wake + mute/stop
- Web files local server se 200: index/app.js/manifest/sw/icons/guides
- APK: apksigner verify OK (v2+v3), versionCode 20, RECORD_AUDIO, widget component

## Knowledge endpoints — VM se test (sach)
- Pollinations: FAIL is VM par (402 free-limit / connection band) — per-network
  daily limit hai, VM ka network khatm. RJ ke phone/laptop network par fresh
  limit milegi, par guarantee nahi — isliye fallback chain + imaandaar fail hai
- LLM7: 429 rate-limit is VM par
- Wikipedia Hindi summary: ek baar 200 OK (भारत), baad me 429 (VM automated limit)
- DuckDuckGo instant: 200, lekin is sawal par khaali jawab
- Bing search page: 200 (Android bridge research ke liye)
=> General sawal ka live AI jawab is VM se verify NAHI ho paya. Local repairing
   + shop + commands poori tarah verified hain. Pehla general sawal RJ ke
   phone/laptop par hi asli test hoga.

## Sirf RJ ke phone/laptop se verify hoga
1. Phone: APK install -> mic Allow -> "Hey RJ" mode -> boliye "Hey RJ, website kholo"
2. Phone widget: home screen par "Hey RJ" widget lagakar tap
3. Laptop: Setup.bat -> Finish -> mic Allow (Chrome) -> "Hey RJ, time kya hai"
4. Ek general sawal dono par (free AI limit us network par)
5. Hindi awaaz (TTS) us phone/laptop par kaisi lagti hai

## PWA hosting (baki step, RJ ke account me login nahi kiya)
`web/` folder deploy-ready hai. Nayi free Cloudflare Pages site (jaise
rjaiassistant.pages.dev) par daalne se phone par bina APK ke bhi Install hoga.
Live shop website rjmobilestore.pages.dev ko haath nahi lagaya gaya.
