# ruff: noqa: E501  (template sentences read better on one line)
"""An independent test set for the personal-details remover.

    python eval/generators/redaction_independent.py --seed 20261215 --out eval/data/redaction-independent.jsonl

Written from scratch, without looking at the remover's code, the dev and holdout generators, their name lists
or their data. Its own templates and its own invented name pools. Every name is a random combination of
common given names and surnames; no text is about a real person. Numbers are random digits.

Each row is one message a complainant might send the Advocates Complaints Commission (English, Kiswahili,
Sheng; SMS, letter or chat), with its personal details labelled by construction:

    {"id", "text", "spans": [{"start", "end", "kind", "text"}], "tags", "reviewed_by": null}

Kinds are only those the redaction suite scores: person, phone, id_number, kra_pin, account, email.
Span boundaries: a title (Mr, Mama, Advocate...) is outside the person span; a phone span starts at its
first digit or "+"; words such as "ID No." or "A/C" are outside. About 20% of texts have no personal data,
only distractors (amounts, dates, case references, sections, receipt and plot numbers, years).
"""

from __future__ import annotations

import argparse
import json
import random
from pathlib import Path

N_TEXTS = 120
CLEAN_SHARE = 0.20

# ---- Name pools (invented combinations; given names and surnames are common ones) -------------------------

GIVEN = {
    "kikuyu": [
        "Wanjiru",
        "Njeri",
        "Wambui",
        "Nyokabi",
        "Waithera",
        "Kariuki",
        "Mwangi",
        "Githinji",
        "Waweru",
        "Kinyua",
    ],
    "luo": [
        "Akinyi",
        "Atieno",
        "Apiyo",
        "Anyango",
        "Omondi",
        "Ochieng",
        "Owino",
        "Odera",
        "Awino",
        "Okumu",
    ],
    "luhya": ["Nanjala", "Khisa", "Wafula", "Makokha", "Nasimiyu", "Wanjala", "Nekesa", "Wangila"],
    "kalenjin": [
        "Jeptoo",
        "Chepkoech",
        "Kipchumba",
        "Kiprono",
        "Jerotich",
        "Kibet",
        "Chelagat",
        "Kipngeno",
    ],
    "kamba": ["Mumbua", "Kavata", "Musau", "Kyalo", "Mwikali", "Nzioka", "Ndanu", "Kasyoka"],
    "kisii": ["Kwamboka", "Nyanchama", "Ombati", "Nyakundi", "Mogaka", "Bochaberi"],
    "meru": ["Kawira", "Makena", "Mutuma", "Murithi", "Nkatha", "Gacheri"],
    "mijikenda": ["Kadzo", "Kahindi", "Kazungu", "Sidi", "Changawa", "Mbeyu"],
    "somali": ["Ayan", "Halima", "Abdullahi", "Ibrahim", "Sahra", "Yusuf", "Deqa"],
    "maasai": ["Naisula", "Saitoti", "Nkoitiko", "Tipape", "Seleina", "Lemayian"],
    "turkana": ["Ekai", "Lokol", "Nakuwa", "Ebei", "Aule", "Akiru"],
    "coast": ["Mwanaisha", "Zuhura", "Athman", "Hamisi", "Rukia", "Shee", "Mwanajuma"],
    "taita": ["Wakio", "Mghanga", "Wughanga", "Mkamburi"],
    "christian": [
        "Grace",
        "Peter",
        "Mercy",
        "Dennis",
        "Faith",
        "Collins",
        "Brian",
        "Esther",
        "Josephine",
        "Kevin",
        "Lilian",
        "Geoffrey",
        "Purity",
        "Emmanuel",
        "Caroline",
        "Wycliffe",
        "Beatrice",
        "Evans",
        "Sharon",
        "Felix",
        "Millicent",
        "Duncan",
        "Eunice",
        "Hesbon",
    ],
}
SURNAMES = {
    "kikuyu": [
        "Kamau",
        "Gichuru",
        "Ndirangu",
        "Macharia",
        "Muriuki",
        "Kimani",
        "Gathoni",
        "Mbugua",
        "Karanja",
    ],
    "luo": ["Odhiambo", "Ouma", "Onyango", "Okello", "Ogola", "Owuor", "Achola", "Oduor", "Opiyo"],
    "luhya": [
        "Wekesa",
        "Barasa",
        "Simiyu",
        "Shikuku",
        "Masinde",
        "Wanyonyi",
        "Namachanja",
        "Khaemba",
    ],
    "kalenjin": [
        "Koech",
        "Kirui",
        "Langat",
        "Cheruiyot",
        "Kiplagat",
        "Rono",
        "Sang",
        "Bett",
        "Kosgei",
    ],
    "kamba": ["Mutiso", "Muema", "Kilonzo", "Mbithi", "Ndambuki", "Wambua", "Kituku"],
    "kisii": ["Nyamweya", "Onchiri", "Momanyi", "Ondieki", "Nyabuto", "Omwenga"],
    "meru": ["Mwiti", "Kinoti", "Kaburu", "Gitonga", "Mbaabu", "Kirimi"],
    "mijikenda": ["Charo", "Katana", "Baya", "Mwamuye", "Kenga", "Ngala"],
    "somali": ["Mohamed", "Hussein", "Aden", "Warsame", "Farah", "Gedi", "Abdi"],
    "maasai": ["ole Tumpes", "ole Nkurrunah", "Parsaoti", "Kasaine", "Lekuton"],
    "turkana": ["Lokorio", "Ekiru", "Nakadio", "Ewoton", "Lomuria"],
    "coast": ["Bakari", "Said", "Abdalla", "Fumo", "Swaleh"],
    "taita": ["Mwakio", "Mghendi", "Mwambingu", "Kishombe"],
}
FOREIGN_GIVEN = [
    "Priya",
    "Rajesh",
    "Ingrid",
    "Tomasz",
    "Chiamaka",
    "Jean-Baptiste",
    "Liam",
    "Mei",
    "Ahmed",
    "Sofia",
    "Aarav",
    "Hamid",
]
FOREIGN_SURNAMES = [
    "Halvorsen",
    "Kowalczyk",
    "Eze",
    "Habimana",
    "O'Brien",
    "Chen",
    "El-Sayed",
    "Moreau",
    "Okafor",
    "Varghese",
    "Lindqvist",
]

