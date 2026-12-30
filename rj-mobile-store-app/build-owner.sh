#!/bin/bash
# RJ Repair Owner app (sirf owner ke liye, public website par mat dalo)
set -euo pipefail
cd "$(dirname "$0")"
export JAVA_HOME="$PWD/tools/jdk-17.0.21.1+2"
export PATH="$JAVA_HOME/bin:$PATH"
BT="$PWD/android-sdk/build-tools/34.0.0"
ANDROID_JAR="$PWD/android-sdk/platforms/android-34/android.jar"
export TMPDIR="$PWD/build-owner/tmp"
mkdir -p build-owner/gen build-owner/classes build-owner/dex "$TMPDIR"

# 1. Compile resources (customer app wale hi icon/theme)
"$BT/aapt2" compile --dir res -o build-owner/res.zip
# 2. Link resources + owner manifest
"$BT/aapt2" link -o build-owner/unsigned.apk \
  -I "$ANDROID_JAR" \
  --manifest owner/AndroidManifest.xml \
  --java build-owner/gen \
  --min-sdk-version 24 --target-sdk-version 34 \
  --version-code 1 --version-name 1.0 \
  build-owner/res.zip
# 3. Compile Java
find owner/src build-owner/gen -name '*.java' > build-owner/sources.txt
javac -encoding UTF-8 -source 17 -target 17 -cp "$ANDROID_JAR" -d build-owner/classes @build-owner/sources.txt
# 4. Dex
"$BT/d8" --lib "$ANDROID_JAR" --min-api 24 --output build-owner/dex $(find build-owner/classes -name '*.class')
# 5. Add dex to apk
cd build-owner/dex && zip -q ../unsigned.apk classes.dex && cd ../..
# 6. Align
"$BT/zipalign" -f 4 build-owner/unsigned.apk build-owner/aligned.apk
# 7. Sign (same keystore, password via env KS_PASS)
"$BT/apksigner" sign --ks rj-mobile-store.keystore --ks-key-alias rjmobilestore \
  --ks-pass "env:KS_PASS" --key-pass "env:KS_PASS" \
  --out RJRepairOwner.apk build-owner/aligned.apk
# 8. Verify
"$BT/apksigner" verify --verbose RJRepairOwner.apk
"$BT/aapt2" dump badging RJRepairOwner.apk > build-owner/badging.txt; head -5 build-owner/badging.txt
ls -lh RJRepairOwner.apk
