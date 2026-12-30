#!/bin/bash
# RJ IMEI Check v2.2 (owner-only APK, public website par mat dalo)
# Output: ../RJIMEICheck-v22.apk (v2.0 ke upar update hota hai, same package+keystore)
# SDK/JDK/keystore existing rj-mobile-store-app se reuse hote hain.
# Signing password SIGNING-INFO.txt se script ke andar padha jata hai,
# kabhi print nahi hota.
set -euo pipefail
cd "$(dirname "$0")"
APP_HOME="$(cd ../../rj-mobile-store-app && pwd)"
export JAVA_HOME="$APP_HOME/tools/jdk-17.0.21.1+2"
export PATH="$JAVA_HOME/bin:$PATH"
BT="$APP_HOME/android-sdk/build-tools/34.0.0"
ANDROID_JAR="$APP_HOME/android-sdk/platforms/android-34/android.jar"
BUILD="$PWD/build"
export TMPDIR="$BUILD/tmp"
mkdir -p "$BUILD/gen" "$BUILD/classes" "$BUILD/dex" "$TMPDIR"

# 1. Compile resources (RJ launcher icon/theme)
"$BT/aapt2" compile --dir res -o "$BUILD/res.zip"
# 2. Link resources + manifest
"$BT/aapt2" link -o "$BUILD/unsigned.apk" \
  -I "$ANDROID_JAR" \
  --manifest AndroidManifest.xml \
  --java "$BUILD/gen" \
  --min-sdk-version 24 --target-sdk-version 34 \
  --version-code 4 --version-name 2.2 \
  "$BUILD/res.zip"
# 3. Compile Java
find src "$BUILD/gen" -name '*.java' > "$BUILD/sources.txt"
javac -encoding UTF-8 -source 17 -target 17 -cp "$ANDROID_JAR" \
  -d "$BUILD/classes" @"$BUILD/sources.txt"
# 4. Dex
"$BT/d8" --lib "$ANDROID_JAR" --min-api 24 --output "$BUILD/dex" \
  $(find "$BUILD/classes" -name '*.class')
# 5. Add dex to apk
(cd "$BUILD/dex" && zip -q ../unsigned.apk classes.dex)
# 6. Align
"$BT/zipalign" -f 4 "$BUILD/unsigned.apk" "$BUILD/aligned.apk"
# 7. Sign (same keystore; password file se, echo nahi)
KS_PASS="$(sed -n 's/^Password:[[:space:]]*//p' "$APP_HOME/SIGNING-INFO.txt" | head -n 1 | tr -d '\r')"
export KS_PASS
trap 'unset KS_PASS' EXIT
"$BT/apksigner" sign --ks "$APP_HOME/rj-mobile-store.keystore" \
  --ks-key-alias rjmobilestore \
  --ks-pass "env:KS_PASS" --key-pass "env:KS_PASS" \
  --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true \
  --out ../RJIMEICheck-v22.apk "$BUILD/aligned.apk"
unset KS_PASS
trap - EXIT
# 8. Verify
"$BT/apksigner" verify --verbose ../RJIMEICheck-v22.apk
"$BT/aapt2" dump badging ../RJIMEICheck-v22.apk > "$BUILD/badging.txt"
head -5 "$BUILD/badging.txt"
ls -lh ../RJIMEICheck-v22.apk
