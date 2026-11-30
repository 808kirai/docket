"""Seeded random numbers for the generators."""

import random
from collections.abc import Sequence
from typing import TypeVar

T = TypeVar("T")


class Rng:
    """Same key, same numbers, on every machine and Python version.

    Python only promises that `random()` stays the same between versions, so every helper here is
    built on `random()` alone. Never use `random.choice` or `randint` directly in the generators.
    """

    def __init__(self, *key: object) -> None:
        # A str seed is hashed with SHA-512, which Python documents as stable.
        self._random = random.Random(":".join(str(part) for part in key))

    def below(self, n: int) -> int:
        """A whole number from 0 up to n - 1."""
        return int(self._random.random() * n)

    def between(self, low: int, high: int) -> int:
        """A whole number from low to high, both included."""
        return low + self.below(high - low + 1)

    def chance(self, probability: float) -> bool:
        return self._random.random() < probability

    def choice(self, items: Sequence[T]) -> T:
        return items[self.below(len(items))]

    def weighted(self, pairs: Sequence[tuple[T, int]]) -> T:
        """Pick an item, where each pair is (item, weight)."""
        total = sum(weight for _, weight in pairs)
        point = self.below(total)
        for item, weight in pairs:
            if point < weight:
                return item
            point -= weight
        raise AssertionError("unreachable")

    def text(self, alphabet: str, length: int) -> str:
        return "".join(alphabet[self.below(len(alphabet))] for _ in range(length))
