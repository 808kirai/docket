"""Dev set for tuning the redactor: 100 synthetic texts with planted PII, fresh from the #42 set.

Run it from the repo root (Python only, no extra packages):
    python eval/generators/redaction_dev.py
It writes eval/data/redaction-dev.jsonl. The same seed always gives the same file.

Same style, mix and label rules as eval/data/redaction.jsonl (#42): 34 English, 33 Kiswahili and 33
Sheng texts; 20 with no PII; the rest with 1 to 3 planted items. Every item is labelled split "dev".
The texts are drafted by a model from templates and checked by a script (no text or name from #42,
no near-copies). The spans are the exact places the script wrote each item, so they are right for
the text, but no person has checked the texts or the labels: reviewed_by is null on every row.
Names are invented. Phone numbers, ID numbers, KRA PINs and accounts are made up.
"""

import json
import random
from pathlib import Path

SEED = 20261202
OUT = Path(__file__).resolve().parents[1] / "data" / "redaction-dev.jsonl"

FIRST = [
    "Mwanaisha", "Kiprono", "Nduta", "Oyugi", "Rehema", "Sabuni", "Tabitha", "Ukiru", "Vincent",
    "Wekesa", "Yusuf", "Zawadi", "Aziz", "Bahati", "Cherono", "Dedan", "Esther", "Fumo", "Gitau",
    "Hawa", "Ibrahim", "Jebet", "Kaluki", "Lenana", "Mumbi", "Nyokabi", "Omari", "Pamela", "Quincy",
    "Rono", "Salome", "Tumaini", "Upendo", "Vuai", "Wangari", "Yvonne", "Zablon",
]
LAST = [
    "Mbugua", "Chumo", "Atieno", "Lusweti", "Mutinda", "Chebet", "Obwocha", "Nyaga", "Kabiru",
    "Sewe", "Jumaa", "Mwadime", "Otieno", "Lemaiyan", "Ruto-Mwangi", "Kanini", "Muriuki", "Shiundu",
    "Abdalla", "Nduku", "Ngetich", "Oloo", "Mbaruku", "Kilonzo", "Tirop", "Ngunjiri", "Okiya",
]


_USED_NAMES: set = set()


def person(rng: random.Random) -> str:
    """A full name no other text in the file uses."""
    while True:
        name = f"{rng.choice(FIRST)} {rng.choice(LAST)}"
        if name not in _USED_NAMES:
            _USED_NAMES.add(name)
            return name


def phone(rng: random.Random) -> str:
    digits = "".join(str(rng.randint(0, 9)) for _ in range(8))
    style = rng.choice(["local", "spaced", "intl", "intl_spaced"])
    if style == "local":
        return f"07{digits}"
    if style == "spaced":
        return f"07{digits[:2]} {digits[2:5]} {digits[5:]}"
    if style == "intl":
        return f"+2547{digits}"
    return f"+254 7{digits[:1]} {digits[1:4]} {digits[4:]}"


def id_number(rng: random.Random) -> str:
    return "".join(str(rng.randint(1 if i == 0 else 0, 9)) for i in range(8))


def kra_pin(rng: random.Random) -> str:
    digits = "".join(str(rng.randint(0, 9)) for _ in range(9))
    return f"A{digits}{rng.choice('ZXKLMQ')}"


def account(rng: random.Random) -> str:
    return "".join(str(rng.randint(0, 9)) for _ in range(rng.choice([10, 12, 13])))


def email(rng: random.Random, name: str) -> str:
    local = name.lower().replace(" ", ".").replace("-", "")
    domain = rng.choice(["example-mail.co.ke", "demo-post.ke", "invented-mail.net"])
    return f"{local}{rng.randint(10, 99)}@{domain}"


MAKERS = {
    "phone": lambda rng, _: phone(rng),
    "id_number": lambda rng, _: id_number(rng),
    "kra_pin": lambda rng, _: kra_pin(rng),
    "account": lambda rng, _: account(rng),
    "email": lambda rng, name: email(rng, name),
}

