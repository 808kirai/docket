"""Tests for eval/gate.py: which changes run the gate, and the 3-point comparison with the baseline."""

import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import gate  # noqa: E402

BASELINE = {"suites": {"redaction": {"recall": 0.95, "precision": 0.99}}}


def summary(suite="redaction", split="dev", recall=0.95, precision=0.99):
    return {"suite": suite, "split": split, "metrics": {"recall": {"rate": recall}, "precision": {"rate": precision}}}


class TriggerTests(unittest.TestCase):
    def test_prompt_extraction_redaction_and_rules_files_run_the_gate(self):
        for path in ["web/lib/llm.ts", "web/lib/mandate/suggest.ts", "web/lib/redact.ts", "web/lib/rules/index.ts", "docsvc/parsers/x.py", "docs/legal-rules.md"]:
            self.assertTrue(gate.touches_gate([path]), path)

    def test_windows_paths_are_read_too(self):
        self.assertTrue(gate.touches_gate([r"web\lib\rules\index.ts"]))

    def test_files_that_can_change_a_score_run_the_gate(self):
        # The gold labels, the runner, the metrics, the bridge, the gate itself, the baseline and the workflow.
        for path in [
            "eval/data/redaction-dev.jsonl",
            "eval/data/checklist-dev.jsonl",
            "eval/run.py",
            "eval/metrics.py",
            "eval/bridge/suite.ts",
            "eval/gate.py",
            "eval/baseline.json",
            ".github/workflows/ci.yml",
        ]:
            self.assertTrue(gate.touches_gate([path]), path)

    def test_other_files_do_not_run_the_gate(self):
        self.assertFalse(gate.touches_gate(["web/components/officer-pages.tsx", "docs/plan.md"]))
        self.assertFalse(gate.touches_gate(["eval/report.py", "eval/REPORT.md", "eval/tests/test_gate.py"]))
        self.assertFalse(gate.touches_gate([]))


class ComparisonTests(unittest.TestCase):
    def test_the_same_numbers_pass(self):
        failures, skipped = gate.compare(BASELINE, [summary()])
        self.assertEqual((failures, skipped), ([], []))

    def test_a_drop_of_exactly_three_points_passes(self):
        failures, _ = gate.compare(BASELINE, [summary(recall=0.92)])
        self.assertEqual(failures, [])

    def test_a_drop_of_more_than_three_points_fails(self):
        failures, _ = gate.compare(BASELINE, [summary(recall=0.9199)])
        self.assertEqual(len(failures), 1)
        self.assertIn("redaction recall", failures[0])

    def test_an_improvement_passes(self):
        failures, _ = gate.compare(BASELINE, [summary(recall=0.99, precision=1.0)])
        self.assertEqual(failures, [])

    def test_a_suite_missing_from_this_job_is_skipped_not_failed(self):
        failures, skipped = gate.compare(BASELINE, [])
        self.assertEqual(failures, [])
        self.assertEqual(skipped, ["redaction"])

    def test_a_holdout_or_test_run_is_refused_by_the_gate(self):
        failures, _ = gate.compare(BASELINE, [summary(split="holdout")])
        self.assertEqual(len(failures), 1)
        self.assertIn("dev runs only", failures[0])

    def test_a_headline_that_could_not_be_measured_fails(self):
        bad = summary()
        bad["metrics"]["recall"] = {"rate": None}
        failures, _ = gate.compare(BASELINE, [bad])
        self.assertIn("not measured", failures[0])

    def test_mandate_compares_route_accuracy_from_its_rate(self):
        baseline = {"suites": {"mandate-dev": {"route_accuracy": 0.80}}}
        current = {"suite": "mandate-dev", "split": "dev", "metrics": {"route_accuracy": {"rate": 0.76}, "macro_f1": 0.9}}
        failures, _ = gate.compare(baseline, [current])
        self.assertEqual(len(failures), 1)
        self.assertIn("route_accuracy", failures[0])


if __name__ == "__main__":
    unittest.main()