TITLES_EN = ["Mr", "Mr.", "Mrs", "Ms", "Dr", "Dr.", "Advocate", "Adv."]
TITLES_SW = ["Bw.", "Bi.", "Mzee", "Mama", "Wakili", "Daktari"]
DOMAINS = ["gmail.com", "yahoo.com", "outlook.com", "mail.co.ke", "posta.ke", "kenyanet.co.ke"]
TOWNS = [
    "Nakuru",
    "Kisumu",
    "Eldoret",
    "Machakos",
    "Nyeri",
    "Kakamega",
    "Mombasa",
    "Thika",
    "Kitale",
    "Garissa",
    "Embu",
    "Malindi",
    "Lodwar",
    "Voi",
    "Kericho",
    "Narok",
]
BANKS = ["Equity Bank", "KCB", "Co-operative Bank", "NCBA", "Family Bank", "Absa", "Stanbic", "DTB"]


# ---- Building a text with spans -----------------------------------------------------------------------------


class Doc:
    def __init__(self) -> None:
        self.parts: list[str] = []
        self.spans: list[dict] = []
        self.length = 0

    def add(self, text: str) -> Doc:
        self.parts.append(text)
        self.length += len(text)
        return self

    def pii(self, text: str, kind: str) -> Doc:
        self.spans.append(
            {"start": self.length, "end": self.length + len(text), "kind": kind, "text": text}
        )
        return self.add(text)

    def text(self) -> str:
        return "".join(self.parts)


