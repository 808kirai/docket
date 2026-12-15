"""The independent redaction split: restricted, never in CI. Opens no dataset."""

import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import run  # noqa: E402


class IndependentSplitTests(unittest.TestCase):
    def test_refused_without_the_flag(self):
        with self.assertRaises(run.Refused):
            run.check_request("redaction", "independent", allow_restricted=False, ci=False)

    def test_refused_in_ci_even_with_the_flag(self):
        with self.assertRaises(run.Refused) as context:
            run.check_request("redaction", "independent", allow_restricted=True, ci=True)
        self.assertIn("CI", str(context.exception))

    def test_runs_with_the_flag_outside_ci(self):
        path = run.check_request("redaction", "independent", allow_restricted=True, ci=False)
        self.assertEqual(path.name, "redaction-independent.jsonl")

    def test_it_is_a_restricted_split(self):
        self.assertIn("independent", run.RESTRICTED_SPLITS)


if __name__ == "__main__":
    unittest.main()
