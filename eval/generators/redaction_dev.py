"""Dev set for tuning the redactor: 100 synthetic texts with planted PII, fresh from the #42 set.

Run it from the repo root (Python only, no extra packages):
    python eval/generators/redaction_dev.py
It writes eval/data/redaction-dev.jsonl. The same seed always gives the same file.

Same style, mix and label rules as eval/data/redaction.jsonl (#42): 34 English, 33 Kiswahili and
33 Sheng texts; 20 with no PII (some with numbers that are amounts, dates or references, which must
stay); the rest with 1 to 4 planted items. The difficulty is close to #42's: names written as initials,
as a first name alone, in capitals, in lowercase and at the start of a text; phones and IDs with
spaces, brackets, a missing leading zero or an unusual length; some items with no label word before them.
Every item is labelled split "dev".

The texts are drafted by the model from templates and the spans are the exact places the script wrote
each item. The committed redaction-dev.jsonl was reviewed by the user on 2026-12-08 (reviewed_by and reviewed_on
are set on every row). Re-running this script writes reviewed_by as null again, which wipes that review. Names and
values are invented, and the file shares no text, name or value with redaction.jsonl (checked by a
script when this was written).
"""

import json
import random
from pathlib import Path

SEED = 20261203
OUT = Path(__file__).resolve().parents[1] / "data" / "redaction-dev.jsonl"

FIRST = [
    "Mwanaisha", "Kimaiyo", "Nduta", "Oyugi", "Rehema", "Sabuni", "Tabitha", "Ukiru", "Vusumzi",
    "Wekesa", "Yusuf", "Zawadi", "Aziz", "Bahati", "Cherono", "Dedan", "Eunice", "Fumo", "Gitau",
    "Hawa", "Ibrahim", "Jebet", "Kaluki", "Lenana", "Mumbi", "Nyokabi", "Omari", "Pamela", "Quincy",
    "Rono", "Salome", "Tumaini", "Upendo", "Vuai", "Wangari", "Yvonne", "Zablon",
]
LAST = [
    "Mwaniki", "Chumo", "Atieno", "Lusweti", "Mutinda", "Chebet", "Obwocha", "Nyamu", "Kabiru",
    "Sewa", "Jumaa", "Mwadime", "Otieno", "Lenkoyan", "Ruto-Ndirangu", "Kanini", "Muriuki", "Shiundu",
    "Mohamud", "Nduku", "Ngetich", "Kiprono", "Mbaruku", "Kilonzo", "Tirop", "Ngunjiri", "Okiya",
    "Wanjala", "Kiruri", "Ayieko", "Gachuhi", "Simiyu", "Kemunto", "Mureithi", "Sakwa",
]
NICKNAMES = ["kipkoech", "waniru", "oshy", "dedz", "lulu", "samo", "mzee", "ruthie", "tau", "bwana"]

_USED_NAMES: set = set()


def person(rng: random.Random) -> str:
    """A full name no other text in the file uses."""
    while True:
        name = f"{rng.choice(FIRST)} {rng.choice(LAST)}"
        if name not in _USED_NAMES:
            _USED_NAMES.add(name)
            return name


def name_form(rng: random.Random, full: str) -> str:
    """How a name is written in the text: full, lowercase, initials, first name only, or capitals."""
    first, last = full.split(" ", 1)
    roll = rng.random()
    if roll < 0.35:
        return full
    if roll < 0.50:
        return full.lower()
    if roll < 0.65:
        if rng.random() < 0.5:
            return f"{first[0]}. {last}"
        return f"{first[0].lower()} {last.lower()}"
    if roll < 0.80:
        return first.lower()
    if roll < 0.90:
        return full.upper()
    return f"{first.lower()} {last}"