def pick(rng: random.Random, items):
    return items[rng.randrange(len(items))]


def digits(rng: random.Random, n: int) -> str:
    return "".join(str(rng.randrange(10)) for _ in range(n))


def given_name(rng: random.Random) -> str:
    if rng.random() < 0.08:
        return pick(rng, FOREIGN_GIVEN)
    return pick(rng, GIVEN[pick(rng, sorted(GIVEN))])


def surname(rng: random.Random) -> str:
    if rng.random() < 0.08:
        return pick(rng, FOREIGN_SURNAMES)
    return pick(rng, SURNAMES[pick(rng, sorted(SURNAMES))])


def recase(rng: random.Random, name: str) -> str:
    roll = rng.random()
    if roll < 0.15:
        return name.lower()
    if roll < 0.30:
        return name.upper()
    return name


def full_name(rng: random.Random) -> str:
    roll = rng.random()
    if roll < 0.55:
        name = f"{given_name(rng)} {surname(rng)}"
    elif roll < 0.80:
        name = f"{given_name(rng)} {given_name(rng)} {surname(rng)}"
    else:
        name = f"{surname(rng).upper()} {given_name(rng)}"  # surname-first, as on forms
    return recase(rng, name)


def short_name(rng: random.Random) -> str:
    return recase(rng, pick(rng, [given_name(rng), surname(rng)]))


def phone(rng: random.Random) -> str:
    if rng.random() < 0.8:
        p = "7" + digits(rng, 2)
    else:
        p = "1" + pick(rng, ["10", "11", "12", "13", "14", "15"])
    a, b = digits(rng, 3), digits(rng, 3)
    return pick(
        rng,
        [
            f"+254 {p} {a} {b}",
            f"+254{p}{a}{b}",
            f"0{p}{a}{b}",
            f"0{p} {a} {b}",
            f"0{p}-{a}-{b}",
            f"0{p}.{a}.{b}",
            f"254{p}{a}{b}",
            f"+254-{p}-{a}{b}",
            f"0{p} {a}{b}",
            f"254 {p} {a} {b}",
        ],
    )


def id_number(rng: random.Random) -> str:
    if rng.random() < 0.7:
        value = str(rng.randrange(1, 4)) + digits(rng, 7)
    else:
        value = str(rng.randrange(1, 10)) + digits(rng, 6)
    if len(value) == 8 and rng.random() < 0.15:
        value = f"{value[:4]} {value[4:]}"
    return value


def kra_pin(rng: random.Random) -> str:
    value = "A" + digits(rng, 9) + chr(ord("A") + rng.randrange(26))
    return value.lower() if rng.random() < 0.15 else value


def account(rng: random.Random) -> str:
    n = pick(rng, [10, 12, 13, 14, 16])
    value = digits(rng, n)
    roll = rng.random()
    if roll < 0.25:
        return " ".join(value[i : i + 4] for i in range(0, n, 4))
    if roll < 0.40:
        return "-".join(value[i : i + 4] for i in range(0, n, 4))
    return value


def email(rng: random.Random) -> str:
    first, last = given_name(rng).lower(), surname(rng).lower()
    first = first.replace("'", "").replace(" ", "")
    last = last.replace("'", "").replace(" ", "")
    local = pick(
        rng,
        [
            f"{first}.{last}",
            f"{first}{last[:1]}",
            f"{last}{rng.randrange(10, 99)}",
            f"{first}_{last}{rng.randrange(1970, 2005)}",
            f"{first[:1]}{last}",
        ],
    )
    value = f"{local}@{pick(rng, DOMAINS)}"
    return value.capitalize() if rng.random() < 0.1 else value


# ---- Distractors (never labelled) ---------------------------------------------------------------------------


