"""The mandate summary's discard-reason counts in eval/run.py. The bridge is replaced, so no model is called."""

import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import run  # noqa: E402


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
