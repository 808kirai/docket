"""Synthetic statement generators for the eval sets (a slice of issue #20).

Writes fake M-Pesa-style and bank-style statement PDFs, each with a JSON ground-truth file that
holds the exact truth (every row, balance and password). SYNTHETIC DATA ONLY: every page says so,
and nothing carries a real bank or mobile-money brand.

    from generators import generate_all
    generate_all(Path("some/folder"), seed=20261201)
"""

from generators.generate import DEFAULT_SEED, generate_all

__all__ = ["DEFAULT_SEED", "generate_all"]