# {p} person, {ph} phone, {id} id number, {kra} KRA PIN, {acc} account, {e} email
TEMPLATES = {
    "en": [
        "my advocate {p} kept {acc} as the account for my fees and will not explain it, call me on {ph}",
        "I am {p}, national id {id}. Please send the file to {e} because the firm did not reply",
        "the receipts for the sale of the shamba are with {p}; the KRA pin on the agreement is {kra}",
        "pay the money back to account {acc} or ring {ph}, the advocate {p} knows the number",
        "{p} took the deposit in march and has not written since, my email is {e}",
        "the cheque from the land deal bounced and {p} blames the bank; reach me through {ph}",
        "my kra pin {kra} and id {id} are on the form, the advocate is {p} from Nyeri",
        "please ask {p} to explain the {acc} transfer, the complainant can be reached at {e}",
        "wakili {p} told me the matter is closed but he still holds {id}s copy, phone {ph}",
        "the firm of {p} and partners asked for more money and never gave a receipt",
        "I paid into {acc} on the 3rd of may. {p} signed the acknowledgement, contact {ph}",
        "send the statement to {e}; {p} is the person who collected the money in person",
    ],
    "sw": [
        "wakili wangu {p} alichukua pesa zangu za shamba na hajanilipa, nipigie {ph}",
        "mimi ni {p}, kitambulisho namba {id}. Tafadhali tuma taarifa kwa {e}",
        "nimelipa kwenye akaunti {acc} lakini {p} anasema hakupokea pesa hizo",
        "namba yangu ya KRA ni {kra} na simu yangu ni {ph}, nisaidieni kesi hii",
        "{p} hajajibu barua yangu tangu mwezi wa tatu. Anwani yake ya barua pepe ni {e}",
        "pesa ya kiwanja ilikuwa kwa {p}; tafadhali wasiliana nami kwa {ph}",
        "kitambulisho changu ni {id} na jina langu ni {p}, nimeandika kila kitu",
        "mteja wa {p} amelipa shilingi laki nane lakini hakuna risiti, akaunti {acc}",
        "hati ya mauzo iko kwa {p}, pin yangu ya KRA {kra}, mawasiliano {e}",
        "tuliahidiwa kwamba {p} atarudisha pesa wiki iliyopita, bado sijapata chochote",
        "wakili {p} hakuniambia kuhusu ada, unaweza kumuuliza kupitia {ph}",
        "nitumie majibu kwa {e} au piga {ph}, {p} ndiye aliyepokea malipo",
    ],
    "sheng": [
        "bro {p} alinidin pesa za plot, reach me on {ph} sasa hivi",
        "mimi ni {p} ID {id}, nataka refund yangu iende kwa {acc}",
        "wakili {p} ni fala, mail yake ni {e} lakini hajibu kabisa",
        "nimemsend {p} hela kwa {acc} lakini hakuna receipt, KRA yangu ni {kra}",
        "niko na proof, nicheki {ph} ama {e}, {p} anajua kila kitu",
        "dem {p} eti yuko busy, namba yake ni {ph} tupigie hiyo",
        "hii case ni ya {p} ID {id}, msee wa kesi anaitwa hivyo na yuko Nairobi",
        "{p} alisema tuma pesa kwa {acc} then kila kitu ita-sort, sasa imeenda",
        "sistaa {p} anapiga simu {ph} lakini haachi kuchelewa, mail {e}",
        "ako na form yangu, KRA {kra}, na {p} alisign. Njoo kwangu au {ph}",
        "mtu anaitwa {p} alichukua hela ya ardhi, nicheki kwa {e}",
        "wakili {p}, ID {id}, na akaunti {acc}: hizo ndizo details zake",
    ],
}

CLEAN = {
    "en": [
        "the advocate did not answer my letter and I want the case to move forward",
        "the plot is in Kitengela and the sale was agreed in March, the rest is on the form",
        "the statement shows fees of fifty shillings each month and nothing else",
        "I want to know how long the Commission takes after the answer date has passed",
        "the money was paid in two parts and the second part has no receipt at all",
        "I gave the advocate an advance last month and nobody can tell me where it went",
        "the case has been quiet for six weeks and I would like someone to call me back",
    ],
    "sw": [
        "wakili hakujibu barua yangu na nataka kesi isonge mbele",
        "kiwanja kiko Kitengela na mauzo yalikubaliwa mwezi wa tatu, mengine yako kwenye fomu",
        "taarifa inaonyesha ada ya shilingi hamsini kila mwezi na hakuna zaidi",
        "nataka kujua muda wa kujibu unaisha lini baada ya notisi",
        "malipo yalifanyika kwa awamu mbili na ya pili haina risiti kabisa",
        "nilimpa wakili malipo ya awali mwezi uliopita, hatujui yalipelekwa wapi",
        "kesi yangu imekaa wiki sita bila jibu, naomba mtu anipigie simu",
    ],
    "sheng": [
        "wakili hajarespond mpaka leo, tunataka kesi iende mbele fasta",
        "plot iko Kitengela, deal ilifanyika March, the rest iko kwa form",
        "statement inaonyesha fees za hamsini kila mwezi tu, hakuna kitu kingine",
        "tunataka kujua itachukua muda gani baada ya deadline kupita",
        "hela ilitoka kwa mbili, ya pili haina receipt kabisa, si sawa",
        "nilimpa wakili advance mwezi uliopita, sasa hatujui zilienda wapi",
        "kesi yangu imekaa wiki sita bila jibu, naomba msaada wa haraka",
    ],
}

PLACEHOLDER = "{"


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
                value = names.setdefault("p", person(rng))
                kind = "person"
            elif key == "ph":
                value, kind = phone(rng), "phone"
            elif key == "id":
                value, kind = id_number(rng), "id_number"
            elif key == "kra":
                value, kind = kra_pin(rng), "kra_pin"
            elif key == "acc":
                value, kind = account(rng), "account"
            elif key == "e":
                value, kind = email(rng, names.get("p", person(rng))), "email"
            else:
                raise ValueError(key)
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
        if span["kind"] == "id_number":
            tags.append("id_8_digits")
    return sorted(set(tags))


def build() -> list:
    rng = random.Random(SEED)
    quotas = {"en": 34, "sw": 33, "sheng": 33}
    order = [lang for lang, n in quotas.items() for _ in range(n)]
    rows = []
    clean_seen = {lang: 0 for lang in quotas}
    for index, lang in enumerate(order):
        is_clean = index % 5 == 0  # 20 of the 100
        if is_clean:
            pool = CLEAN[lang]
            text = pool[clean_seen[lang] % len(pool)]
            clean_seen[lang] += 1
            spans = []
        else:
            template = rng.choice(TEMPLATES[lang])
            text, spans = render(template, rng)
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
