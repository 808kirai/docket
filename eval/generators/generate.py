"""Write the statement set: 40 M-Pesa-style and 10 bank statements, each with a ground-truth file.

Add --ruled for 12 more M-Pesa statements in a second, ruled layout (see mpesa_ruled.py).

Run it from the repo root with the docsvc virtual env (it has reportlab):

    docsvc/.venv/Scripts/python eval/generators/generate.py --out eval/data/statements

The same seed always gives the same bytes, for the PDFs and the JSON. The output folder gets its
own .gitignore, so generated PDFs can never be committed by accident.
"""

import argparse
import json
import sys
from pathlib import Path
from typing import Any

if __package__ in (None, ""):  # run as a script: make `import generators` work
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from generators.bank import build_bank
from generators.mpesa import build_mpesa
from generators.mpesa_ruled import COUNT as RULED_COUNT
from generators.mpesa_ruled import build_mpesa_ruled
from generators.pdfkit import Pdf

DEFAULT_SEED = 20261201
MPESA_COUNT = 40
BANK_COUNT = 10


def _json_bytes(data: dict[str, Any]) -> bytes:
    """Stable JSON: sorted keys, fixed indent, UTF-8, trailing newline."""
    return (json.dumps(data, indent=2, sort_keys=True, ensure_ascii=False) + "\n").encode("utf-8")


def _write(folder: Path, truth: dict[str, Any], pdf: Pdf) -> dict[str, Any]:
    pdf_name = f"{truth['id']}.pdf"
    truth_name = f"{truth['id']}.json"
    (folder / pdf_name).write_bytes(pdf.data)
    (folder / truth_name).write_bytes(_json_bytes(truth))
    return {
        "id": truth["id"],
        "kind": truth["kind"],
        "pdf": pdf_name,
        "truth": truth_name,
        "cases": truth["cases"],
    }


def generate_all(out_dir: Path, seed: int = DEFAULT_SEED, *, ruled: bool = False) -> list[Path]:
    """Write every statement and its ground truth into `out_dir`. Returns the files written.

    `ruled=True` adds the second M-Pesa layout (mpesa-ruled-001 to mpesa-ruled-012) after the
    other 50. Off by default, so the default set is exactly what it always was.
    """
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / ".gitignore").write_text("*\n", encoding="utf-8")  # never commit generated PDFs

    entries: list[dict[str, Any]] = []
    for number in range(MPESA_COUNT):
        pdf, truth = build_mpesa(seed, number)
        entries.append(_write(out_dir, truth, pdf))
    for number in range(BANK_COUNT):
        pdf, truth = build_bank(seed, number)
        entries.append(_write(out_dir, truth, pdf))
    if ruled:
        for number in range(RULED_COUNT):
            pdf, truth = build_mpesa_ruled(seed, number)
            entries.append(_write(out_dir, truth, pdf))

    manifest = {"seed": seed, "synthetic": True, "statements": entries}
    (out_dir / "manifest.json").write_bytes(_json_bytes(manifest))
    return sorted(path for path in out_dir.iterdir() if path.name != ".gitignore")


def main() -> int:
    parser = argparse.ArgumentParser(description="Make the synthetic statement set.")
    parser.add_argument("--out", type=Path, required=True, help="folder to write into")
    parser.add_argument("--seed", type=int, default=DEFAULT_SEED, help=f"default {DEFAULT_SEED}")
    parser.add_argument(
        "--ruled",
        action="store_true",
        help=f"also write the {RULED_COUNT} ruled-layout M-Pesa ones",
    )
    arguments = parser.parse_args()
    files = generate_all(arguments.out, arguments.seed, ruled=arguments.ruled)
    print(f"Wrote {len(files)} files to {arguments.out} (seed {arguments.seed})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
