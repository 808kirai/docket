"""The blind "final" split of the redaction suite: registered, restricted, and refused in CI. Opens no dataset."""

import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import run  # noqa: E402


class FinalSplitTests(unittest.TestCase):
    def test_final_is_a_restricted_split(self):
        self.assertIn("final", run.RESTRICTED_SPLITS)

    def test_final_is_refused_without_the_flag(self):
        with self.assertRaises(run.Refused):
            run.check_request("redaction", "final", allow_restricted=False, ci=False)

    def test_final_is_refused_in_ci_even_with_the_flag(self):
        with self.assertRaises(run.Refused) as context:
            run.check_request("redaction", "final", allow_restricted=True, ci=True)
        self.assertIn("CI", str(context.exception))

    def test_final_maps_to_the_blind_file_with_the_flag(self):
        path = run.check_request("redaction", "final", allow_restricted=True, ci=False)
        self.assertEqual(path.name, "redaction-final.jsonl")

    def test_only_the_redaction_suite_has_a_final_split(self):
        for suite in run.SUITES:
            if suite == "redaction":
                continue
            with self.assertRaises(run.Refused):
                run.check_request(suite, "final", allow_restricted=True, ci=False)


if __name__ == "__main__":
    unittest.main()
