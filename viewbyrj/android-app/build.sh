#!/bin/bash
# View By RJ — signed release APK build (manual: aapt2 + javac + d8 + apksigner).
# Gradle is environment me network nahi kar pata, isliye AdMob libraries
# tools/fetch_deps.py se deps/ me aati hain (curl se) aur
# tools/build_manual.py unhe merge karke APK banata hai.
# JDK, Android SDK aur keystore shop app project se reuse hote hain:
#   ~/workspace/rj-mobile-store-app/
# Signing password: KS_PASS env var, warna shop app ke SIGNING-INFO.txt se
# build ke time par padha jata hai (kabhi print nahi hota).
set -euo pipefail
cd "$(dirname "$0")"
SHOP_APP="$HOME/workspace/rj-mobile-store-app"

if [ -z "${KS_PASS:-}" ]; then
  KS_PASS="$(sed -n 's/^Password:[[:space:]]*//p' "$SHOP_APP/SIGNING-INFO.txt" | head -1)"
  export KS_PASS
fi
if [ -z "${KS_PASS:-}" ]; then
  echo "KS_PASS nahi mila — build ruk gaya." >&2
  exit 1
fi

if [ ! -f deps/deps.json ]; then
  python3 tools/fetch_deps.py
fi
python3 tools/build_manual.py
