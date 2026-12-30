#!/usr/bin/env python3
"""View By RJ manual APK build (aapt2 + javac + d8 + apksigner).

Gradle is environment me network nahi kar pata, isliye AdMob libraries
tools/fetch_deps.py se deps/ me aati hain aur yahan unke manifest/resources
merge karke signed APK banta hai — shop app ke purane build.sh jaisa tareeka.
JDK/SDK/keystore shop app project se reuse hote hain. Signing password
KS_PASS env var se aata hai (build.sh set karta hai), kabhi print nahi hota.
"""
import json
import os
import pathlib
import shutil
import subprocess
import sys
import xml.etree.ElementTree as ET
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOP = pathlib.Path.home() / "workspace" / "rj-mobile-store-app"
JAVA_HOME = SHOP / "tools" / "jdk-17.0.21.1+2"
BT = SHOP / "android-sdk" / "build-tools" / "34.0.0"
ANDROID_JAR = SHOP / "android-sdk" / "platforms" / "android-34" / "android.jar"
BUILD = ROOT / "build"
APP_ID = "com.viewbyrj.app"
ANDROID_NS = "http://schemas.android.com/apk/res/android"
TOOLS_NS = "http://schemas.android.com/tools"
ET.register_namespace("android", ANDROID_NS)
ET.register_namespace("tools", TOOLS_NS)

# POM resolution se aaye duplicate-class wale jar jo Gradle variant se hata deta hai
EXCLUDE_JARS = {
    "kotlin-stdlib-common-1.8.21.jar",
    "kotlinx-coroutines-core-1.7.1.jar",
}


def run(cmd, **kw):
    print("+", " ".join(str(c) for c in cmd[:6]), "..." if len(cmd) > 6 else "")
    env = dict(os.environ)
    env["JAVA_HOME"] = str(JAVA_HOME)
    env["PATH"] = str(JAVA_HOME / "bin") + ":" + env.get("PATH", "")
    r = subprocess.run([str(c) for c in cmd], env=env, **kw)
    if r.returncode != 0:
        raise SystemExit(f"Command fail: {cmd[0]} (exit {r.returncode})")
    return r


def a_name(el):
    return el.get(f"{{{ANDROID_NS}}}name")


def qualify(el, package):
    """Relative class name (.Foo) ko poora naam banao."""
    for attr in ("name", "targetActivity"):
        key = f"{{{ANDROID_NS}}}{attr}"
        val = el.get(key)
        if val and val.startswith("."):
            el.set(key, package + val)
    for child in el:
        qualify(child, package)


def clean_element(el):
    for key in list(el.attrib):
        if key.startswith(f"{{{TOOLS_NS}}}"):
            del el.attrib[key]
        else:
            val = el.attrib[key]
            if "${applicationId}" in val:
                el.attrib[key] = val.replace("${applicationId}", APP_ID)
    for child in el:
        clean_element(child)


