"""Tests for eval/report.py, on fixture summaries (no files are read)."""

import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import report  # noqa: E402

SHA = "c3725a686638" + "0" * 52


def redaction(run_id="redaction-dev-1", started="2026-12-07T18:40:00+00:00", split="dev", user_requested=False, recall=0.9545454545454546):
    return {
        "run_id": run_id, "suite": "redaction", "split": split, "started_at": started, "commit": "0456e32cb67f5cfc3e9676c1ea3844994ed25440",
        "model": "none (rules and code only)", "provider": "none", "prompt_version": "none", "repeats": 3,
        "dataset": {"file": "eval/data/redaction-dev.jsonl", "sha256": SHA, "n": 100},
        "labels": "labels not person-reviewed", "user_requested": user_requested,
        "metrics": {
            "recall": {"successes": 189, "n": 198, "rate": recall, "low": 0.9158843545040228, "high": 0.9759046815626607},
            "precision": {"successes": 193, "n": 194, "rate": 0.9948453608247423, "low": 0.9713845415452027, "high": 0.9990894993584871},
            "recall_by_kind": {"person": {"successes": 10, "n": 10, "rate": 1.0, "low": 0.7, "high": 1.0}},
            "per_repeat": [],
        },
        "targets": {"recall": 0.99, "precision": 0.90},
        "missed": [{"metric": "recall", "target": 0.99, "measured": recall}] if recall < 0.99 else [],
    }


class ReportTests(unittest.TestCase):
    def test_figures_come_from_the_summary_with_n_and_interval(self):
        text = report.build([redaction()])
        self.assertIn("| recall | 95.5% | 198 | 91.6% to 97.6% | 99.0% | missed |", text)
        self.assertIn("| precision | 99.5% | 194 | 97.1% to 99.9% | 90.0% | met |", text)

    def test_missed_targets_are_listed(self):
        text = report.build([redaction()])
        self.assertIn("Missed: recall (95.5% against 99.0%).", text)

    def test_every_target_met_says_so(self):
        text = report.build([redaction(recall=0.995)])
        self.assertIn("Every target in this section is met.", text)
        self.assertIn("| recall | 99.5% | 198 | 91.6% to 97.6% | 99.0% | met |", text)

    def test_labels_not_reviewed_is_stated_for_the_section(self):
        self.assertIn("**labels not person-reviewed**", report.build([redaction()]))

    def test_model_prompt_and_dataset_hash_are_shown(self):
        text = report.build([redaction()])
        self.assertIn("Model: none (rules and code only) (provider: none); prompt version: none", text)
        self.assertIn(f"sha256 `{SHA}`", text)
        self.assertIn("commit `0456e32cb67f`", text)

    def test_holdout_is_left_out_unless_the_user_requested_it(self):
        text = report.build([redaction(split="holdout", run_id="redaction-holdout-1")])
        self.assertNotIn("holdout", text)
        self.assertIn("No run summaries yet.", text)

    def test_a_user_requested_holdout_run_is_shown_and_labelled(self):
        text = report.build([redaction(split="holdout", run_id="redaction-holdout-1", user_requested=True)])
        self.assertIn("## redaction (holdout set)", text)
        self.assertIn("This split was run on the user's request.", text)

    def test_the_latest_dev_run_per_suite_is_used(self):
        older = redaction(run_id="old", started="2026-12-07T10:00:00+00:00", recall=0.90)
        newer = redaction(run_id="new", started="2026-12-07T18:00:00+00:00", recall=0.97)
        text = report.build([older, newer])
        self.assertIn("`new`", text)
        self.assertNotIn("`old`", text)

    def test_the_output_is_the_same_every_time(self):
        summaries = [redaction()]
        self.assertEqual(report.build(summaries), report.build(summaries))

    def test_no_summaries_says_so(self):
        self.assertIn("No run summaries yet.", report.build([]))

    def test_macro_f1_shows_a_value_without_an_interval(self):
        summary = {
            "run_id": "m", "suite": "mandate-dev", "split": "dev", "started_at": "2026-12-07T12:00:00+00:00", "commit": "abc", "model": "x", "provider": "gemini",
            "prompt_version": "mandate-v1", "repeats": 3, "dataset": {"file": "f", "sha256": "s", "n": 40}, "labels": "labels not person-reviewed",
            "metrics": {"route_accuracy": {"successes": 32, "n": 40, "rate": 0.8, "low": 0.66, "high": 0.89}, "macro_f1": 0.9123,
                        "consistency": {"share": 0.75, "items": 40, "flips": [3, 9, 20, 31, 35, 36, 38, 39, 1, 2]}},
            "targets": {"route_accuracy": 0.80, "macro_f1": 0.90}, "missed": [],
        }
        text = report.build([summary])
        self.assertIn("| macro_f1 | 0.912 | — | — | 0.90 | met |", text)
        self.assertIn("consistency across 3 repeats | 75.0% | 40 | — | — | 10 item(s) flip |", text)


