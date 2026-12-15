"""Holdout set for the redactor: 100 synthetic texts with planted PII, written from fresh templates and names.

Run it from the repo root (Python only, no extra packages):
    python eval/generators/redaction_holdout.py          writes eval/data/redaction-holdout.jsonl
    python eval/generators/redaction_holdout.py --check  checks that every span matches its text
    python eval/generators/redaction_holdout.py --seed N --out PATH
        same templates, another seed and file; the .meta.json goes next to PATH (the blind final set)
The same seed always gives the same file.

The file is one JSON object per line: {"text": ..., "spans": [{"start", "end", "kind"}]}, where kind is one of
person, phone, id_number, kra_pin, email, account. start and end are character offsets (end is exclusive).

Labels are model-drafted: the texts and the spans were written by the model from these templates, and no
person has checked them. eval/data/redaction-holdout.meta.json says so too. Every name and value is invented.
Twenty texts have no PII (amounts, dates and references, which must stay). The rest have one to three planted items,
in English, Kiswahili and Sheng, with names in lowercase, in capitals, as initials, and as a first name alone;
phones, IDs and PINs in several spellings; some items with no label word in front of them.

The spans are the exact places the script wrote each item (see Doc below), and --check re-reads them.
"""

import json
import random
import re
import sys
from pathlib import Path

SEED = 20261204
ROOT = Path(__file__).resolve().parents[1] / "data"
OUT = ROOT / "redaction-holdout.jsonl"
META = ROOT / "redaction-holdout.meta.json"
KINDS = {"person", "phone", "id_number", "kra_pin", "email", "account"}

FIRST = [
    "Wambui", "Kiplagat", "Nafula", "Otieno", "Mwikali", "Chepkoech", "Barasa", "Njeri", "Mutua", "Adhiambo",
    "Kiptoo", "Wanjiru", "Shikuku", "Tumaini", "Imani", "Baraka", "Zuhura", "Gathoni", "Lemaiyan", "Muthoni",
    "Cheruiyot", "Akinyi", "Marembo", "Ochieng", "Kariuki", "Sudi", "Jelagat", "Ngugi", "Hadija", "Rono",
]
LAST = [
    "Mbugua", "Chelimo", "Odhiambo", "Nyaga", "Kerubo", "Lukoye", "Achieng", "Makau", "Simiyu", "Kangethe",
    "Ruoro", "Mwende", "Sitati", "Kibet", "Wafula", "Nderitu", "Ogola", "Kimani", "Tanui", "Mugo",
]
NICK = ["Mzee Juma", "Mama Pili", "Baba Dogo", "Kijana Bwana", "Dada Ruth", "Sista Neema"]
DOMAINS = ["mail-demo.test", "invented-post.test", "kenya-sample.test", "example-mail.co.ke", "demo-inbox.test"]


class Doc:
    """Builds a text and records where each planted item sits in it."""

    def __init__(self) -> None:
        self.text = ""
        self.spans: list[dict] = []

    def plain(self, piece: str) -> None:
        self.text += piece

    def pii(self, piece: str, kind: str) -> None:
        start = len(self.text)
        self.text += piece
        self.spans.append({"start": start, "end": len(self.text), "kind": kind})


def fill(frame: str, values: dict[str, tuple[str, str | None]]) -> Doc:
    """A frame with {slots}: a slot is either PII (kind given) or plain text (kind None)."""
    doc = Doc()
    for part in re.split(r"(\{\w+\})", frame):
        match = re.fullmatch(r"\{(\w+)\}", part)
        if not match:
            doc.plain(part)
            continue
        piece, kind = values[match.group(1)]
        if kind is None:
            doc.plain(piece)
        else:
            doc.pii(piece, kind)
    return doc


def person(rng: random.Random) -> str:
    roll = rng.random()
    first, last = rng.choice(FIRST), rng.choice(LAST)
    if roll < 0.12:
        return rng.choice(NICK)
    if roll < 0.24:
        return f"{first[0]}. {last}"
    if roll < 0.34:
        return first
    if roll < 0.46:
        return f"{first} {last}".lower()
    if roll < 0.52:
        return f"{first} {last}".upper()
    return f"{first} {last}"


def phone(rng: random.Random) -> str:
    core = "7" + "".join(str(rng.randrange(10)) for _ in range(8))
    style = rng.randrange(8)
    if style == 0:
        return "0" + core
    if style == 1:
        return f"0{core[:3]} {core[3:6]} {core[6:]}"
    if style == 2:
        return f"0{core[:3]}-{core[3:6]}-{core[6:]}"
    if style == 3:
        return "+254" + core
    if style == 4:
        return f"+254 {core[:3]} {core[3:]}"
    if style == 5:
        return "254" + core
    if style == 6:
        return f"(0{core[:3]}) {core[3:]}"
    return core  # no leading zero: nine digits


