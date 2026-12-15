"""The eval runner (docs/plan.md, Evaluation: Harness).

    python eval/run.py --suite redaction --split dev --repeats 3

Runs one suite over its dataset through eval/bridge/suite.ts (tsx, run from web/ so the web tsconfig applies),
turns the per-item results into metrics with eval/metrics.py, and writes two files to eval/results/:

  <run id>.json        the summary: run id, commit, model, prompt version, dataset hash, n, metrics with
                       95% Wilson intervals, consistency, the targets and the misses. Committed.
  <run id>.items.json  per-item gold vs predicted for every repeat. Git-ignored: it holds the texts.

Refusals happen before any dataset file is opened:
  - a split other than dev needs --allow-restricted, and CI (the CI environment variable set) never allows it;
  - a dataset whose file name contains "_test" is refused by name, always. Those files are never opened.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from metrics import consistency, macro_f1, mean_over_repeats, rate  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
DATA = ROOT / "eval" / "data"
CORPUS = ROOT / "eval" / "corpus"
RESULTS = ROOT / "eval" / "results"
BRIDGE = ROOT / "eval" / "bridge" / "suite.ts"

# Each suite, the dataset file for each split, and the targets from docs/plan.md (Metrics and pass bars).
SUITES = {
    "redaction": {
        "files": {
            "dev": "redaction-dev.jsonl",
            "holdout": "redaction-holdout.jsonl",
            "final": "redaction-final.jsonl",
            # Made by a separate generator, never used for tuning (eval/data/redaction-independent.meta.json).
            "independent": "redaction-independent.jsonl",
        },
        "targets": {"recall": 0.99, "precision": 0.90},
    },
    "mandate-dev": {
        "files": {"dev": "mandate-dev.jsonl"},
        "targets": {"route_accuracy": 0.80, "macro_f1": 0.90},
    },
    "checklist-dev": {
        "files": {"dev": "checklist-dev.jsonl"},
        "targets": {"recall": 0.90, "precision": 0.80},
    },
}
# "final" is the blind set: made before tuning, run once after it, never opened while tuning.
# "independent" is made by a separate generator and never used for tuning.
RESTRICTED_SPLITS = {"holdout", "test", "final", "independent"}


class Refused(Exception):
    """A run that the rules do not allow. The message says why, and no dataset file is opened."""


def check_request(suite: str, split: str, allow_restricted: bool, ci: bool) -> Path:
    """Decides whether this run may go ahead, and returns the dataset path. Opens nothing."""
    if suite not in SUITES:
        raise Refused(f"unknown suite {suite!r}; known: {', '.join(sorted(SUITES))}")
    if split not in SUITES[suite]["files"]:
        raise Refused(f"suite {suite!r} has no {split!r} dataset")
    if split in RESTRICTED_SPLITS:
        if ci:
            raise Refused("restricted splits never run in CI")
        if not allow_restricted:
            raise Refused(f"split {split!r} is restricted; it runs only with --allow-restricted, on the user's request")
    path = DATA / SUITES[suite]["files"][split]
    if "_test" in path.name:
        raise Refused("test files are never opened by the eval runner")
    return path


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(65536), b""):
            digest.update(block)
    return digest.hexdigest()


def git_commit() -> str:
    try:
        out = subprocess.run(["git", "rev-parse", "HEAD"], cwd=ROOT, capture_output=True, text=True, check=True)
        return out.stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        return "unknown"


def run_bridge(suite: str, dataset: Path) -> dict:
    """One repeat: the bridge prints the per-item results as JSON. Its stderr carries only a message, never a text."""
    npx = shutil.which("npx")
    if npx is None:
        raise Refused("npx is not on PATH; install Node to run the suites")
    command = [npx, "tsx", str(BRIDGE), suite, str(dataset)]
    if suite == "mandate-dev":
        command.append(str(CORPUS))
    proc = subprocess.run(command, cwd=WEB, capture_output=True, text=True)
    if proc.returncode != 0:
        raise Refused(f"bridge failed: {proc.stderr.strip() or 'no message'}")
    return json.loads(proc.stdout)


def score_redaction(repeats: list[dict]) -> dict:
    per_repeat = []
    for run in repeats:
        found = total = predicted = false_alarms = 0
        by_kind: dict[str, list[int]] = {}
        for item in run["items"]:
            predicted += item["predicted"]
            false_alarms += item["falseAlarms"]
            for gold in item["gold"]:
                total += 1
                slot = by_kind.setdefault(gold["kind"], [0, 0])
                slot[1] += 1
                if gold["found"]:
                    found += 1
                    slot[0] += 1
        per_repeat.append({
            "recall": rate(found, total),
            "precision": rate(predicted - false_alarms, predicted),
            "recall_by_kind": {kind: rate(f, t) for kind, (f, t) in sorted(by_kind.items())},
        })
    return {"per_repeat": per_repeat, "recall": mean_rate([r["recall"] for r in per_repeat]),
            "precision": mean_rate([r["precision"] for r in per_repeat])}


def score_checklist(repeats: list[dict]) -> dict:
    per_repeat = []
    for run in repeats:
        tp = fp = fn = 0
        for item in run["items"]:
            gold, predicted = set(item["gold"]), set(item["predicted"])
            tp += len(gold & predicted)
            fp += len(predicted - gold)
            fn += len(gold - predicted)
        per_repeat.append({"recall": rate(tp, tp + fn), "precision": rate(tp, tp + fp), "tp": tp, "fp": fp, "fn": fn})
    return {"per_repeat": per_repeat, "recall": mean_rate([r["recall"] for r in per_repeat]),
            "precision": mean_rate([r["precision"] for r in per_repeat])}


def score_mandate(repeats: list[dict]) -> dict:
    per_repeat = []
    answers_by_repeat = []
    for run in repeats:
        gold = [item["gold"] for item in run["items"]]
        predicted = [item["predicted"] for item in run["items"]]
        answers_by_repeat.append(predicted)
        correct = sum(1 for g, p in zip(gold, predicted) if g == p)
        per_repeat.append({
            "route_accuracy": rate(correct, len(gold)),
            "macro_f1": macro_f1(gold, predicted),
        })
    return {
        "per_repeat": per_repeat,
        "route_accuracy": mean_rate([r["route_accuracy"] for r in per_repeat]),
        "macro_f1": mean_over_repeats([r["macro_f1"] for r in per_repeat]),
        "consistency": consistency(answers_by_repeat),
    }


def count_reasons(repeats: list[dict]) -> dict[str, int]:
    """How many answers were not shown, by the reason code the bridge names (never a text), over all repeats."""
    counts: dict[str, int] = {}
    for outcome in repeats:
        for item in outcome["items"]:
            reason = item.get("reason")
            if reason:
                counts[reason] = counts.get(reason, 0) + 1
    return dict(sorted(counts.items()))


def mean_rate(rates: list[dict]) -> dict:
    """The mean of repeated rates, with the n of the first repeat (every repeat answers the same items)."""
    values = [r["rate"] for r in rates if r["rate"] is not None]
    if not values:
        return {"rate": None, "n": rates[0]["n"] if rates else 0, "low": None, "high": None, "repeats": len(rates)}
    mean = sum(values) / len(values)
    successes = round(sum(r["successes"] for r in rates) / len(rates))
    n = rates[0]["n"]
    interval = rate(successes, n)
    return {"rate": mean, "n": n, "low": interval["low"], "high": interval["high"], "repeats": len(rates)}


def labels_note(dataset: Path) -> tuple[str, int]:
    """Whether a person reviewed the labels. Reported as it is in the file; labels are never changed here."""
    rows = [json.loads(line) for line in dataset.read_text(encoding="utf8").splitlines() if line.strip()]
    reviewed = sum(1 for row in rows if row.get("reviewed_by"))
    if reviewed == 0:
        return "labels not person-reviewed", len(rows)
    return f"reviewed for {reviewed} of {len(rows)} items", len(rows)


def run(suite: str, split: str, repeats: int, allow_restricted: bool, ci: bool) -> Path:
    dataset = check_request(suite, split, allow_restricted, ci)
    if repeats < 1:
        raise Refused("--repeats must be at least 1")
    started = dt.datetime.now(dt.timezone.utc)
    run_id = f"{suite}-{started.strftime('%Y%m%dT%H%M%SZ')}"
    outcomes = [run_bridge(suite, dataset) for _ in range(repeats)]
    if suite == "redaction":
        metrics = score_redaction(outcomes)
    elif suite == "checklist-dev":
        metrics = score_checklist(outcomes)
    else:
        metrics = score_mandate(outcomes)
    targets = SUITES[suite]["targets"]
    misses = []
    for name, target in targets.items():
        value = metrics.get(name)
        measured = value["rate"] if isinstance(value, dict) else value
        if measured is None or measured < target:
            misses.append({"metric": name, "target": target, "measured": measured})
    note, n = labels_note(dataset)
    meta = outcomes[0].get("meta", {})
    summary = {
        "run_id": run_id,
        "suite": suite,
        "split": split,
        "started_at": started.isoformat(),
        "commit": git_commit(),
        "model": meta.get("model", "none (rules and code only)"),
        "provider": meta.get("provider", "none"),
        "prompt_version": meta.get("prompt_version", "none"),
        "repeats": repeats,
        "dataset": {"file": str(dataset.relative_to(ROOT)).replace("\\", "/"), "sha256": sha256_file(dataset), "n": n},
        "labels": note,
        "user_requested": allow_restricted,
        "metrics": metrics,
        "targets": targets,
        "missed": misses,
    }
    if suite == "mandate-dev":
        summary["discard_reasons"] = count_reasons(outcomes)
    RESULTS.mkdir(parents=True, exist_ok=True)
    summary_path = RESULTS / f"{run_id}.json"
    summary_path.write_text(json.dumps(summary, indent=2, ensure_ascii=False) + "\n", encoding="utf8", newline="\n")
    (RESULTS / f"{run_id}.items.json").write_text(
        json.dumps({"run_id": run_id, "repeats": [o["items"] for o in outcomes]}, indent=2, ensure_ascii=False) + "\n",
        encoding="utf8", newline="\n",
    )
    return summary_path


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="Run one eval suite over its dataset.")
    parser.add_argument("--suite", required=True, help=f"one of: {', '.join(sorted(SUITES))}")
    parser.add_argument("--split", default="dev")
    parser.add_argument("--repeats", type=int, default=3)
    parser.add_argument("--allow-restricted", action="store_true", help="needed for any split other than dev; never in CI")
    args = parser.parse_args(argv)
    try:
        summary = run(args.suite, args.split, args.repeats, args.allow_restricted, ci=bool(os.environ.get("CI")))
    except Refused as refusal:
        print(f"refused: {refusal}", file=sys.stderr)
        return 2
    print(f"wrote {summary.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
