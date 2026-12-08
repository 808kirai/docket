"""Metrics for the eval harness (docs/plan.md, Evaluation).

Standard library only, so the numbers do not depend on an install. Every rate is reported with its n and a
95% Wilson score interval (rule 4). Agreement is Cohen's kappa (rule 2). Consistency is the share of items
that get the same answer on every repeat, and the items that flip are listed (rule 5).
"""

from __future__ import annotations

import math
from collections import Counter
from typing import Hashable, Sequence

Z_95 = 1.959963984540054


def wilson_interval(successes: int, n: int, z: float = Z_95) -> tuple[float, float] | None:
    """The Wilson score interval for a proportion. None when n is 0 (no interval without items)."""
    if n <= 0:
        return None
    if not 0 <= successes <= n:
        raise ValueError("successes must be between 0 and n")
    p = successes / n
    z2 = z * z
    denominator = 1 + z2 / n
    centre = (p + z2 / (2 * n)) / denominator
    half = z * math.sqrt(p * (1 - p) / n + z2 / (4 * n * n)) / denominator
    return (max(0.0, centre - half), min(1.0, centre + half))


def rate(successes: int, n: int) -> dict:
    """A proportion with its n and interval, in the shape the results files store."""
    interval = wilson_interval(successes, n)
    if interval is None:
        return {"successes": successes, "n": n, "rate": None, "low": None, "high": None}
    low, high = interval
    return {"successes": successes, "n": n, "rate": successes / n, "low": low, "high": high}


def cohen_kappa(first: Sequence[Hashable], second: Sequence[Hashable]) -> float | None:
    """Cohen's kappa for two labellers over the same items. None when there are no items.

    A value of 1 means full agreement; 0 means agreement no better than chance. When chance agreement is
    already 1 (both labellers gave one label to every item), kappa is 1 when they agree and 0 otherwise.
    """
    if len(first) != len(second):
        raise ValueError("both labellers must label the same items")
    n = len(first)
    if n == 0:
        return None
    observed = sum(1 for a, b in zip(first, second) if a == b) / n
    count_a, count_b = Counter(first), Counter(second)
    expected = sum((count_a[label] / n) * (count_b[label] / n) for label in set(count_a) | set(count_b))
    if expected == 1.0:
        return 1.0 if observed == 1.0 else 0.0
    return (observed - expected) / (1 - expected)


def confusion(gold: Sequence[Hashable], predicted: Sequence[Hashable]) -> dict[str, dict[str, int]]:
    """Counts of (gold, predicted) pairs, as table[gold][predicted]."""
    if len(gold) != len(predicted):
        raise ValueError("gold and predicted must have the same length")
    table: dict[str, dict[str, int]] = {}
    for g, p in zip(gold, predicted):
        table.setdefault(str(g), {})
        table[str(g)][str(p)] = table[str(g)].get(str(p), 0) + 1
    return table


def per_class_f1(gold: Sequence[Hashable], predicted: Sequence[Hashable]) -> dict[str, dict[str, float]]:
    """Precision, recall and F1 for every label that appears in gold or predicted."""
    if len(gold) != len(predicted):
        raise ValueError("gold and predicted must have the same length")
    labels = set(gold) | set(predicted)
    out: dict[str, dict[str, float]] = {}
    for label in sorted(labels, key=str):
        tp = sum(1 for g, p in zip(gold, predicted) if g == label and p == label)
        fp = sum(1 for g, p in zip(gold, predicted) if g != label and p == label)
        fn = sum(1 for g, p in zip(gold, predicted) if g == label and p != label)
        precision = tp / (tp + fp) if tp + fp else 0.0
        recall = tp / (tp + fn) if tp + fn else 0.0
        f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
        out[str(label)] = {"precision": precision, "recall": recall, "f1": f1, "tp": tp, "fp": fp, "fn": fn}
    return out


def macro_f1(gold: Sequence[Hashable], predicted: Sequence[Hashable]) -> float | None:
    """The unweighted mean of the per-label F1 scores. None when there are no items."""
    if not gold:
        return None
    scores = per_class_f1(gold, predicted)
    return sum(s["f1"] for s in scores.values()) / len(scores)


def consistency(runs: Sequence[Sequence[Hashable]]) -> dict:
    """How often the same answer comes back on every repeat.

    runs[r][i] is the answer to item i on repeat r. Returns the share of items with one answer on all
    repeats, and the indexes of the items that flip.
    """
    if not runs:
        return {"share": None, "items": 0, "flips": []}
    items = len(runs[0])
    if any(len(run) != items for run in runs):
        raise ValueError("every repeat must answer the same items")
    if items == 0:
        return {"share": None, "items": 0, "flips": []}
    flips = [i for i in range(items) if len({run[i] for run in runs}) > 1]
    return {"share": (items - len(flips)) / items, "items": items, "flips": flips}


def mean_over_repeats(values: Sequence[float | None]) -> float | None:
    """The mean of a metric over the repeats, ignoring repeats where it could not be computed."""
    present = [v for v in values if v is not None]
    if not present:
        return None
    return sum(present) / len(present)