def id_number(rng: random.Random) -> str:
    digits = "".join(str(rng.randrange(10)) for _ in range(rng.choice([7, 8])))
    style = rng.randrange(4)
    if style == 0 or len(digits) == 7 and style == 1:
        return digits
    if len(digits) == 8:
        return f"{digits[:4]} {digits[4:]}" if style == 1 else f"{digits[:2]} {digits[2:5]} {digits[5:]}"
    return f"{digits[:3]} {digits[3:]}"


def kra_pin(rng: random.Random) -> str:
    digits = "".join(str(rng.randrange(10)) for _ in range(9))
    letter = rng.choice("AB")
    end = rng.choice("ZY")
    style = rng.randrange(3)
    if style == 0:
        return f"{letter}{digits}{end}"
    if style == 1:
        return f"{letter.lower()}{digits}{end.lower()}"
    return f"{letter} {digits[:3]} {digits[3:6]} {digits[6:]} {end}"


def email(rng: random.Random, name: str) -> str:
    local = re.sub(r"[^a-z]", "", name.lower().replace(" ", "."))[:14] or "mteja"
    local = f"{local}{rng.randrange(2, 99)}" if rng.random() < 0.5 else local
    return f"{local}@{rng.choice(DOMAINS)}"


def account(rng: random.Random) -> str:
    digits = "".join(str(rng.randrange(10)) for _ in range(rng.choice([10, 11, 13])))
    style = rng.randrange(3)
    if style == 0:
        return digits
    if style == 1:
        return f"{digits[:4]} {digits[4:8]} {digits[8:]}"
    return f"0{digits}"


# Frames with slots. Slots named after the kind are PII; "amt", "date" and "ref" are plain text.
EN = [
    "Hi, please call {p} about the fee note, the amount is {amt}.",
    "Send the receipt to {e} by {date}.",
    "The complainant is {n}, ID {i}, and the advocate's KRA PIN is {k}.",
    "Pay {amt} to account {a} and confirm on {p}.",
    "Mr {n} came in on {date} with his ID {i}.",
    "Email me at {e} once the deposit is in.",
    "Reference {ref}. {n} phoned to say the money went to {a}.",
    "We have {n}'s file. Her PIN is {k}, phone {p}.",
    "The advocate {n} says the matter was settled on {date}.",
    "Contact {n} on {p} or {e}, not the office line.",
    "Fee of {amt} paid; the statement shows {a} as the account.",
    "{n} (PIN {k}) is the one who paid the deposit.",
]
SW = [
    "Tafadhali mpigie {n} kwa namba {p} kuhusu ada.",
    "Nakutumia risiti kwa barua pepe {e} kabla ya {date}.",
    "Mteja ni {n}, kitambulisho namba {i}, na PIN ya KRA ni {k}.",
    "Lipa {amt} kwa akaunti {a} kisha uthibitishe kwa {p}.",
    "Bwana {n} alikuja tarehe {date} na kitambulisho chake {i}.",
    "Niandikie {e} mara pesa itakapoingia.",
    "Kumbukumbu {ref}. {n} alipiga simu kusema pesa zimeingia {a}.",
    "Tuna faili ya {n}. PIN yake ni {k}, simu {p}.",
    "Wakili {n} anasema shauri lilimalizika tarehe {date}.",
    "Wasiliana na {n} kwa {p} au {e}, si kwa simu ya ofisi.",
    "Ada ya {amt} imelipwa; taarifa inaonyesha {a} kama akaunti.",
    "{n} (PIN {k}) ndiye aliyelipa dhamana.",
]
SHENG = [
    "Niko na {n}, nipigie kwa {p} sasa hivi.",
    "Tuma risiti kwa {e} maanze, ni {amt}.",
    "{n} ni mteja, ID yake {i} na KRA yake ni {k}.",
    "Dem, pesa ya {amt} imeingia kwa {a}, hakuna shida.",
    "Ile kesi ya {n} iko na {i}, ni sawa?",
    "Mimi ni {n}, email yangu ni {e}, usiniambie mtu.",
    "Ref {ref}. {n} alicall, KRA {k}, phone {p}.",
    "Wakili {n} amesema hiyo kesi ilimaliza {date}.",
    "Bro {n} ako na {p}, text tu.",
    "{n} alideposit {amt} kwa account {a}, check.",
    "Form ya {n} imekam na ID {i} na PIN {k}.",
    "Kuna {amt} kwa {a}, {n} atakuambia.",
]
CLEAN = [
    "The hearing is on {date} at {time}, room {amt}.",
    "Ada ya KSh {amt} inalipwa kabla ya {date}.",
    "File reference {ref} is open; no action is due today.",
    "Send 3 copies of the form to the front desk by {date}.",
    "Mkutano utakuwa saa {time} tarehe {date}.",
    "Pesa zimefika, {amt} tu, sawa.",
    "Form imekam, {ref} ndio reference.",
    "The deposit of KSh {amt} is due on {date}.",
    "Kesi itasikilizwa {date}, saa {time}.",
    "Bro hiyo ni {amt}, si mingi sana.",
    "Reference {ref} was closed on {date} at {time}.",
    "The statement covers {amt} transactions in the last month.",
    "Malipo yako ya {amt} yamepokelewa kwa {ref}.",
    "Afisa atakuona kwa {time}, usichelewe.",
    "Mambo mengi yako sawa, {amt} tu imebaki.",
    "Meeting moved to {date}; agenda item {ref}.",
    "Lipa {amt} ukifika, ref {ref}.",
    "The advocate will reply within {amt} working days.",
    "Ile form ya {ref} ni ya zamani, usiitumie.",
    "Nitakuja {date} saa {time}, nimeshaongea na boss.",
]


