"""Refusals of eval/run.py. These check the rules before any dataset file is opened."""

import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import run  # noqa: E402


class SplitRuleTests(unittest.TestCase):
    def test_dev_runs_for_every_suite(self):
        for suite in run.SUITES:
            path = run.check_request(suite, "dev", allow_restricted=False, ci=False)
            self.assertTrue(path.name.endswith("-dev.jsonl") or path.name == "mandate-dev.jsonl", path.name)

    def test_holdout_is_refused_without_the_flag(self):
        with self.assertRaises(run.Refused):
            run.check_request("redaction", "holdout", allow_restricted=False, ci=False)

    def test_holdout_runs_only_with_the_flag_outside_ci(self):
        path = run.check_request("redaction", "holdout", allow_restricted=True, ci=False)
        self.assertEqual(path.name, "redaction-holdout.jsonl")

    def test_ci_never_runs_a_restricted_split_even_with_the_flag(self):
        with self.assertRaises(run.Refused) as context:
            run.check_request("redaction", "holdout", allow_restricted=True, ci=True)
        self.assertIn("CI", str(context.exception))

    def test_test_split_is_refused_without_the_flag_and_never_opens_a_test_file(self):
        with self.assertRaises(run.Refused):
            run.check_request("redaction", "test", allow_restricted=False, ci=False)
        # Even with the flag, the test split maps to no dataset in the registry, so nothing is opened.
        with self.assertRaises(run.Refused):
            run.check_request("redaction", "test", allow_restricted=True, ci=False)

    def test_a_file_named_as_a_test_file_is_refused_by_name(self):
        original = dict(run.SUITES["redaction"]["files"])
        try:
            run.SUITES["redaction"]["files"]["dev"] = "complaints_test.jsonl"
            with self.assertRaises(run.Refused) as context:
                run.check_request("redaction", "dev", allow_restricted=False, ci=False)
            self.assertIn("never opened", str(context.exception))
        finally:
            run.SUITES["redaction"]["files"] = original

    def test_unknown_suite_and_missing_split_are_refused(self):
        with self.assertRaises(run.Refused):
            run.check_request("nope", "dev", allow_restricted=False, ci=False)
        with self.assertRaises(run.Refused):
            run.check_request("mandate-dev", "holdout", allow_restricted=True, ci=False)


class UserRequestedTests(unittest.TestCase):
    """The summary says the user asked for the run only when --allow-restricted was given. The bridge and the scorer are
    replaced, so no model or dataset is read beyond the dev label file's name and size."""

    def summary(self, allow_restricted: bool) -> dict:
        with tempfile.TemporaryDirectory() as tmp,                 mock.patch.object(run, "RESULTS", Path(tmp)),                 mock.patch.object(run, "run_bridge", return_value={"items": []}),                 mock.patch.object(run, "score_checklist", return_value={}),                 mock.patch.object(run, "git_commit", return_value="abc"):
            path = run.run("checklist-dev", "dev", 1, allow_restricted, ci=False)
            return json.loads(path.read_text(encoding="utf8"))

    def test_false_without_the_flag(self):
        self.assertIs(self.summary(allow_restricted=False)["user_requested"], False)

    def test_true_only_with_the_flag(self):
        self.assertIs(self.summary(allow_restricted=True)["user_requested"], True)


class DiscardReasonTests(unittest.TestCase):
    """The mandate summary counts, by reason code, the answers that were not shown. The bridge is replaced."""

    ITEMS = [
        {"id": "m-001", "gold": "53_4_a", "predicted": "53_4_a", "status": "suggested"},
        {"id": "m-002", "gold": "53_4_b", "predicted": "none", "status": "discarded", "reason": "no_citation"},
        {"id": "m-003", "gold": "53_4_cd", "predicted": "none", "status": "discarded", "reason": "citation_not_in_corpus"},
        {"id": "m-004", "gold": "53_4_cd", "predicted": "none", "status": "discarded", "reason": "no_citation"},
        {"id": "m-005", "gold": "53_4_e", "predicted": "none", "status": "needs_human", "reason": "needs_human:provider_error"},
    ]

    def test_counts_every_reason_over_all_repeats_and_nothing_else(self):
        self.assertEqual(
            run.count_reasons([{"items": self.ITEMS}, {"items": self.ITEMS[:3]}]),
            {"citation_not_in_corpus": 2, "needs_human:provider_error": 1, "no_citation": 3},
        )

    def test_is_empty_when_every_answer_was_shown(self):
        self.assertEqual(run.count_reasons([{"items": self.ITEMS[:1]}]), {})

    def test_the_mandate_summary_carries_the_counts_and_the_other_suites_do_not(self):
        def summary(suite: str) -> dict:
            with tempfile.TemporaryDirectory() as tmp:
                with mock.patch.object(run, "RESULTS", Path(tmp)), \
                        mock.patch.object(run, "run_bridge", return_value={"items": self.ITEMS, "meta": {}}), \
                        mock.patch.object(run, "score_mandate", return_value={}), \
                        mock.patch.object(run, "score_checklist", return_value={}), \
                        mock.patch.object(run, "git_commit", return_value="abc"):
                    return json.loads(run.run(suite, "dev", 1, False, ci=False).read_text(encoding="utf8"))

        self.assertEqual(summary("mandate-dev")["discard_reasons"], {"citation_not_in_corpus": 1, "needs_human:provider_error": 1, "no_citation": 2})
        self.assertNotIn("discard_reasons", summary("checklist-dev"))


if __name__ == "__main__":
    unittest.main()
