"""Builds eval/REPORT.md from the committed run summaries (docs/plan.md, Harness: REPORT.md).

    python eval/report.py            write eval/REPORT.md
    python eval/report.py --check    exit 1 if eval/REPORT.md is not what the summaries produce

Nothing in the report is typed by hand: every number comes from a summary in eval/results/. For each suite the
latest dev run is used. A holdout or test summary appears only if it came from a run the user requested
(user_requested is set by run.py), and it is labelled as such.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RESULTS = ROOT / "eval" / "results"
REPORT = ROOT / "eval" / "REPORT.md"
SUITE_ORDER = ["redaction", "checklist-dev", "mandate-dev"]
UNREVIEWED = "labels not person-reviewed"


def pct(value: float) -> str:
    return f"{value * 100:.1f}%"


def load_summaries(directory: Path) -> list[dict]:
    """Every results summary (not the per-item files), in file-name order."""
    out = []
    for path in sorted(directory.glob("*.json")):
        if path.name.endswith(".items.json"):
            continue
        out.append(json.loads(path.read_text(encoding="utf8")))
    return out


def select(summaries: list[dict]) -> list[dict]:
    """The latest run for each suite and split. Restricted splits only when the run was user-requested."""
    latest: dict[tuple[str, str], dict] = {}
    for summary in summaries:
        split = summary["split"]
        if split != "dev" and not summary.get("user_requested"):
            continue
        key = (summary["suite"], split)
        if key not in latest or summary["started_at"] > latest[key]["started_at"]:
            latest[key] = summary
    order = {name: index for index, name in enumerate(SUITE_ORDER)}
    return sorted(latest.values(), key=lambda s: (order.get(s["suite"], 99), s["split"]))


def metric_rows(summary: dict) -> list[str]:
    """Table rows for each measured metric: value, n, interval, target and whether it was met."""
    targets = summary.get("targets", {})
    rows = []
    for name, value in summary["metrics"].items():
        if name in ("per_repeat", "recall_by_kind") or not (isinstance(value, dict) or isinstance(value, (int, float))):
            continue
        if isinstance(value, dict) and "rate" in value:
            rate = value["rate"]
            if rate is None:
                measured, n, interval = "not measured", str(value.get("n", "")), "—"
            else:
                measured = pct(rate)
                n = str(value["n"])
                interval = f"{pct(value['low'])} to {pct(value['high'])}"
        elif isinstance(value, (int, float)):
            measured, n, interval = f"{value:.3f}", "—", "—"
            rate = value
        else:
            continue
        target = targets.get(name)
        if target is None:
            status = "no target"
        elif rate is None:
            status = "missed"
        else:
            status = "met" if rate >= target else "missed"
        target_text = "—" if target is None else pct(target) if target <= 1 and name != "macro_f1" else f"{target:.2f}"
        rows.append(f"| {name} | {measured} | {n} | {interval} | {target_text} | {status} |")
    consistency = summary["metrics"].get("consistency")
    if isinstance(consistency, dict) and consistency.get("share") is not None:
        flips = len(consistency.get("flips", []))
        rows.append(f"| consistency across {summary['repeats']} repeats | {pct(consistency['share'])} | {consistency['items']} | — | — | {flips} item(s) flip |")
    return rows


def section(summary: dict) -> list[str]:
    lines = [f"## {summary['suite']} ({summary['split']} set)", ""]
    if summary.get("user_requested") and summary["split"] != "dev":
        lines += ["This split was run on the user's request.", ""]
    lines += [
        f"- Run: `{summary['run_id']}` at commit `{summary['commit'][:12]}`",
        f"- Model: {summary['model']} (provider: {summary['provider']}); prompt version: {summary['prompt_version']}",
        f"- Dataset: `{summary['dataset']['file']}`, n = {summary['dataset']['n']}, sha256 `{summary['dataset']['sha256']}`",
        f"- Repeats: {summary['repeats']}",
    ]
    if summary.get("labels") == UNREVIEWED:
        lines.append(f"- **{UNREVIEWED}**: no label in this dataset has a reviewer (reviewed_by is null).")
    else:
        lines.append(f"- Labels: {summary.get('labels', 'not recorded')}")
    lines += ["", "| Metric | Measured | n | 95% interval | Target | Status |", "| --- | --- | --- | --- | --- | --- |"]
    lines += metric_rows(summary)
    missed = summary.get("missed", [])
    lines.append("")
    if missed:
        lines.append("Missed: " + ", ".join(f"{m['metric']} ({pct(m['measured'])} against {pct(m['target'])})" for m in missed if m.get("measured") is not None) + ".")
    else:
        lines.append("Every target in this section is met.")
    lines.append("")
    return lines


def build(summaries: list[dict]) -> str:
    chosen = select(summaries)
    lines = [
        "# Evaluation report",
        "",
        "Generated by `eval/report.py` from the run summaries in `eval/results/`. Do not edit by hand: run `python eval/report.py`.",
        "Every rate is shown with its n and a 95% Wilson interval. Targets are the pass bars in docs/plan.md.",
        "",
    ]
    if not chosen:
        lines += ["No run summaries yet.", ""]
    for summary in chosen:
        lines += section(summary)
    if not any(summary["suite"] == "mandate-dev" for summary in chosen):
        lines += [
            "## mandate-dev (dev set)",
            "",
            "Not in this report. The mandate suite calls the model, and the summaries here were made without its key, so "
            "no mandate result is shown. Run `python eval/run.py --suite mandate-dev --split dev` with the key set to add it.",
            "",
        ]
    return "\n".join(lines).rstrip() + "\n"


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="Build eval/REPORT.md from the run summaries.")
    parser.add_argument("--check", action="store_true", help="fail if REPORT.md is out of date")
    args = parser.parse_args(argv)
    text = build(load_summaries(RESULTS))
    if args.check:
        # Line endings are compared as LF, so a Windows checkout (CRLF) and CI (LF) give the same answer.
        current = REPORT.read_text(encoding="utf8").replace("\r\n", "\n") if REPORT.exists() else ""
        if current != text:
            print("eval/REPORT.md is out of date: run python eval/report.py", file=sys.stderr)
            return 1
        print("eval/REPORT.md is up to date")
        return 0
    REPORT.write_text(text, encoding="utf8", newline="\n")
    print(f"wrote {REPORT}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