def phone(rng: random.Random) -> str:
    digits = "".join(str(rng.randint(0, 9)) for _ in range(8))
    style = rng.choice(["local", "spaced", "intl", "intl_spaced", "bracketed", "short_spaced"])
    if style == "local":
        return f"07{digits}"
    if style == "spaced":
        return f"07{digits[:2]} {digits[2:5]} {digits[5:]}"
    if style == "intl":
        return f"+2547{digits}"
    if style == "intl_spaced":
        return f"+254 7{digits[:1]} {digits[1:4]} {digits[4:]}"
    if style == "bracketed":
        return f"(07{digits[:2]}) {digits[2:5]} {digits[5:]}"
    return f"07 {digits[:2]} {digits[2:5]}"


def id_number(rng: random.Random) -> str:
    digits = "".join(str(rng.randint(1 if i == 0 else 0, 9)) for i in range(8))
    style = rng.choice(["plain", "plain", "spaced", "seven"])
    if style == "spaced":
        return f"{digits[:3]} {digits[3:]}"
    if style == "seven":
        return digits[1:]
    return digits


def kra_pin(rng: random.Random) -> str:
    digits = "".join(str(rng.randint(0, 9)) for _ in range(9))
    pin = f"A{digits}{rng.choice('ZXKLMQ')}"
    return pin.lower() if rng.random() < 0.25 else pin


def account(rng: random.Random) -> str:
    return "".join(str(rng.randint(0, 9)) for _ in range(rng.choice([10, 12, 13])))


def email(rng: random.Random, name: str) -> str:
    local = name.lower().replace(" ", ".").replace("-", "")
    domain = rng.choice(["example-mail.co.ke", "demo-post.ke", "invented-mail.net"])
    return f"{local}{rng.randint(10, 99)}@{domain}"


def decoy(rng: random.Random) -> str:
    """A number that is not personal: an amount, a date or a reference. Never labelled."""
    return rng.choice([
        f"ksh {rng.randint(10, 9999) * 1000}",
        f"ksh {rng.randint(20, 900)},000",
        f"{rng.randint(1, 28)} {rng.choice(['march', 'october', 'december'])} {rng.choice([2023, 2024, 2025])}",
        f"ref {rng.randint(100000, 999999)}",
        f"{rng.randint(2, 9)} receipts",
    ])


