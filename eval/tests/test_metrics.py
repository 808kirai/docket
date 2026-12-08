"""Unit tests for eval/metrics.py, checked against values worked out by hand (and the table in docs/plan.md)."""

import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from metrics import (  # noqa: E402
    cohen_kappa,
    confusion,
    consistency,
    macro_f1,
    mean_over_repeats,
    per_class_f1,
    rate,
    wilson_interval,
)


class WilsonTests(unittest.TestCase):
    def test_eight_of_ten(self):
        # Standard published value: 8 successes in 10 at 95% is (0.4902, 0.9433).
        low, high = wilson_interval(8, 10)
        self.assertAlmostEqual(low, 0.4902, places=3)
        self.assertAlmostEqual(high, 0.9433, places=3)

    def test_plan_table_eighty_percent(self):
        # docs/plan.md: 80% observed at n = 20, 50, 100, 200 gives these intervals (rounded to whole points).
        expected = {20: (58, 92), 50: (67, 89), 100: (71, 87), 200: (74, 85)}
        for n, (lo_pct, hi_pct) in expected.items():
            low, high = wilson_interval(round(0.8 * n), n)
            self.assertLessEqual(abs(low * 100 - lo_pct), 1.5, f"low at n={n}")
            self.assertLessEqual(abs(high * 100 - hi_pct), 1.5, f"high at n={n}")

    def test_all_right_and_all_wrong_stay_in_range(self):
        low, high = wilson_interval(10, 10)
        self.assertAlmostEqual(high, 1.0)
        self.assertGreater(low, 0.6)
        low, high = wilson_interval(0, 10)
        self.assertEqual(low, 0.0)
        self.assertLess(high, 0.4)

    def test_no_items_means_no_interval(self):
        self.assertIsNone(wilson_interval(0, 0))
        self.assertEqual(rate(0, 0)["rate"], None)

    def test_bad_counts_are_refused(self):
        with self.assertRaises(ValueError):
            wilson_interval(11, 10)
        with self.assertRaises(ValueError):
            wilson_interval(-1, 10)

    def test_rate_carries_n_and_the_interval(self):
        r = rate(8, 10)
        self.assertEqual((r["successes"], r["n"]), (8, 10))
        self.assertAlmostEqual(r["rate"], 0.8)
        self.assertAlmostEqual(r["low"], 0.4902, places=3)


class KappaTests(unittest.TestCase):
    def test_hand_worked_example(self):
        # Observed agreement 3/4 = 0.75. Chance agreement 0.5*0.25 + 0.5*0.75 = 0.5. Kappa = 0.25 / 0.5 = 0.5.
        self.assertAlmostEqual(cohen_kappa(["yes", "yes", "no", "no"], ["yes", "no", "no", "no"]), 0.5)

    def test_full_agreement_is_one(self):
        self.assertAlmostEqual(cohen_kappa(["a", "b", "c"], ["a", "b", "c"]), 1.0)

    def test_no_items_is_none_and_length_mismatch_is_refused(self):
        self.assertIsNone(cohen_kappa([], []))
        with self.assertRaises(ValueError):
            cohen_kappa(["a"], ["a", "b"])

    def test_one_label_for_everything_agreed_is_one(self):
        self.assertAlmostEqual(cohen_kappa(["a", "a"], ["a", "a"]), 1.0)


class F1Tests(unittest.TestCase):
    def test_hand_worked_macro_f1(self):
        # Label a: tp 1, fn 1, fp 0 -> P 1, R 0.5, F1 2/3. Label b: tp 2, fp 1, fn 0 -> P 2/3, R 1, F1 0.8.
        gold = ["a", "a", "b", "b"]
        predicted = ["a", "b", "b", "b"]
        self.assertAlmostEqual(macro_f1(gold, predicted), (2 / 3 + 0.8) / 2)
        scores = per_class_f1(gold, predicted)
        self.assertAlmostEqual(scores["a"]["f1"], 2 / 3)
        self.assertAlmostEqual(scores["b"]["precision"], 2 / 3)

    def test_perfect_prediction_is_one(self):
        self.assertAlmostEqual(macro_f1(["a", "b"], ["a", "b"]), 1.0)

    def test_no_items_is_none(self):
        self.assertIsNone(macro_f1([], []))

    def test_confusion_counts_pairs(self):
        table = confusion(["a", "a", "b"], ["a", "b", "b"])
        self.assertEqual(table, {"a": {"a": 1, "b": 1}, "b": {"b": 1}})


class ConsistencyTests(unittest.TestCase):
    def test_hand_worked_flip(self):
        # Item 0 and item 1 agree on all three repeats. Item 2 changes on the second repeat: 2 of 3 are stable.
        runs = [["a", "b", "c"], ["a", "b", "d"], ["a", "b", "c"]]
        result = consistency(runs)
        self.assertAlmostEqual(result["share"], 2 / 3)
        self.assertEqual(result["flips"], [2])
        self.assertEqual(result["items"], 3)

    def test_identical_repeats_are_fully_consistent(self):
        self.assertEqual(consistency([["a"], ["a"], ["a"]])["share"], 1.0)

    def test_repeats_must_answer_the_same_items(self):
        with self.assertRaises(ValueError):
            consistency([["a", "b"], ["a"]])

    def test_no_repeats_or_items_has_no_share(self):
        self.assertIsNone(consistency([])["share"])
        self.assertIsNone(consistency([[], []])["share"])


class RepeatMeanTests(unittest.TestCase):
    def test_mean_skips_repeats_that_could_not_be_scored(self):
        self.assertAlmostEqual(mean_over_repeats([0.5, None, 1.0]), 0.75)
        self.assertIsNone(mean_over_repeats([None, None]))


if __name__ == "__main__":
    unittest.main()
