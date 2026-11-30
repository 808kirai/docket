# Statement generators

Synthetic statements for testing the parsers: 40 M-Pesa-style and 10 bank-style PDFs, each with
a JSON ground-truth file. This is the statements slice of issue #20. Document images and PII
texts are not here yet.

**Synthetic data only.** Every page says `SYNTHETIC - NOT A REAL STATEMENT`. No Safaricom,
M-Pesa or bank name, logo or stamp appears. Names are invented, phone numbers are masked,
receipt numbers start with `ZZ`, references with `SY`, account numbers with `SYN`, and passwords
look like `SYN-AB12CD`. Nothing here is real, so nothing here is a secret.

## Make the files

From the repo root, with the docsvc virtual env (it has reportlab):

```
docsvc/.venv/Scripts/python eval/generators/generate.py --out eval/data/statements
```

(On Linux or macOS use `docsvc/.venv/bin/python`.) The same `--seed` always gives the same bytes,
for the PDFs and the JSON. The default seed is `20261201`. The output folder gets a `.gitignore`
of `*`, so generated PDFs are never committed. Tests build their own copy in a temp folder:

```python
from generators import generate_all  # docsvc's pytest config puts eval/ on the path

generate_all(tmp_path)  # writes mpesa-001..040, bank-001..010, manifest.json
```

Only dev-split data is made here. Nothing touches `eval/data/*_test*`.

## What is in each statement

Everything awkward is chosen from the statement number, so each case is always present.

**M-Pesa style** (`mpesa-001` to `mpesa-040`), all password-protected (128-bit RC4):

| Varies | Values |
| --- | --- |
| Print order | oldest first (odd ids) or newest first (even ids) |
| Withdrawn style | `1,500.00` (app style) or `-1,500.00` (emailed style) |
| Empty Paid In / Withdrawn cell | blank or `0.00` |
| Length | 14 to 110 rows; up to 4 pages; header row repeated on each page |
| Page 1 | customer details and a SUMMARY table (Paid In and Paid Out by type) |
| Details | wrapped over several lines |
| Charge rows | a separate row that shares its transaction's receipt number |
| Failed row | `Transaction Status` is `Failed`; the amount is listed, the balance does not move |
| Tampered balance | `mpesa-006` (middle row) and `mpesa-023` (last row) print a wrong balance |

Columns: `Receipt No. | Completion Time | Details | Transaction Status | Paid In | Withdrawn | Balance`.
Times are Nairobi wall-clock time, `2025-03-14 09:12:05`.

**Bank style** (`bank-001` to `bank-010`), one generic layout:
`Date | Value date | Description | Reference | Debit | Credit | Balance`.
Dates print as `03-Jun-2025`. Debit and Credit are both positive. There is an opening row
(`Balance brought forward`) and a closing row (`Balance carried forward`). The Balance suffix is
plain (`12,345.67`), `Cr` (`12,345.67 Cr`), or Cr/Dr, where `1,200.00 Dr` means -1,200.00 (an
overdrawn balance). `bank-003` and `bank-006` go overdrawn. `bank-001`, `004`, `007` and `010`
are password-protected; the rest are not. `bank-010` has a tampered balance.

## Ground-truth file

`<id>.json` sits next to `<id>.pdf`. Money is always integer cents (`*_cents`). Rows are listed in
**printed order**.

Top level (both kinds): `id`, `kind` (`mpesa` or `bank`), `seed`, `synthetic`, `currency`,
`encrypted`, `password` and `wrong_password` (`null` when not encrypted), `columns`, `page_count`,
`period_start`, `period_end`, `opening_balance_cents`, `closing_balance_cents`, `reconciles`,
`balance_break_row_nos`, `cases`, `rows`.

- `opening_balance_cents` and `closing_balance_cents` are the **true** balances. A tampered
  statement prints a different balance on one row; its rows carry both `printed_balance_cents`
  and `true_balance_cents`.
- `reconciles` is `false` when a printed balance does not equal the previous printed balance plus
  Paid In minus Withdrawn. `balance_break_row_nos` lists the rows where it breaks: the tampered
  row and the one after it.

M-Pesa extras: `print_order`, `withdrawn_style`, `empty_cell_style`, `summary` (by type, over
Completed rows only), `summary_total_paid_in_cents`, `summary_total_withdrawn_cents`. Each row
has `row_no` (printed position), `seq` (true order of posting, 1 = oldest; use it to order rows
that share a timestamp), `receipt_no`, `completed_at_local` and `completed_at_utc`, `details` and
`details_lines` (the printed lines), `status`, `kind`, `paid_in_cents`, `withdrawn_cents`,
`counts_toward_balance` (false for a Failed row), `flags` (`charge_row`, `not_completed`,
`tampered_balance`), and `charge_for_row_no`.

Bank extras: `balance_style`, `opening_balance_text`, `closing_balance_text`,
`total_debits_cents`, `total_credits_cents`. Each row has `row_no`, `date` (the transaction date),
`value_date`, `description` and `description_lines`, `reference`, `debit_cents`, `credit_cents`,
`printed_balance_cents` (negative when overdrawn), `printed_balance_text`, and `flags`. The bank
prints no time of day, so there is no time field.

`manifest.json` lists every statement with its cases.
