"""Proves the secret scan works: gitleaks must block a fake key and let clean text through.

The fake key is built at run time from random characters, so no secret-looking string is
ever committed to the repo. Needs gitleaks on PATH. Run: python scripts/check_secret_scan.py
"""

import secrets
import shutil
import string
import subprocess
import sys
import tempfile
from pathlib import Path


def scan(folder: Path) -> int:
    """Exit code of a gitleaks scan of `folder`: 0 = clean, 1 = a leak was found."""
    command = ["gitleaks", "dir", str(folder), "--no-banner", "--redact", "--log-level", "error"]
    return subprocess.run(command, capture_output=True, text=True).returncode


def main() -> int:
    if shutil.which("gitleaks") is None:
        print("FAIL: gitleaks is not installed (winget install --id Gitleaks.Gitleaks)")
        return 2

    alphabet = string.ascii_letters + string.digits
    fake_token = "ghp_" + "".join(secrets.choice(alphabet) for _ in range(36))  # GitHub token shape

    with tempfile.TemporaryDirectory() as tmp:
        leaky, clean = Path(tmp, "leaky"), Path(tmp, "clean")
        leaky.mkdir()
        clean.mkdir()
        (leaky / "config.txt").write_text(f"GITHUB_TOKEN={fake_token}\n", encoding="utf-8")
        (clean / "notes.txt").write_text("Synthetic data only. No secrets here.\n", encoding="utf-8")

        blocked, passed = scan(leaky), scan(clean)

    ok = blocked == 1 and passed == 0
    print(f"{'OK' if blocked == 1 else 'FAIL'}: fake key -> gitleaks exit {blocked} (want 1)")
    print(f"{'OK' if passed == 0 else 'FAIL'}: clean text -> gitleaks exit {passed} (want 0)")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
