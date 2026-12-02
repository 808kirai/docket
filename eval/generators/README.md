# Statement generators

Synthetic statements for testing the parsers: 40 M-Pesa-style and 10 bank-style PDFs, each with
a JSON ground-truth file. This is the statements slice of issue #20. The PII texts for the
redactor are at the end of this file. Document images are not here yet.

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

## Second M-Pesa layout: ruled grid (`--ruled`)

12 more M-Pesa statements, `mpesa-ruled-001` to `mpesa-ruled-012`, in a layout that follows what
was measured on one real statement (about 2019 style, within +/-0.3%). Nothing else about that
statement is copied: every name, number and amount is invented, every page says it is synthetic,
and there is no logo, QR code, stamp or brand colour. They are off by default, because the
default set is pinned to exactly the 50 statements above:

```
docsvc/.venv/Scripts/python eval/generators/generate.py --out eval/data/statements --ruled
```

```python
generate_all(folder, ruled=True)  # the 50, then mpesa-ruled-001..012, all in one manifest
```

The first 50 statements are byte-for-byte what they were before this layout was added, with or
without `--ruled`.

What the layout has:

- Portrait A4. Column left edges as a share of the page width: Receipt No. 6.0, Completion Time
  14.9, Details 32.4, Transaction Status 58.8, Paid In 67.6, Withdrawn 76.3, Balance 85.1, and the
  right edge 94.0. A test reads the lines back from the PDF and checks each one.
- A full grid: a line under every row and between every column.
- A header band: filled, white bold text, centred over its column, about 1.6 row heights tall.
  Only "Transaction / Status" wraps.
- Receipt, time, Details and status left-aligned. Paid In, Withdrawn and Balance right-aligned.
  Details wraps over two lines or more. Time is `2025-03-14 09:12:05` on one line. Amounts have
  commas and two decimals, no currency. Withdrawn has a minus, an unused cell is blank, and a
  balance can be negative (`-384.00`).
- Above the table: the page number (top right), the title, the customer block, SUMMARY
  (`TRANSACTION TYPE`, `PAID IN`, `PAID OUT`, and a bold `TOTAL` line with no colon) and
  DETAILED STATEMENT. Below it: a disclaimer, and a footer band on every page.
- **Overdraft-style groups.** Rows that share one receipt number and one time, printed in an order
  that is not the order the balances follow. Two kinds: a payment (an `Overdraft Advance` coming
  in, the payment it covers, and an `Overdraft Charge`) and a repayment (money received, then part
  of it taken as `Overdraft Repayment`). Each row's printed balance is the true running balance at
  its own place in the posting order (`seq`), so the statement is honest, but a check that
  compares each row only with the row printed above it sees a break. The amounts are invented.

What the real statement did not show is varied on purpose, not guessed: print order (oldest or
newest first), the header on later pages (repeated or not), a Failed row, a tampered balance
(`mpesa-ruled-005` in the middle and `mpesa-ruled-012` on the last row), 0 to 3 groups, and
16 to 90 rows over 1 to 3 pages. Each statement's `cases` list says what it has.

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

Ruled-layout extras (`mpesa-ruled-*` only): `layout` (`"ruled"`; the first 50 have no `layout`
key and are the plain layout), `geometry` (the measured column edges, alignment and header),
`header_repeated_on_later_pages`, `groups` and, on each row, `group_id`. Each group lists its
`receipt_no`, `completed_at_local`, `row_nos_in_print_order`, `seqs_in_print_order` and
`seqs_in_posting_order`. `reconciles` and `balance_break_row_nos` are worked out in posting order
(`seq`), so a group printed out of balance order is not a break. `strict_break_row_nos` is what a
check that compares only neighbours in print order would report: it is not empty for an honest
statement that has a group.

`manifest.json` lists every statement with its cases.

## PII texts for the redactor (`redaction.jsonl`)

100 short texts with planted PII, in English, Kiswahili and Sheng, typed the way people type on a
phone. Each planted item has its character span and its kind. The file is committed at
`eval/data/redaction.jsonl` and is made by `eval/generators/redaction.py`, which needs only Python:

```
python eval/generators/redaction.py --out eval/data/redaction.jsonl
```

The same seed (default `20261201`) always gives the same bytes, and a test checks that the
committed file is exactly what the generator writes. There is no test file and no held-out split:
every item says `"split": "dev"`. The held-out set is for people to write and freeze.