# {p} person (the form is chosen by the script), {nick} a first name alone, {ph} phone,
# {id} id number, {kra} KRA PIN, {acc} account, {e} email, {dec} a number that is not personal.
TEMPLATES = {
    "en": [
        "{p} kept {acc} as the account for my fees, call {ph} when you read this",
        "i am {p} id {id} please send the file to {e} the firm has not replied in {dec}",
        "the receipts for the shamba are with {nick}, the kra pin on the agreement is {kra}",
        "pay the money back to {acc} or ring {ph} {p} knows the number",
        "{p} took the deposit in march and has not written since, my email is {e}",
        "it is {nick} who holds the papers, reach me through {ph}, not the office",
        "my kra pin {kra} and id {id} are on the form, the advocate is {p} from nyeri",
        "please ask {p} about the {acc} transfer of {dec}, the complainant is at {e}",
        "{p} told me the matter is closed but still holds the copy with id {id}, phone {ph}",
        "the firm of {p} and partners asked for {dec} and never gave a receipt",
        "{nick} signed the acknowledgement; i paid into {acc} on the third, contact {ph}",
        "send the statement to {e} {p} is the one who collected the money in person",
        "{p} {ph} was the number i used the first time, the rest is in my file",
        "tell {p} the {dec} is still not back in my account {acc}, he can ring {ph}",
    ],
    "sw": [
        "wakili wangu {p} alichukua pesa zangu za shamba na hajanilipa, nipigie {ph}",
        "mimi ni {p}, kitambulisho namba {id}. tafadhali tuma taarifa kwa {e}",
        "nimelipa kwenye akaunti {acc} lakini {nick} anasema hakupokea pesa hizo, {dec}",
        "namba yangu ya kra ni {kra} na simu yangu ni {ph}, nisaidieni kesi hii",
        "{p} hajajibu barua yangu tangu mwezi wa tatu. anwani yake ni {e}",
        "pesa ya kiwanja ilikuwa kwa {nick}; tafadhali wasiliana nami kwa {ph}",
        "kitambulisho changu ni {id} na jina langu ni {p}, nimeandika kila kitu",
        "mteja wa {p} amelipa {dec} lakini hakuna risiti, akaunti {acc}",
        "hati ya mauzo iko kwa {p}, pin yangu ya kra {kra}, mawasiliano {e}",
        "tuliahidiwa kwamba {p} atarudisha pesa wiki iliyopita, bado sijapata chochote",
        "wakili {p} hakuniambia kuhusu ada, unaweza kumuuliza kupitia {ph}",
        "nitumie majibu kwa {e} au piga {ph}, {p} ndiye aliyepokea malipo",
        "{ph} ni namba ya {nick}, {id} ndiyo kitambulisho chake, nimeambiwa na mjomba",
        "{p} alisema {dec} itarudi wiki hii, sasa ni wiki ya tatu, akaunti {acc}",
    ],
    "sheng": [
        "bro {p} alinidin pesa za plot, reach me on {ph} sasa hivi",
        "mimi ni {p} ID {id}, nataka refund yangu iende kwa {acc}",
        "wakili {p} ni fala, mail yake ni {e} lakini hajibu kabisa",
        "nimemsend {nick} hela kwa {acc} lakini hakuna receipt, kra yangu ni {kra}",
        "niko na proof, nicheki {ph} ama {e}, {p} anajua kila kitu",
        "dem {nick} eti yuko busy, namba yake ni {ph} tupigie hiyo",
        "hii case ni ya {p} ID {id}, msee wa kesi yuko nairobi na anajua",
        "{p} alisema tuma pesa kwa {acc} then kila kitu ita-sort, sasa ni {dec}",
        "sistaa {nick} anapiga simu {ph} lakini haachi kuchelewa, mail {e}",
        "ako na form yangu, kra {kra}, na {p} alisign. njoo kwangu au {ph}",
        "mtu anaitwa {p} alichukua hela ya ardhi, nicheki kwa {e}",
        "wakili {p}, id {id}, na akaunti {acc}: hizo ndizo details zake",
        "{nick} ako na {dec} za plot, ile ya mwaka jana, {ph} ndiyo namba yake",
        "bro {p} hajanijibu tangu {dec}, ID yangu ni {id}, nitumie via {e}",
    ],
}

CLEAN = {
    "en": [
        "the advocate did not answer my letter and i want the case to move forward",
        "the plot is in kitengela and the sale was agreed in march, the rest is on the form",
        "the statement shows fees of fifty shillings each month and nothing else",
        "i want to know how long the commission takes after the answer date has passed",
        "the money was paid in two parts and the second part has no receipt at all",
        "i gave the advocate an advance last month and nobody can tell me where it went",
        "the case has been quiet for six weeks and i would like someone to call me back",
        "the bank says the transfer was ref 482913 on the fourth, which is the one on the form",
    ],
    "sw": [
        "wakili hakujibu barua yangu na nataka kesi isonge mbele",
        "kiwanja kiko kitengela na mauzo yalikubaliwa mwezi wa tatu, mengine yako kwenye fomu",
        "taarifa inaonyesha ada ya shilingi hamsini kila mwezi na hakuna zaidi",
        "nataka kujua muda wa kujibu unaisha lini baada ya notisi",
        "malipo yalifanyika kwa awamu mbili na ya pili haina risiti kabisa",
        "nilimpa wakili malipo ya awali mwezi uliopita, hatujui yalipelekwa wapi",
        "kesi yangu imekaa wiki sita bila jibu, naomba mtu anipigie simu",
        "benki inasema uhamisho ulikuwa ref 482913 tarehe nne, ndiyo ile kwenye fomu",
    ],
    "sheng": [
        "wakili hajarespond mpaka leo, tunataka kesi iende mbele fasta",
        "plot iko kitengela, deal ilifanyika march, the rest iko kwa form",
        "statement inaonyesha fees za hamsini kila mwezi tu, hakuna kitu kingine",
        "tunataka kujua itachukua muda gani baada ya deadline kupita",
        "hela ilitoka kwa mbili, ya pili haina receipt kabisa, si sawa",
        "nilimpa wakili advance mwezi uliopita, sasa hatujui zilienda wapi",
        "kesi yangu imekaa wiki sita bila jibu, naomba msaada wa haraka",
        "bank inasema transfer ilikuwa ref 482913 tarehe nne, ni ile ya form",
    ],
}