def amount(rng: random.Random) -> str:
    value = rng.randrange(5, 2500) * 1000 + pick(rng, [0, 0, 0, 500, 250])
    text = f"{value:,}"
    return pick(
        rng,
        [
            f"KSh {text}",
            f"Ksh. {text}",
            f"KES {text}",
            f"KES {text}.00",
            f"Sh{text}",
            f"kshs {text}",
        ],
    )


def date(rng: random.Random) -> str:
    day, month, year = rng.randrange(1, 29), rng.randrange(1, 13), rng.randrange(2018, 2027)
    months = [
        "January",
        "February",
        "March",
        "April",
        "May",
        "June",
        "July",
        "August",
        "September",
        "October",
        "November",
        "December",
    ]
    return pick(
        rng,
        [
            f"{day:02d}/{month:02d}/{year}",
            f"{day} {months[month - 1]} {year}",
            f"{year}-{month:02d}-{day:02d}",
            f"{day}.{month}.{year}",
        ],
    )


def date_sw(rng: random.Random) -> str:
    months = [
        "Januari",
        "Februari",
        "Machi",
        "Aprili",
        "Mei",
        "Juni",
        "Julai",
        "Agosti",
        "Septemba",
        "Oktoba",
        "Novemba",
        "Desemba",
    ]
    return f"tarehe {rng.randrange(1, 29)} {pick(rng, months)} {rng.randrange(2018, 2027)}"


def case_ref(rng: random.Random) -> str:
    return pick(
        rng,
        [
            f"ACC/{rng.randrange(2024, 2027)}/{rng.randrange(1, 999999):06d}",
            f"ELC Case No. {rng.randrange(1, 400)} of {rng.randrange(2010, 2025)}",
            f"Succession Cause No. {rng.randrange(1, 900)} of {rng.randrange(2010, 2025)}",
        ],
    )


def receipt(rng: random.Random) -> str:
    return pick(
        rng,
        [
            f"Receipt No. {digits(rng, 6)}",
            f"receipt {rng.randrange(1000, 99999)}",
            f"RCT-{digits(rng, 5)}",
            f"Invoice INV-{rng.randrange(2019, 2026)}-{digits(rng, 4)}",
        ],
    )


def plot(rng: random.Random) -> str:
    return pick(
        rng,
        [
            f"Plot No. {rng.randrange(10, 9999)}",
            f"LR No. {rng.randrange(100, 999)}/{rng.randrange(1000, 29999)}",
            f"{pick(rng, TOWNS)} Block {rng.randrange(1, 120)}/{rng.randrange(100, 4000)}",
            f"Title No. {pick(rng, TOWNS).upper()}/{rng.randrange(1, 99)}/{rng.randrange(100, 9999)}",
        ],
    )


def year(rng: random.Random) -> str:
    return str(rng.randrange(2012, 2027))


# ---- Templates with personal data -------------------------------------------------------------------------


def t_sms_en(d: Doc, rng: random.Random) -> None:
    d.add(pick(rng, ["Hello ACC, ", "Good morning. ", "hi, ", ""]))
    d.add("my advocate ").pii(full_name(rng), "person")
    d.add(f" has kept {amount(rng)} from my land sale since {year(rng)}. ")
    d.add("Call me on ").pii(phone(rng), "phone").add(". Thanks")


def t_sms_caps(d: Doc, rng: random.Random) -> None:
    d.add("PLEASE HELP. LAWYER ").pii(full_name(rng), "person")
    d.add(f" HAS NOT PAID ME {amount(rng)} COMPENSATION FROM {date(rng)}. MY NO IS ").pii(
        phone(rng), "phone"
    )
    d.add(". ID ").pii(id_number(rng), "id_number")


