# View By RJ — Android App

Fog camera site https://fogvisionbyrj.pages.dev/ ka standalone Android app.
WebView me site khulti hai, camera permission handle hoti hai
(Start Camera par Android CAMERA permission, phir WebView ko video grant),
neeche AdMob banner hai (ad load na ho to banner chhupa rehta hai),
internet na ho to Hindi offline page aata hai.

- Package: `com.viewbyrj.app`, versionName 1.0, versionCode 1
- minSdk 24, targetSdk 34
- Final APK: `ViewByRJ.apk` (signed, shop app wale hi keystore se —
  `~/workspace/rj-mobile-store-app/rj-mobile-store.keystore`, alias `rjmobilestore`)

## AdMob IDs (asli ids lage hain)

AdMob app "View By RJ", banner unit "View By RJ Banner".
Badalna ho to sirf do jagah:

1. App ID — `AndroidManifest.xml` me `com.google.android.gms.ads.APPLICATION_ID` meta-data
2. Banner Unit ID — `src/com/viewbyrj/app/MainActivity.java` ke upar `ADMOB_BANNER_UNIT_ID`

## Rebuild

```bash
./build.sh
```

Gradle is environment me network nahi kar pata (Java connections blocked),
isliye build manual hai: `tools/fetch_deps.py` play-services-ads 23.6.0 aur
uski 54 transitive dependencies curl se `deps/` me lata hai, phir
`tools/build_manual.py` AAR manifest/resources merge karke
aapt2 + javac + d8 + zipalign + apksigner se signed APK banata hai.
JDK, Android SDK aur keystore shop app project se reuse hote hain.
Signing password `KS_PASS` env var se, warna shop app ke `SIGNING-INFO.txt`
se build ke time par padha jata hai (print kabhi nahi hota).

Camera asli phone par test hona baki hai.