def plain_values(rng: random.Random) -> dict[str, tuple[str, str | None]]:
    return {
        "amt": (f"{rng.choice([1500, 4500, 12000, 45000, 250])}", None),
        "date": (f"{rng.randrange(1, 29):02d}/{rng.randrange(1, 13):02d}/2026", None),
        "time": (f"{rng.randrange(8, 17):02d}:{rng.choice(['00', '30', '15'])}", None),
        "ref": (f"CASE-2026-{rng.randrange(100, 999)}", None),
    }


def pii_values(rng: random.Random, name: str) -> dict[str, tuple[str, str | None]]:
    values: dict[str, tuple[str, str | None]] = {}
    values["n"] = (name, "person")
    values["p"] = (phone(rng), "phone")
    values["i"] = (id_number(rng), "id_number")
    values["k"] = (kra_pin(rng), "kra_pin")
    values["e"] = (email(rng, name), "email")
    values["a"] = (account(rng), "account")
    return values


def build_rows(seed: int = SEED) -> list[dict]:
    rng = random.Random(seed)
    rows: list[dict] = []
    # 20 clean texts, then 27 English, 27 Kiswahili and 26 Sheng texts with planted PII: 100 in all
    plan = [(CLEAN, 20, False)] + [(EN, 27, True), (SW, 27, True), (SHENG, 26, True)]
    for frames, count, with_pii in plan:
        for _ in range(count):
            frame = rng.choice(frames)
            values = plain_values(rng)
            name = person(rng)
            if with_pii:
                values.update(pii_values(rng, name))
            doc = fill(frame, values)
            rows.append({"text": doc.text, "spans": doc.spans})
    return rows


def check(rows: list[dict]) -> list[str]:
    """Every span lies inside its text, has a known kind, and does not overlap another span."""
    problems = []
    seen = set()
    for number, row in enumerate(rows, 1):
        text = row["text"]
        if text in seen:
            problems.append(f"row {number}: duplicate text")
        seen.add(text)
        last_end = -1
        for span in row["spans"]:
            start, end, kind = span["start"], span["end"], span["kind"]
            if kind not in KINDS:
                problems.append(f"row {number}: unknown kind {kind}")
            if not (0 <= start < end <= len(text)):
                problems.append(f"row {number}: span out of range")
                continue
            if start < last_end:
                problems.append(f"row {number}: spans overlap")
            last_end = end
            if not text[start:end].strip():
                problems.append(f"row {number}: span is blank")
    return problems


def option(argv: list[str], name: str) -> str | None:
    """The value after --name, or None when the option is not given."""
    if name not in argv:
        return None
    index = argv.index(name)
    if index + 1 >= len(argv):
        raise SystemExit(f"{name} needs a value")
    return argv[index + 1]


def main(argv: list[str]) -> int:
    seed_text = option(argv, "--seed")
    out_text = option(argv, "--out")
    out = Path(out_text).resolve() if out_text else OUT
    meta = out.with_name(out.name.removesuffix(".jsonl") + ".meta.json") if out_text else META
    rows = build_rows(int(seed_text) if seed_text else SEED)
    problems = check(rows)
    if problems:
        print("\n".join(problems), file=sys.stderr)
        return 1
    if "--check" in argv:
        print(f"ok: {len(rows)} texts, {sum(len(r['spans']) for r in rows)} spans")
        return 0
    out.write_text("".join(json.dumps(row, ensure_ascii=False) + "\n" for row in rows), encoding="utf-8", newline="\n")
    meta.write_text(json.dumps({
        "file": out.name,
        "texts": len(rows),
        "labels": "model-drafted",
        "reviewed_by": None,
        "note": "Synthetic. Written from templates by the model; no person has checked the texts or the labels. "
                "Names and values are invented. Holdout. On 7 Dec 2026 its findings were shared, with the user's OK, with the person tuning the redactor, so results on it are not blind.",
    }, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    print(f"wrote {out} ({len(rows)} texts)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