def t_letter_en(d: Doc, rng: random.Random) -> None:
    town = pick(rng, TOWNS)
    d.add(
        f"P.O. Box {rng.randrange(10, 9999)}-{rng.randrange(10100, 90500)},\n{town}.\n{date(rng)}\n\n"
    )
    d.add("The Secretary,\nAdvocates Complaints Commission,\nNairobi.\n\nDear Sir/Madam,\n\n")
    d.add("RE: COMPLAINT AGAINST ")
    d.add(pick(rng, ["ADVOCATE ", "MR ", "MRS ", ""])).pii(full_name(rng).upper(), "person").add(
        "\n\n"
    )
    d.add("I, ").pii(full_name(rng), "person").add(", holder of National ID No. ").pii(
        id_number(rng), "id_number"
    )
    d.add(
        f", instructed the above advocate in {year(rng)} to act for me in the sale of {plot(rng)}. "
    )
    d.add(f"The purchaser paid {amount(rng)} into the advocate's client account on {date(rng)}, ")
    d.add("but the money has not been released to me.\n\n")
    d.add("Kindly assist. I can be reached on ").pii(phone(rng), "phone").add(" or ").pii(
        email(rng), "email"
    )
    d.add(".\n\nYours faithfully,\n\n").pii(full_name(rng), "person")


def t_letter_sw(d: Doc, rng: random.Random) -> None:
    d.add("Kwa Tume ya Malalamiko dhidi ya Mawakili,\n\n")
    d.add("Mimi ").pii(full_name(rng), "person").add(", mwenye kitambulisho nambari ").pii(
        id_number(rng), "id_number"
    )
    d.add(", ninalalamika kwamba wakili ").pii(full_name(rng), "person")
    d.add(f" alipokea {amount(rng)} {date_sw(rng)} kwa niaba yangu na hajanipa hadi leo. ")
    d.add("Nambari yangu ya simu ni ").pii(phone(rng), "phone").add(".\n\nWako,\n").pii(
        short_name(rng), "person"
    )


def t_sheng(d: Doc, rng: random.Random) -> None:
    d.add(pick(rng, ["Niaje, ", "Sasa msee, ", "Mambo, ", ""]))
    d.add("huyu lawyer ").pii(short_name(rng), "person")
    d.add(f" amekalia doh yangu ya {amount(rng)} tangu {year(rng)}, haskii simu. ")
    d.add("Nicheki kwa ").pii(phone(rng), "phone").add(" ama WhatsApp hii hii.")


def t_chat_titles(d: Doc, rng: random.Random) -> None:
    title = pick(rng, TITLES_SW)
    d.add("Shikamoo. Naitwa ").pii(full_name(rng), "person")
    d.add(f". {title} ").pii(short_name(rng), "person")
    d.add(" ndiye alikuwa wakili wa marehemu baba yetu, na amebaki na pesa za mirathi ")
    d.add(f"({case_ref(rng)}). Simu: ").pii(phone(rng), "phone")


def t_bank_details(d: Doc, rng: random.Random) -> None:
    d.add("Please let the advocate pay the balance to my account. ")
    d.add(f"Bank: {pick(rng, BANKS)}, {pick(rng, TOWNS)} branch. Account name: ").pii(
        full_name(rng), "person"
    )
    d.add(". A/C No. ").pii(account(rng), "account")
    d.add(f". The balance is {amount(rng)} as per {receipt(rng)}.")


def t_kra(d: Doc, rng: random.Random) -> None:
    d.add("The firm says it deducted tax before paying me. My KRA PIN is ").pii(
        kra_pin(rng), "kra_pin"
    )
    d.add(" and my ID is ").pii(id_number(rng), "id_number")
    d.add(f". I never got a certificate. Sale price was {amount(rng)}, paid {date(rng)}.")


def t_form(d: Doc, rng: random.Random) -> None:
    d.add("COMPLAINANT DETAILS\nName: ").pii(full_name(rng), "person")
    d.add("\nID/Passport: ").pii(id_number(rng), "id_number")
    d.add("\nKRA PIN: ").pii(kra_pin(rng), "kra_pin")
    d.add("\nPhone: ").pii(phone(rng), "phone")
    d.add("\nEmail: ").pii(email(rng), "email")
    d.add("\n\nADVOCATE\nName: ").pii(full_name(rng), "person")
    d.add(f"\nAmount held: {amount(rng)}\nDate received: {date(rng)}\nOur ref: {case_ref(rng)}")


