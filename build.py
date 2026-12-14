# ./build.py

# Version: 1.1.1
# Project: Table Checkboxes
# License: MIT
# Developer: Egor Urban

import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

PROJECT_DIR = Path(__file__).resolve().parent
BUILD_DIR = PROJECT_DIR / "build"
PLUGIN_DIR = PROJECT_DIR / "src" / "plugin"
PLUGIN_ID = "md-table-checkboxes"
VERSION_PATTERN = re.compile(r"\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?")



def get_version():
    manifest = json.loads((PROJECT_DIR / "manifest.json").read_text(encoding="utf-8"))
    package = json.loads((PROJECT_DIR / "package.json").read_text(encoding="utf-8"))
    version = manifest.get("version")
    if not isinstance(version, str) or not VERSION_PATTERN.fullmatch(version):
        raise ValueError("Invalid plugin version")
    if manifest.get("id") != PLUGIN_ID or package.get("version") != version:
        raise ValueError("Plugin ID and versions must match")

    return version


def publish_build(ready, target, previous):
    if target.exists():
        target.rename(previous)
    try:
        ready.rename(target)
    except OSError:
        if previous.exists():
            previous.rename(target)
        raise



def main():
    version = get_version()
    npm_path = shutil.which("npm")
    node_path = shutil.which("node")
    if npm_path is None or node_path is None:
        raise RuntimeError("Node.js and npm are required")
    if BUILD_DIR.is_symlink():
        raise ValueError("Build directory must not be a link")

    target = BUILD_DIR / (PLUGIN_ID + "-" + version)
    if target.is_symlink():
        raise ValueError("Build target must not be a link")

    subprocess.run([npm_path, "run", "check"], cwd=PROJECT_DIR, check=True)

    BUILD_DIR.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".md-table-checkboxes-", dir=BUILD_DIR) as temporary:
        ready = Path(temporary) / target.name
        ready.mkdir()
        command = [node_path, "esbuild.config.mjs", str(ready / "main.js")]
        subprocess.run(command, cwd=PROJECT_DIR, check=True)

        sources = (PROJECT_DIR / "manifest.json", PLUGIN_DIR / "styles.css", PROJECT_DIR / "LICENSE")
        for source in sources:
            if source.is_symlink():
                raise ValueError("Build source must not be a link")
            shutil.copy2(source, ready / source.name)
        publish_build(ready, target, Path(temporary) / "previous")

    print("Plugin build is ready: " + str(target))


if __name__ == "__main__":
    main()
