#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
export JAVA_HOME="$PWD/tools/jdk-17.0.21.1+2"
export PATH="$JAVA_HOME/bin:$PATH"
BT="$PWD/android-sdk/build-tools/34.0.0"
ANDROID_JAR="$PWD/android-sdk/platforms/android-34/android.jar"
# keytool/d8/apksigner need tmp space
export TMPDIR="$PWD/build/tmp"
mkdir -p build/gen build/classes build/dex "$TMPDIR"

# 1. Compile resources
"$BT/aapt2" compile --dir res -o build/res.zip
# 2. Link resources + manifest -> unsigned apk skeleton + R.java
"$BT/aapt2" link -o build/unsigned.apk \
  -I "$ANDROID_JAR" \
  --manifest AndroidManifest.xml -A assets \
  --java build/gen \
  --min-sdk-version 24 --target-sdk-version 34 \
  --version-code 5 --version-name 1.4 \
  build/res.zip
# 3. Compile Java
find src build/gen -name '*.java' > build/sources.txt
javac -encoding UTF-8 -source 17 -target 17 -cp "$ANDROID_JAR" -d build/classes @build/sources.txt
# 4. Dex
"$BT/d8" --lib "$ANDROID_JAR" --min-api 24 --output build/dex $(find build/classes -name '*.class')
# 5. Add dex to apk
cd build/dex && zip -q ../unsigned.apk classes.dex && cd ../..
# 6. Align
"$BT/zipalign" -f 4 build/unsigned.apk build/aligned.apk
# 7. Sign (password via env KS_PASS)
"$BT/apksigner" sign --ks rj-mobile-store.keystore --ks-key-alias rjmobilestore \
  --ks-pass "env:KS_PASS" --key-pass "env:KS_PASS" \
  --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true \
  --out RJMobileStore.apk build/aligned.apk
# 8. Verify
"$BT/apksigner" verify --verbose RJMobileStore.apk
"$BT/aapt2" dump badging RJMobileStore.apk > build/badging.txt; head -5 build/badging.txt
ls -lh RJMobileStore.apk
