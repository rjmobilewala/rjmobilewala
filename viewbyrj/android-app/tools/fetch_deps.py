#!/usr/bin/env python3
"""play-services-ads aur uski saari transitive dependencies curl se download karo.

Gradle is environment me network nahi kar pata (Java connections blocked),
isliye manual build ke liye AAR/JAR yahan se aate hain. POM parse karke
compile/runtime dependencies recursively resolve hoti hain; ek hi module ke
kai version milein to sabse naya version rakha jata hai (Gradle jaisa).
"""
import json
import pathlib
import re
import subprocess
import sys
import xml.etree.ElementTree as ET

ROOT = pathlib.Path(__file__).resolve().parent.parent
DEPS_DIR = ROOT / "deps"
REPOS = [
    "https://dl.google.com/dl/android/maven2",
    "https://repo.maven.apache.org/maven2",
]
NS = {"m": "http://maven.apache.org/POM/4.0.0"}
START = [("com.google.android.gms", "play-services-ads", "23.6.0")]


def curl(url, dest):
    r = subprocess.run(
        ["curl", "-fsSL", "--max-time", "120", url, "-o", str(dest)],
        capture_output=True, text=True)
    return r.returncode == 0 and dest.exists() and dest.stat().st_size > 0


def artifact_url(group, artifact, version, filename):
    path = group.replace(".", "/") + f"/{artifact}/{version}/{filename}"
    return [f"{repo}/{path}" for repo in REPOS]


def fetch_file(group, artifact, version, filename, dest):
    if dest.exists() and dest.stat().st_size > 0:
        return True
    for url in artifact_url(group, artifact, version, filename):
        if curl(url, dest):
            return True
    return False


def version_key(v):
    parts = re.split(r"[.\-]", v)
    key = []
    for p in parts:
        key.append((0, int(p), "") if p.isdigit() else (1, 0, p))
    return key


def clean_version(v):
    return v.strip().strip("[]()").split(",")[0].strip()


def text(el, tag):
    child = el.find(f"m:{tag}", NS)
    return child.text.strip() if child is not None and child.text else None


def parse_pom(group, artifact, version, depth=0):
    """(packaging, [(group, artifact, version, type), ...])"""
    pom_name = f"{artifact}-{version}.pom"
    pom_path = DEPS_DIR / "poms" / f"{group}__{artifact}__{version}.pom"
    pom_path.parent.mkdir(parents=True, exist_ok=True)
    if not fetch_file(group, artifact, version, pom_name, pom_path):
        raise SystemExit(f"POM nahi mila: {group}:{artifact}:{version}")
    root = ET.parse(pom_path).getroot()

    props = {}
    props_el = root.find("m:properties", NS)
    if props_el is not None:
        for child in props_el:
            tag = child.tag.split("}")[-1]
            if child.text:
                props[tag] = child.text.strip()
    props.setdefault("project.version", version)
    props.setdefault("pom.version", version)
    props.setdefault("project.groupId", group)

    managed = {}
    parent = root.find("m:parent", NS)
    if parent is not None and depth < 5:
        pg, pa, pv = text(parent, "groupId"), text(parent, "artifactId"), text(parent, "version")
        if pg and pa and pv:
            _, parent_deps = parse_pom(pg, pa, clean_version(pv), depth + 1)
            for g, a, v, t in parent_deps:
                managed[(g, a)] = v

    def resolve(value):
        if value is None:
            return None
        for _ in range(5):
            m = re.search(r"\$\{([^}]+)\}", value)
            if not m:
                break
            value = value.replace(m.group(0), props.get(m.group(1), m.group(0)))
        return value

    dm = root.find("m:dependencyManagement/m:dependencies", NS)
    if dm is not None:
        for dep in dm.findall("m:dependency", NS):
            g, a = resolve(text(dep, "groupId")), resolve(text(dep, "artifactId"))
            v = resolve(text(dep, "version"))
            if g and a and v:
                managed[(g, a)] = clean_version(v)

    packaging = text(root, "packaging") or "jar"
    deps = []
    deps_el = root.find("m:dependencies", NS)
    if deps_el is not None:
        for dep in deps_el.findall("m:dependency", NS):
            scope = text(dep, "scope") or "compile"
            if scope in ("test", "provided", "system", "import"):
                continue
            if (text(dep, "optional") or "false") == "true":
                continue
            g = resolve(text(dep, "groupId"))
            a = resolve(text(dep, "artifactId"))
            v = resolve(text(dep, "version")) or managed.get((g, a))
            if not (g and a and v):
                continue
            deps.append((g, a, clean_version(v), text(dep, "type") or "jar"))
    return packaging, deps


def main():
    DEPS_DIR.mkdir(exist_ok=True)
    chosen = {}  # (group, artifact) -> version
    queue = list(START)
    packaging_of = {}
    while queue:
        group, artifact, version = queue.pop(0)
        key = (group, artifact)
        if key in chosen and version_key(chosen[key]) >= version_key(version):
            continue
        chosen[key] = version
        packaging, deps = parse_pom(group, artifact, version)
        packaging_of[key] = packaging
        for g, a, v, _t in deps:
            if (g, a) not in chosen or version_key(v) > version_key(chosen[(g, a)]):
                queue.append((g, a, v))

    result = []
    for (group, artifact), version in sorted(chosen.items()):
        packaging = packaging_of.get((group, artifact), "jar")
        exts = ["aar", "jar"] if packaging in ("aar", "bundle") else ["jar", "aar"]
        got = None
        for ext in exts:
            filename = f"{artifact}-{version}.{ext}"
            dest = DEPS_DIR / filename
            if fetch_file(group, artifact, version, filename, dest):
                got = (filename, ext)
                break
        if not got:
            raise SystemExit(f"Artifact nahi mila: {group}:{artifact}:{version}")
        result.append({"group": group, "artifact": artifact,
                       "version": version, "file": got[0], "ext": got[1]})
        print(f"{group}:{artifact}:{version} -> {got[0]}")

    (DEPS_DIR / "deps.json").write_text(json.dumps(result, indent=1))
    print(f"Total {len(result)} dependencies deps/ me aa gayi.")


if __name__ == "__main__":
    sys.exit(main())