class BoundaryTests(unittest.TestCase):
    def test_a_rate_exactly_at_its_target_is_met(self):
        self.assertIn("| recall | 99.0% |", report.build([redaction(recall=0.99)]))
        self.assertIn("| 99.0% | met |", report.build([redaction(recall=0.99)]))

    def test_a_rate_just_below_its_target_is_missed(self):
        row = [line for line in report.build([redaction(recall=0.9849)]).splitlines() if line.startswith("| recall |")][0]
        self.assertIn("| recall | 98.5% |", row)
        self.assertTrue(row.endswith("| 99.0% | missed |"), row)

    def test_a_metric_that_was_not_measured_is_missed_and_says_so(self):
        summary = redaction()
        summary["metrics"]["recall"] = {"successes": 0, "n": 0, "rate": None, "low": None, "high": None}
        text = report.build([summary])
        row = [line for line in text.splitlines() if line.startswith("| recall |")][0]
        self.assertIn("not measured", row)
        self.assertTrue(row.endswith("| missed |"), row)


class CheckModeTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.results = Path(self.tmp.name) / "results"
        self.results.mkdir()
        (self.results / "redaction-dev-1.json").write_text(json.dumps(redaction()), encoding="utf8")
        self.report = Path(self.tmp.name) / "REPORT.md"
        patches = [mock.patch.object(report, "RESULTS", self.results), mock.patch.object(report, "REPORT", self.report)]
        for patch in patches:
            patch.start()
            self.addCleanup(patch.stop)

    def test_check_fails_when_the_report_differs_from_the_summaries(self):
        self.report.write_text("stale\n", encoding="utf8")
        self.assertEqual(report.main(["--check"]), 1)

    def test_check_passes_when_the_report_matches_the_summaries(self):
        self.report.write_text(report.build(report.load_summaries(self.results)), encoding="utf8")
        self.assertEqual(report.main(["--check"]), 0)

    def test_without_check_the_report_is_written(self):
        self.assertEqual(report.main([]), 0)
        self.assertEqual(self.report.read_text(encoding="utf8"), report.build(report.load_summaries(self.results)))


class LoadTests(unittest.TestCase):
    def test_per_item_files_are_never_read(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            (folder / "redaction-dev-1.json").write_text(json.dumps(redaction()), encoding="utf8")
            (folder / "redaction-dev-1.items.json").write_text(json.dumps({"texts": ["a text with a name in it"]}), encoding="utf8")
            loaded = report.load_summaries(folder)
        self.assertEqual([s["run_id"] for s in loaded], ["redaction-dev-1"])
        self.assertNotIn("texts", json.dumps(loaded))

    def test_the_report_says_when_the_mandate_suite_is_missing(self):
        text = report.build([redaction()])
        self.assertIn("## mandate-dev (dev set)", text)
        self.assertIn("Not in this report", text)


if __name__ == "__main__":
    unittest.main()