**These texts and their labels were drafted by a model and have not been checked by a person.**
`drafted_by` is `"model"` and `reviewed_by` is `null` on every item. Someone should read every
text and check every span, and the Kiswahili and Sheng wording in particular, before a recall
figure from this file is quoted.

One item per line:

```json
{"id": "r-000", "split": "dev", "lang": "sw", "source": "generator", "drafted_by": "model",
 "reviewed_by": null, "tags": ["lowercase", "no_punct", "phone_spaced"],
 "text": "wakili peter ochieng aliuza shamba langu kitengela simu yangu ni 0722 000 481",
 "spans": [{"start": 7, "end": 20, "kind": "person", "text": "peter ochieng"},
           {"start": 65, "end": 77, "kind": "phone", "text": "0722 000 481"}]}
```

(An illustration of the format, not one of the 100 items.)

- `lang` is `en`, `sw` or `sheng` (the main language; a code-switched text also has the tag
  `code_switch`).
- `source` is `hand-written` (46 texts, in `HAND_WRITTEN`, with the planted items marked up so the
  spans are computed, never counted by eye) or `generator` (54, from templates and the seed).
- `spans` give `start` (included) and `end` (not included) in Python string indices. Every text is
  plain ASCII, so these are also the UTF-16 offsets a JavaScript program sees. `text` repeats the
  planted text, for readers and for the tests.
- `tags` describe how it is typed: `lowercase`, `caps`, `no_punct`, `initials`, `name_at_start`,
  `nickname`, `code_switch`, `phone_spaced`, `phone_bracketed`, `phone_intl`, `phone_no_zero`,
  `id_spaced`, `id_7_digits`, `id_8_digits`, `clean`, and the two kinds of trap, `hard_negative`
  and `decoy_number`. The tags that can be read off the text are added by code, so they cannot
  disagree with it. Use them to report by slice.

### Kinds, and how each is counted

| Kind | Planted | What the span covers | Counted in |
| --- | ---: | --- | --- |
| `person` | 79 | The name tokens: given names, surnames, initials, a nickname used as a name. A title or kinship word (`mr`, `mama`, `wakili`, `baba`, `dem`) stays outside. | The pass bar |
| `phone` | 45 | From the first digit, a `+`, or an opening bracket that closes inside the number, to the last digit. Brackets around the whole number stay outside. | The pass bar |
| `id_number` | 21 | The digits, spaces included. A label such as `id` stays outside. | The pass bar |
| `kra_pin` | 6 | The whole PIN. | Report by kind |
| `account` | 6 | The digits, spaces included. | Report by kind |
| `email` | 8 | The whole address. | Report by kind |

PII recall for the 0.99 bar is counted over `person`, `phone` and `id_number` together (145
planted items). The other three kinds are reported on their own, each with its count, and are
not part of the bar. Spans never overlap: a name inside an email address belongs to the email, not
to a person span. Places, firms, amounts, dates, case numbers and plot numbers are never labelled.

Precision comes from the 20 clean texts (no planted item) and from everything the redactor
changes outside a span. Two kinds of trap are tagged: `hard_negative` (places named after
people, like `kenyatta avenue`) and `decoy_number` (an amount of `ksh 12500000` or a date written
`20250312`, which look like an ID number but are not).

### How the numbers are kept invented

No real person, number or address is used. Names come from the tables in `redaction.py`, which
hold no famous person. Every number has a fake-looking shape, and a test checks it:

- ID number: 8 digits starting 5 to 9 (above the numbers issued so far, as far as is known), or
  7 digits starting with 0 (no Kenyan ID does). Plain or grouped (`93 482 015`, `048 2913`).
- phone: `07NN` or `01NN`, then `000`, then three digits. Written plain, grouped, with `+254` or
  `254`, without the leading 0 (9 digits), or in brackets.
- KRA PIN: a letter, 9 digits starting with 9, and a letter, like `A912345678K`.
- account number: 10 to 13 digits starting with 9.
- email: the reserved `example.com`, `example.org` and `example.net` domains.

The shapes vary (7 and 8 digit IDs, 9, 10 and 12 digit phones, different first digits) so the
redactor is not measured on one shape. It cannot be proved that no real subscriber, taxpayer or
account holder has a matching number, but none is linked to a real name. Some Kiswahili and Sheng
wording may read oddly to a native speaker; that is one reason a person has to check every text.

Not covered: other kinds of PII (passport numbers, plot or title owners, addresses), emojis, texts
that mix scripts, and long documents. All texts are short.