def main():
    if not os.environ.get("KS_PASS"):
        raise SystemExit("KS_PASS env var nahi hai — build.sh se chalao.")
    deps = json.loads((ROOT / "deps" / "deps.json").read_text())

    if BUILD.exists():
        shutil.rmtree(BUILD)
    (BUILD / "aar").mkdir(parents=True)
    (BUILD / "res").mkdir()
    (BUILD / "gen").mkdir()
    (BUILD / "classes").mkdir()
    (BUILD / "dex").mkdir()
    assets_dir = BUILD / "assets"
    shutil.copytree(ROOT / "assets", assets_dir)

    # --- AAR extract + manifest merge ---
    manifest = ET.parse(ROOT / "AndroidManifest.xml")
    mroot = manifest.getroot()
    mroot.set("package", APP_ID)
    mroot.set(f"{{{ANDROID_NS}}}versionCode", "1")
    mroot.set(f"{{{ANDROID_NS}}}versionName", "1.0")
    app_el = mroot.find("application")

    seen_top = {(el.tag, a_name(el)) for el in mroot if el.tag != "application"}
    seen_app = {(el.tag, a_name(el)) for el in app_el}
    packages = []
    res_dirs = []
    class_jars = []
    native_libs = []

    for dep in deps:
        path = ROOT / "deps" / dep["file"]
        if dep["ext"] == "jar":
            if dep["file"] not in EXCLUDE_JARS:
                class_jars.append(path)
            continue
        out = BUILD / "aar" / f"{dep['artifact']}-{dep['version']}"
        out.mkdir(parents=True)
        with zipfile.ZipFile(path) as z:
            z.extractall(out)
        if (out / "classes.jar").exists():
            class_jars.append(out / "classes.jar")
        # AAR ke andar ke extra jar (libs/)
        for extra in sorted(out.glob("libs/*.jar")):
            class_jars.append(extra)
        if (out / "res").is_dir() and any((out / "res").rglob("*")):
            res_dirs.append((dep["artifact"], out / "res"))
        if (out / "assets").is_dir():
            shutil.copytree(out / "assets", assets_dir, dirs_exist_ok=True)
        for so in sorted(out.glob("jni/**/*.so")):
            native_libs.append((f"lib/{so.parent.name}/{so.name}", so))

        aar_manifest = out / "AndroidManifest.xml"
        if not aar_manifest.exists():
            continue
        aroot = ET.parse(aar_manifest).getroot()
        package = aroot.get("package")
        if package:
            packages.append(package)
        for el in aroot:
            if el.tag in ("uses-sdk",):
                continue
            if el.tag == "application":
                for child in el:
                    clean_element(child)
                    if package:
                        qualify(child, package)
                    key = (child.tag, a_name(child))
                    if key in seen_app:
                        continue
                    # Android 12+: intent-filter wale component par exported zaroori
                    if child.tag in ("activity", "service", "receiver", "activity-alias"):
                        if child.find("intent-filter") is not None and \
                                child.get(f"{{{ANDROID_NS}}}exported") is None:
                            child.set(f"{{{ANDROID_NS}}}exported", "false")
                    seen_app.add(key)
                    app_el.append(child)
            else:
                clean_element(el)
                key = (el.tag, a_name(el))
                if key in seen_top:
                    continue
                seen_top.add(key)
                mroot.insert(list(mroot).index(app_el), el)

    merged_manifest = BUILD / "AndroidManifest.xml"
    manifest.write(merged_manifest, encoding="utf-8", xml_declaration=True)
    print(f"Manifest merge: {len(packages)} library packages, "
          f"{len(list(app_el))} application components")

    # --- Resources compile ---
    res_zips = []
    run([BT / "aapt2", "compile", "--dir", ROOT / "res", "-o", BUILD / "res" / "app.zip"])
    res_zips.append(BUILD / "res" / "app.zip")
    for name, res_dir in res_dirs:
        dest = BUILD / "res" / f"{name}.zip"
        run([BT / "aapt2", "compile", "--dir", res_dir, "-o", dest])
        res_zips.append(dest)

    # --- Link ---
    extra = ":".join(sorted(set(packages)))
    run([BT / "aapt2", "link", "-o", BUILD / "unsigned.apk",
         "-I", ANDROID_JAR,
         "--manifest", merged_manifest,
         "-A", assets_dir,
         "--java", BUILD / "gen",
         "--min-sdk-version", "24", "--target-sdk-version", "34",
         "--version-code", "1", "--version-name", "1.0",
         "--extra-packages", extra] + res_zips)

    # --- Java compile ---
    sources = sorted(str(p) for p in (ROOT / "src").rglob("*.java"))
    sources += sorted(str(p) for p in (BUILD / "gen").rglob("*.java"))
    classpath = ":".join([str(ANDROID_JAR)] + [str(j) for j in class_jars])
    run([JAVA_HOME / "bin" / "javac", "-encoding", "UTF-8",
         "-source", "17", "-target", "17",
         "-cp", classpath, "-d", BUILD / "classes"] + sources)

    # --- Dex ---
    class_files = sorted(str(p) for p in (BUILD / "classes").rglob("*.class"))
    run([BT / "d8", "--lib", ANDROID_JAR, "--min-api", "24",
         "--output", BUILD / "dex"] + class_files + [str(j) for j in class_jars])

    # --- Dex + native libs APK me daalo ---
    dex_files = sorted((BUILD / "dex").glob("*.dex"))
    print(f"Dex files: {[d.name for d in dex_files]}, native libs: {len(native_libs)}")
    with zipfile.ZipFile(BUILD / "unsigned.apk", "a", zipfile.ZIP_DEFLATED) as z:
        for dex in dex_files:
            z.write(dex, dex.name)
        for arcname, so in native_libs:
            z.write(so, arcname)

    # --- Align + sign ---
    run([BT / "zipalign", "-f", "4", BUILD / "unsigned.apk", BUILD / "aligned.apk"])
    run([BT / "apksigner", "sign",
         "--ks", SHOP / "rj-mobile-store.keystore",
         "--ks-key-alias", "rjmobilestore",
         "--ks-pass", "env:KS_PASS", "--key-pass", "env:KS_PASS",
         "--v1-signing-enabled", "true",
         "--v2-signing-enabled", "true",
         "--v3-signing-enabled", "true",
         "--out", ROOT / "ViewByRJ.apk", BUILD / "aligned.apk"])

    # --- Verify ---
    run([BT / "apksigner", "verify", "--verbose", ROOT / "ViewByRJ.apk"])
    badging = subprocess.run(
        [str(BT / "aapt2"), "dump", "badging", str(ROOT / "ViewByRJ.apk")],
        capture_output=True, text=True).stdout
    print("\n".join(badging.splitlines()[:5]))
    size = (ROOT / "ViewByRJ.apk").stat().st_size
    print(f"ViewByRJ.apk size: {size} bytes ({size / 1024 / 1024:.2f} MB)")


if __name__ == "__main__":
    sys.exit(main())