def t_email_body(d: Doc, rng: random.Random) -> None:
    d.add("Hi,\n\nFollowing up on my complaint. ")
    d.add(pick(rng, ["Mr ", "Ms ", "Dr ", ""])).pii(full_name(rng), "person")
    d.add(
        f" from the firm emailed me on {date(rng)} promising to pay {amount(rng)} within a week. Nothing yet.\n"
    )
    d.add("Reply to ").pii(email(rng), "email").add(" or call ").pii(phone(rng), "phone").add(
        ".\n\nRegards,\n"
    )
    d.add(pick(rng, ["", "Mrs "])).pii(short_name(rng), "person")


def t_lower_sms(d: Doc, rng: random.Random) -> None:
    d.add("habari, mimi ni ").pii(full_name(rng).lower(), "person")
    d.add(" wa ").add(pick(rng, TOWNS).lower())
    d.add(f". wakili alikula pesa ya shamba {amount(rng).lower()}. namba yangu ").pii(
        phone(rng), "phone"
    )


def t_witness(d: Doc, rng: random.Random) -> None:
    d.add("My neighbour ").pii(full_name(rng), "person")
    d.add(" (").pii(phone(rng), "phone").add(") was present when I signed the transfer for ")
    d.add(f"{plot(rng)}. Also my sister ").pii(short_name(rng), "person")
    d.add(f" saw the advocate receive the deposit of {amount(rng)}.")


def t_mama_mzee(d: Doc, rng: random.Random) -> None:
    d.add(f"{pick(rng, ['Mama', 'Mzee', 'Mama', 'Bi.'])} ").pii(short_name(rng), "person")
    d.add(f" ameniambia nilete malalamiko hapa. Wakili {pick(rng, ['', 'Bw. '])}").pii(
        full_name(rng), "person"
    )
    d.add(f" alipewa {amount(rng)} {date_sw(rng)}. Kitambulisho changu ").pii(
        id_number(rng), "id_number"
    )


def t_two_phones(d: Doc, rng: random.Random) -> None:
    d.add("Please use ").pii(phone(rng), "phone").add(" (Safaricom) or ").pii(phone(rng), "phone")
    d.add(f" (Airtel). The money is {amount(rng)} for {plot(rng)}, case ref {case_ref(rng)}.")


def t_advocate_reply(d: Doc, rng: random.Random) -> None:
    d.add("Response on behalf of ").pii(full_name(rng), "person")
    d.add(f", Advocate: the sum of {amount(rng)} was received on {date(rng)} and ")
    d.add(f"{amount(rng)} was paid to the client on {date(rng)} by cheque no. {digits(rng, 6)}. ")
    d.add("The client's account for the balance is ").pii(account(rng), "account")
    d.add(f". See s.53(4) of the Advocates Act and {receipt(rng)}.")


def t_foreign(d: Doc, rng: random.Random) -> None:
    first, last = pick(rng, FOREIGN_GIVEN), pick(rng, FOREIGN_SURNAMES)
    d.add("I am writing for my client ").pii(recase(rng, f"{first} {last}"), "person")
    d.add(
        f", who lives abroad. The Kenyan advocate holds {amount(rng)} from the sale of {plot(rng)}. "
    )
    d.add("Contact: ").pii(email(rng), "email").add(", WhatsApp ").pii(phone(rng), "phone").add(".")


def t_mpesa_style(d: Doc, rng: random.Random) -> None:
    d.add(f"I sent the stamp duty of {amount(rng)} to the advocate's clerk ").pii(
        short_name(rng), "person"
    )
    d.add(" on ").pii(phone(rng), "phone").add(f" on {date(rng)}. He now says it never came.")


