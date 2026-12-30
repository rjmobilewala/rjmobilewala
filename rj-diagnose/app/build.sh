#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
STORE="$HOME/workspace/rj-mobile-store-app"
export JAVA_HOME="$STORE/tools/jdk-17.0.21.1+2"
export PATH="$JAVA_HOME/bin:$PATH"
BT="$STORE/android-sdk/build-tools/34.0.0"
ANDROID_JAR="$STORE/android-sdk/platforms/android-34/android.jar"
export TMPDIR="$PWD/build/tmp"
mkdir -p build/gen build/classes build/dex "$TMPDIR"
"$BT/aapt2" compile --dir res -o build/res.zip
"$BT/aapt2" link -o build/unsigned.apk -I "$ANDROID_JAR" \
  --manifest AndroidManifest.xml -A assets --java build/gen \
  --min-sdk-version 24 --target-sdk-version 34 \
  --version-code 1 --version-name 1.0 build/res.zip
find src build/gen -name '*.java' > build/sources.txt
javac -encoding UTF-8 -source 17 -target 17 -cp "$ANDROID_JAR" -d build/classes @build/sources.txt
"$BT/d8" --lib "$ANDROID_JAR" --min-api 24 --output build/dex $(find build/classes -name '*.class')
cd build/dex && zip -q ../unsigned.apk classes.dex && cd ../..
"$BT/zipalign" -f 4 build/unsigned.apk build/aligned.apk
KS_PASS=$(grep -i '^Password:' "$STORE/SIGNING-INFO.txt" | sed 's/^[^:]*:[[:space:]]*//')
export KS_PASS
"$BT/apksigner" sign --ks "$STORE/rj-mobile-store.keystore" --ks-key-alias rjmobilestore \
  --ks-pass "env:KS_PASS" --key-pass "env:KS_PASS" \
  --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true \
  --out ../RJMobileDiagnose.apk build/aligned.apk
unset KS_PASS
"$BT/apksigner" verify --verbose ../RJMobileDiagnose.apk
"$BT/aapt2" dump badging ../RJMobileDiagnose.apk > build/badging.txt
head -6 build/badging.txt
"$BT/aapt2" dump permissions ../RJMobileDiagnose.apk || true
ls -lh ../RJMobileDiagnose.apk