def render(template: str, rng: random.Random):
    """Fills the template and returns (text, spans). Each placeholder value is one planted item."""
    names: dict[str, str] = {}
    text, spans = "", []
    i = 0
    while i < len(template):
        if template[i] == "{":
            end = template.index("}", i)
            key = template[i + 1:end]
            if key == "p":
                value, kind = name_form(rng, names.setdefault("p", person(rng))), "person"
            elif key == "nick":
                full = names.setdefault("p", person(rng))
                value, kind = rng.choice([full.split(" ")[0].lower(), rng.choice(NICKNAMES)]), "person"
            elif key == "ph":
                value, kind = phone(rng), "phone"
            elif key == "id":
                value, kind = id_number(rng), "id_number"
            elif key == "kra":
                value, kind = kra_pin(rng), "kra_pin"
            elif key == "acc":
                value, kind = account(rng), "account"
            elif key == "e":
                value, kind = email(rng, names.setdefault("p", person(rng))), "email"
            elif key == "dec":
                value, kind = decoy(rng), None
            else:
                raise ValueError(key)
            if kind is not None:
                spans.append({"start": len(text), "end": len(text) + len(value), "kind": kind, "text": value})
            text += value
            i = end + 1
        else:
            text += template[i]
            i += 1
    return text, spans


def tags_for(text: str, spans: list) -> list:
    tags = []
    if text == text.lower():
        tags.append("lowercase")
    if not any(ch in text for ch in ".,;:!?"):
        tags.append("no_punct")
    for span in spans:
        if span["kind"] == "phone" and " " in span["text"]:
            tags.append("phone_spaced")
        if span["kind"] == "phone" and span["text"].startswith("+"):
            tags.append("phone_intl")
        if span["kind"] == "id_number" and " " in span["text"]:
            tags.append("id_spaced")
        if span["kind"] == "person" and span["text"].isupper():
            tags.append("caps")
    return sorted(set(tags))


def build() -> list:
    rng = random.Random(SEED)
    quotas = {"en": 34, "sw": 33, "sheng": 33}
    order = [lang for lang, n in quotas.items() for _ in range(n)]
    rows = []
    clean_seen = {lang: 0 for lang in quotas}
    for index, lang in enumerate(order):
        is_clean = index % 5 == 0  # 20 of the 100
        if is_clean and clean_seen[lang] % 3 == 2:
            # a clean text that carries a number which is not personal (an amount, date or reference)
            text, spans = render(f"{CLEAN[lang][clean_seen[lang] % len(CLEAN[lang])]} {{dec}}", rng)
            clean_seen[lang] += 1
        elif is_clean:
            pool = CLEAN[lang]
            text = pool[clean_seen[lang] % len(pool)]
            clean_seen[lang] += 1
            spans = []
        else:
            text, spans = render(rng.choice(TEMPLATES[lang]), rng)
        rows.append({
            "id": f"d-{index + 1:03d}",
            "split": "dev",
            "lang": lang,
            "source": "hand-written" if is_clean else "generated",
            "drafted_by": "model",
            "reviewed_by": None,
            "tags": tags_for(text, spans),
            "text": text,
            "spans": spans,
        })
    return rows


def main() -> None:
    rows = build()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with OUT.open("w", encoding="utf-8", newline="\n") as handle:
        for row in rows:
            handle.write(json.dumps(row, ensure_ascii=False) + "\n")
    print(f"wrote {len(rows)} texts to {OUT}")


if __name__ == "__main__":
    main()