def t_chat_kra_mix(d: Doc, rng: random.Random) -> None:
    d.add("pin yangu ni ").pii(kra_pin(rng), "kra_pin")
    d.add(", wakili ").pii(short_name(rng), "person")
    d.add(f" alisema atalipa tax {year(rng)} lakini sioni kwa iTax. ID ").pii(
        id_number(rng), "id_number"
    )


def t_reference(d: Doc, rng: random.Random) -> None:
    d.add(f"Complaint {case_ref(rng)}: update please. I am ").pii(full_name(rng), "person")
    d.add(f". The advocate promised payment by {date(rng)} under {receipt(rng)}. ")
    d.add("My account at ").add(pick(rng, BANKS)).add(" is ").pii(account(rng), "account").add(".")


def t_family(d: Doc, rng: random.Random) -> None:
    d.add("We are the children of the late ").pii(full_name(rng), "person")
    d.add(". Our elder brother ").pii(short_name(rng), "person")
    d.add(" and I (").pii(short_name(rng), "person")
    d.add(f") gave the advocate the title for {plot(rng)} in {year(rng)}. ")
    d.add("Write to ").pii(email(rng), "email").add(".")


def t_ussd_like(d: Doc, rng: random.Random) -> None:
    d.add("ACC STATUS REQ. NAME ").pii(full_name(rng).upper(), "person")
    d.add(" IDNO ").pii(id_number(rng), "id_number").add(f" REF {case_ref(rng)}")


def t_signature(d: Doc, rng: random.Random) -> None:
    d.add(
        f"Attached are the sale agreement dated {date(rng)} and the bank slip for {amount(rng)}.\n\n--\n"
    )
    d.add(pick(rng, ["Dr. ", "Eng. ", "", "Mrs. "])).pii(full_name(rng), "person").add(
        "\nTel: "
    ).pii(phone(rng), "phone")
    d.add("\n").pii(email(rng), "email")


PII_TEMPLATES = [
    ("en", "sms", t_sms_en),
    ("en", "sms_caps", t_sms_caps),
    ("en", "letter", t_letter_en),
    ("sw", "letter", t_letter_sw),
    ("sheng", "chat", t_sheng),
    ("sw", "chat", t_chat_titles),
    ("en", "letter", t_bank_details),
    ("en", "sms", t_kra),
    ("en", "form", t_form),
    ("en", "email", t_email_body),
    ("sw", "sms", t_lower_sms),
    ("en", "letter", t_witness),
    ("sw", "chat", t_mama_mzee),
    ("en", "sms", t_two_phones),
    ("en", "letter", t_advocate_reply),
    ("en", "email", t_foreign),
    ("en", "sms", t_mpesa_style),
    ("sheng", "chat", t_chat_kra_mix),
    ("en", "email", t_reference),
    ("en", "letter", t_family),
    ("en", "ussd", t_ussd_like),
    ("en", "email", t_signature),
]


# ---- Clean templates (distractors only) ---------------------------------------------------------------------


def c_amounts(d: Doc, rng: random.Random) -> None:
    d.add(
        f"The advocate received {amount(rng)} on {date(rng)} and paid back {amount(rng)} on {date(rng)}. "
    )
    d.add(f"The rest is still held. Our complaint is {case_ref(rng)}.")


def c_section(d: Doc, rng: random.Random) -> None:
    d.add(
        f"Does s.53(4) apply to money held since {year(rng)}? The sum is {amount(rng)}, see {receipt(rng)}."
    )


def c_plot_sw(d: Doc, rng: random.Random) -> None:
    d.add(
        f"Shamba {plot(rng)} liliuzwa {date_sw(rng)} kwa {amount(rng)}. Wakili bado hajatuma pesa. "
    )
    d.add(f"Nimeambatisha risiti {rng.randrange(1000, 99999)}.")


