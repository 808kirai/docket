"""Refusals of eval/run.py. These check the rules before any dataset file is opened."""

import os
import sys
import unittest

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


if __name__ == "__main__":
    unittest.main()
