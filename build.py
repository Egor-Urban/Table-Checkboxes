# ./build.py

# Version: 1.1.1
# Project: Table Checkboxes
# License: MIT
# Developer: Egor Urban

import shutil
import subprocess
from pathlib import Path

PROJECT_DIR = Path(__file__).resolve().parent



def main():
    npm = shutil.which("npm")
    if npm is None:
        raise RuntimeError("Node.js and npm are required")

    subprocess.run([npm, "run", "build"], cwd=PROJECT_DIR, check=True)


if __name__ == "__main__":
    main()
