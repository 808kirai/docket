"""The CI eval gate (docs/plan.md, rule 8).

Runs only on pull requests that touch prompts, extraction, redaction or rules (`changed` below). It compares the
dev-set headline metrics in the results files with eval/baseline.json and fails when one has dropped by more
than TOLERANCE (3 points). Dev sets only: the holdout and test sets never run in CI (eval/run.py refuses them).

    python eval/gate.py --baseline eval/baseline.json --results eval/results/<run>.json [...] [--changed FILE]

A suite that has no result in this run is skipped and named in the output: a job that does not run a suite
(for example mandate-dev, which needs an LLM provider) cannot fail the gate.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

TOLERANCE = 0.03

# Headline metrics per suite (the ones the gate compares). These are the same metrics the runner reports.
HEADLINE = {
    "redaction": ("recall", "precision"),
    "checklist-dev": ("recall", "precision"),
    "mandate-dev": ("route_accuracy", "macro_f1"),
}

# Paths whose change makes the gate run: prompts, extraction, redaction and rules.
TRIGGER_PREFIXES = (
    "web/lib/llm",
    "web/lib/mandate/",
    "web/lib/intake/",
    "web/lib/checklist/",
    "web/lib/redact",
    "web/lib/rules/",
    "docsvc/parsers/",
    "docs/legal-rules.md",
    # The files that can change a score without touching a prompt or a rule: the gold labels, the runner,
    # the metrics, the bridge, this gate, the baseline and the CI workflow that runs the gate.
    "eval/data/",
    "eval/run.py",
    "eval/metrics.py",
    "eval/bridge/",
    "eval/gate.py",
    "eval/baseline.json",
    ".github/workflows/ci.yml",
)


def touches_gate(paths: list[str]) -> bool:
    """True when any changed path is a prompt, extraction, redaction or rules file."""
    return any(path.replace("\\", "/").startswith(TRIGGER_PREFIXES) for path in paths)


def headline_values(summary: dict) -> dict[str, float | None]:
    """The rate of each headline metric in one results summary (None when it could not be computed)."""
    metrics = summary["metrics"]
    values: dict[str, float | None] = {}
    for name in HEADLINE.get(summary["suite"], ()):
        value = metrics.get(name)
        values[name] = value.get("rate") if isinstance(value, dict) else value
    return values


def compare(baseline: dict, summaries: list[dict]) -> tuple[list[str], list[str]]:
    """(failures, skipped). A failure is a headline metric more than TOLERANCE below its baseline, or missing."""
    failures: list[str] = []
    skipped: list[str] = []
    by_suite = {summary["suite"]: summary for summary in summaries}
    for suite, expected in baseline["suites"].items():
        summary = by_suite.get(suite)
        if summary is None:
            skipped.append(suite)
            continue
        if summary.get("split") != "dev":
            failures.append(f"{suite}: the gate compares dev runs only (this run is {summary.get('split')!r})")
            continue
        current = headline_values(summary)
        for name, base in expected.items():
            value = current.get(name)
            if value is None:
                failures.append(f"{suite} {name}: not measured")
            elif value < base - TOLERANCE - 1e-9:
                failures.append(f"{suite} {name}: {value:.4f} is more than {TOLERANCE * 100:.0f} points below baseline {base:.4f}")
    return failures, skipped


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="Compare dev results with the baseline.")
    parser.add_argument("--baseline", required=True, type=Path)
    parser.add_argument("--results", nargs="*", default=[], type=Path)
    parser.add_argument("--changed", type=Path, help="a file listing the changed paths, one per line")
    parser.add_argument("--decide", type=Path, help="write run=true|false to this GitHub output file and stop")
    args = parser.parse_args(argv)
    if args.changed is not None:
        paths = [line.strip() for line in args.changed.read_text(encoding="utf8").splitlines() if line.strip()]
        if args.decide is not None:
            with args.decide.open("a", encoding="utf8") as out:
                flag = "true" if touches_gate(paths) else "false"
                out.write(f"run={flag}\n")
            return 0
        if not touches_gate(paths):
            print("gate: no prompt, extraction, redaction or rules file changed; nothing to compare")
            return 0
    if not args.results:
        parser.error("--results is needed to compare with the baseline")
    baseline = json.loads(args.baseline.read_text(encoding="utf8"))
    summaries = []
    for path in args.results:
        summary = json.loads(path.read_text(encoding="utf8"))
        if "suite" not in summary:
            parser.error(f"{path} is not a results summary (use the run's .json, not .items.json)")
        summaries.append(summary)
    failures, skipped = compare(baseline, summaries)
    for suite in skipped:
        print(f"gate: {suite} not run in this job; skipped")
    if failures:
        for failure in failures:
            print(f"FAIL {failure}")
        return 1
    print("gate: dev headline metrics are within 3 points of the baseline")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