def c_sheng(d: Doc, rng: random.Random) -> None:
    d.add(
        f"Bana hii case {case_ref(rng)} imekaa sana. Since {year(rng)} sijaona hata {amount(rng)}. "
    )
    d.add("Mnisaidie tafadhali.")


def c_caps(d: Doc, rng: random.Random) -> None:
    d.add(
        f"KINDLY UPDATE ON {case_ref(rng).upper()}. AMOUNT {amount(rng).upper()} STILL WITH THE ADVOCATE SINCE {date(rng)}."
    )


def c_receipts(d: Doc, rng: random.Random) -> None:
    d.add(
        f"I have {receipt(rng)} and {receipt(rng)} for the deposits. Total {amount(rng)} between {year(rng)} and "
    )
    d.add(f"{year(rng)}. The firm is in {pick(rng, TOWNS)}, near {pick(rng, BANKS)}.")


def c_question(d: Doc, rng: random.Random) -> None:
    d.add(
        pick(
            rng,
            [
                "How long does the Commission take to hear a complaint?",
                "Je, ninaweza kulalamika kama wakili yuko nje ya nchi?",
                "Can I send my documents by email or must I come to the office?",
                "Ni nyaraka gani nahitaji kuleta?",
            ],
        )
    )
    d.add(f" My case is {case_ref(rng)}.")


def c_title_only(d: Doc, rng: random.Random) -> None:
    d.add(
        f"The advocate for the buyer wrote on {date(rng)} that {amount(rng)} was paid to the seller's advocate. "
    )
    d.add(f"The seller's advocate denies it. {plot(rng)}, {pick(rng, TOWNS)}.")


CLEAN_TEMPLATES = [
    ("en", "sms", c_amounts),
    ("en", "chat", c_section),
    ("sw", "sms", c_plot_sw),
    ("sheng", "chat", c_sheng),
    ("en", "sms_caps", c_caps),
    ("en", "letter", c_receipts),
    ("mixed", "chat", c_question),
    ("en", "letter", c_title_only),
]


def build(seed: int, n: int = N_TEXTS) -> list[dict]:
    rng = random.Random(seed)
    n_clean = round(n * CLEAN_SHARE)
    clean_slots = set(rng.sample(range(n), n_clean))
    pii_order: list = []
    clean_order: list = []
    rows = []
    for index in range(n):
        clean = index in clean_slots
        pool, order = (CLEAN_TEMPLATES, clean_order) if clean else (PII_TEMPLATES, pii_order)
        if not order:
            order.extend(rng.sample(pool, len(pool)))  # every template once before any repeats
        lang, style, template = order.pop()
        doc = Doc()
        template(doc, rng)
        text = doc.text()
        spans = doc.spans
        if style == "sms_caps":
            upper = text.upper()
            assert len(upper) == len(text)
            text = upper
            spans = [{**s, "text": upper[s["start"] : s["end"]]} for s in spans]
        for span in spans:
            assert text[span["start"] : span["end"]] == span["text"]
        tags = [f"lang:{lang}", f"style:{style}", f"template:{template.__name__}"]
        if clean:
            tags.append("clean")
        rows.append(
            {
                "id": f"ind-{index + 1:03d}",
                "text": text,
                "spans": spans,
                "tags": tags,
                "reviewed_by": None,
            }
        )
    return rows


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Write the independent redaction test set.")
    parser.add_argument("--seed", type=int, default=20261215)
    parser.add_argument("--out", type=Path, default=Path("eval/data/redaction-independent.jsonl"))
    parser.add_argument("--n", type=int, default=N_TEXTS)
    args = parser.parse_args(argv)
    rows = build(args.seed, args.n)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open("w", encoding="utf8", newline="\n") as handle:
        for row in rows:
            handle.write(json.dumps(row, ensure_ascii=False) + "\n")
    print(f"wrote {len(rows)} texts to {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
