"""Synthetic texts with planted PII, for testing the redactor. The last slice of issue #20.

Run it from the repo root (it needs only Python, no extra packages):

    python eval/generators/redaction.py --out eval/data/redaction.jsonl

It writes 100 texts, one JSON object per line, in English, Kiswahili and Sheng, typed the way
people type on a phone. Every planted item has its character span and its kind. The same seed
always gives the same bytes.

SYNTHETIC DATA ONLY. Every name is invented from the tables below, with no famous person among
them. Every number is built to be invented too, and the pattern is deliberately fake-looking:
  - ID number: 8 digits starting 5 to 9 (above the numbers Kenya has issued so far, as far as
    is known), or 7 digits starting with 0 (no Kenyan ID starts with 0). Written plain or grouped.
  - phone: 07NN or 01NN, then 000, then three digits. Written plain, grouped, with a leading
    "+254" or "254", without the leading 0 (9 digits), or with brackets.
  - KRA PIN: a letter, 9 digits starting with 9, and a letter, like A912345678K.
  - account number: 10 to 13 digits starting with 9.
  - email: invented names at the reserved example.com, example.org and example.net domains.
It cannot be proved that no real subscriber, taxpayer or account holder has a matching number, but
none is linked to a real name, and every name here is invented.

Kinds. The first three are the ones the pass bar counts (PII recall 0.99 or more). The last three
are extra: report them by kind, not inside the bar.
  person     the personal-name tokens: given names, surnames, initials, a nickname used as a name.
             Honorifics and kinship words (mr, mama, mzee, bw, wakili, baba, dem) stay outside.
  phone      from the first digit (or "+", or an opening bracket that closes inside the number) to
             the last digit. Brackets around the whole number stay outside.
  id_number  the digits, spaces included. A label such as "id" or "nambari ya kitambulisho" stays
             outside.
  kra_pin    the whole PIN. A label such as "kra pin" stays outside.
  account    the digits, spaces included. A label such as "account" or "akaunti" stays outside.
  email      the whole address.
Spans never overlap: a name inside an email address belongs to the email, not to a person span.
Places, firms, amounts, dates, case numbers and plot numbers are never labelled. They are the
clean text that measures precision.

Offsets are Python string indices (code points). Every text is plain ASCII, so they are also the
UTF-16 offsets a JavaScript program sees.

Where the texts come from: 46 are written by hand below (source "hand-written"), with the planted
items marked up as {p:name}, {ph:number}, {id:number}, {kra:pin}, {acc:number} and {e:address}, so
the spans are computed, never counted by eye. 54 are made from templates with a fixed seed
(source "generator"). All of them, and every span, were drafted by a model. A person still has
to check them: reviewed_by is null until someone does.
"""

import argparse
import json
import re
import sys
from collections.abc import Sequence
from pathlib import Path
from typing import Any

if __package__ in (None, ""):  # run as a script: make `import generators` work
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from generators.rng import Rng

DEFAULT_SEED = 20261201  # the same default as the statements
SPLIT = "dev"
BAR_KINDS = ("person", "phone", "id_number")
EXTRA_KINDS = ("kra_pin", "account", "email")
KINDS = BAR_KINDS + EXTRA_KINDS
LANGS = ("en", "sw", "sheng")

Piece = tuple[str, str | None]  # (text, kind or None for text that is not planted)

# ---------------------------------------------------------------------------- invented names

GIVEN_NAMES = (
    "peter john mary grace esther joseph samuel hassan fatuma amina halima ali juma wanjiku njeri "
    "akinyi atieno achieng wambui nyambura mwikali kevin brian lucy tabitha dennis paul david "
    "martin caroline beatrice stella rose jane james simon moses daniel nancy irene edwin vincent "
    "felix naomi ruth"
).split()
SURNAMES = (
    "ochieng omondi otieno kamau mwangi njoroge kiprop kiplagat barasa wekesa mutua musyoka kioko "
    "gitau karanja maina ndegwa nyaga mburu chebet korir kemboi juma hassan ali abdi owino "
    "odhiambo onyango mbugua kariuki macharia githinji wafula simiyu wanyama muriuki kimani kibet "
    "rotich langat cheruiyot ngugi wangui muthoni wambui njeri"
).split()
NICKNAMES = (
    "kevo sammy mose jaymo wanjiz mwas omosh gachie tush stevo kiki brayo dennoh shiko"
).split()

# Famous people. No name in the tables may match one of these, and the dataset test checks that.
FAMOUS = ("uhuru", "kenyatta", "ruto", "raila", "odinga", "kipchoge", "maathai", "kibaki", "moi")

PLACES = (
    "kitengela ngong juja kisumu nakuru kiambu eastleigh westlands nyeri eldoret machakos "
    "kakamega kajiado ruiru embakasi kitale naivasha meru kisii kericho bungoma"
).split() + ["thika road", "mombasa road", "athi river"]
# Places named after people: still places, so never labelled. Used in a few hand-written texts.
HARD_PLACES = ("kenyatta avenue", "moi avenue", "tom mboya street")

OPERATOR_PREFIXES = (
    "0700",
    "0711",
    "0722",
    "0733",
    "0745",
    "0757",
    "0768",
    "0790",
    "0799",
    "0101",
    "0112",
    "0114",
)
EMAIL_DOMAINS = ("example.com", "example.org", "example.net", "mail.example.com")
MONTHS_EN = (
    "january february march april may june july august september october november december"
).split()
MONTHS_SW = (
    "januari februari machi aprili mei juni julai agosti septemba oktoba novemba desemba"
).split()

# ---------------------------------------------------------------------------- markup and spans

_MARK = re.compile(r"\{(p|ph|id|kra|acc|e):([^{}]+)\}")
_KIND_OF_MARK = {
    "p": "person",
    "ph": "phone",
    "id": "id_number",
    "kra": "kra_pin",
    "acc": "account",
    "e": "email",
}


def from_markup(markup: str) -> list[Piece]:
    """'call {p:peter ochieng} on {ph:0722 000 481}' -> pieces, with the planted text marked."""
    pieces: list[Piece] = []
    last = 0
    for match in _MARK.finditer(markup):
        if match.start() > last:
            pieces.append((markup[last : match.start()], None))
        pieces.append((match[2], _KIND_OF_MARK[match[1]]))
        last = match.end()
    if last < len(markup):
        pieces.append((markup[last:], None))
    if "{" in "".join(text for text, kind in pieces if kind is None):
        raise ValueError(f"a brace is left in the markup: {markup!r}")
    return pieces


def assemble(pieces: Sequence[Piece]) -> tuple[str, list[dict[str, Any]]]:
    """Join the pieces into the text, and give every planted piece its character span."""
    text = ""
    spans: list[dict[str, Any]] = []
    for chunk, kind in pieces:
        if kind is not None:
            spans.append(
                {"start": len(text), "end": len(text) + len(chunk), "kind": kind, "text": chunk}
            )
        text += chunk
    return text, spans


# ---------------------------------------------------------------------------- hand-written texts

# (language, extra tags, markup). Tags that can be worked out from the text (lowercase, no_punct,
# initials, phone and ID formats, name_at_start, caps) are added by code. These are the ones that
# cannot: nickname, code_switch, hard_negative, decoy_number.
HAND_WRITTEN: tuple[tuple[str, tuple[str, ...], str], ...] = (
    # ---- English
    (
        "en",
        (),
        "my advocate {p:peter ochieng} sold my plot in kitengela for ksh 850000 and has not "
        "paid me you can reach me on {ph:0722 000 481}",
    ),
    (
        "en",
        ("code_switch",),
        "hi i am {p:wanjiku njeri} id {id:93482015} wakili wangu amekataa kunipa pesa za shamba",
    ),
    (
        "en",
        (),
        "{p:grace achieng} here please call {ph:+254 733 000 912} the advocate said he will "
        "pay on friday but nothing yet",
    ),
    (
        "en",
        (),
        "Mr {p:Samuel Kiprop}, advocate for the buyer, wrote on 14 March 2025 asking us to "
        "wait. Phone: {ph:(0711) 000 358}.",
    ),
    (
        "en",
        ("nickname",),
        "the one they call {p:kevo} took my deposit of 45,000 and blocked my number "
        "{ph:0733000912}",
    ),
    (
        "en",
        (),
        "complainant is {p:j k mwangi} national id {id:63 482 015} phone {ph:0722000481}",
    ),
    (
        "en",
        (),
        "ADVOCATE {p:MARY WAMBUI} HAS MY TITLE DEED SINCE 2023 CALL {ph:0799 000 275}",
    ),
    (
        "en",
        (),
        "i paid {p:esther muthoni} ksh 20,000 as a deposit then she disappeared my id is "
        "{id:0412056}",
    ),
    (
        "en",
        (),
        "witnesses are {p:hassan juma} and {p:fatuma ali} both from mombasa road area",
    ),
    (
        "en",
        (),
        "please contact {p:p. omondi} on {ph:07 11 000 482} he is my brother and has the receipts",
    ),
    (
        "en",
        (),
        "i am acting for my mother {p:nyambura kamau} her id is {id:75 003 118} and she is in "
        "nakuru she does not use a phone so use mine {ph:+254722000481}",
    ),
    (
        "en",
        (),
        "i am {p:peter ochieng} my kra pin is {kra:A912345678K} and my email is "
        "{e:peter.ochieng@example.com} send the statement there",
    ),
    (
        "en",
        (),
        "the advocate asked me to deposit ksh 45,000 to account number {acc:9004812377} under "
        "the name {p:john omondi} and then he stopped answering",
    ),
    (
        "en",
        (),
        "the sale agreement is dated 12 march 2025 for plot 45 block 12 in kitengela the price "
        "was ksh 850,000 and the case number is ACC/WF/2025/0042",
    ),
    (
        "en",
        ("hard_negative",),
        "meeting at kenyatta avenue then tom mboya street on 3rd april at 2:30pm bring the "
        "original agreement",
    ),
    (
        "en",
        ("decoy_number",),
        "he asked for ksh 12500000 for the land in juja and promised to refund by 20250312",
    ),
    # ---- Kiswahili
    (
        "sw",
        (),
        "wakili {p:peter ochieng} aliuza shamba langu kitengela hajanipa pesa zangu simu yangu "
        "ni {ph:0722 000 481}",
    ),
    (
        "sw",
        (),
        "naitwa {p:wanjiku njeri} nambari yangu ya kitambulisho ni {id:93482015} nimekuja "
        "kuripoti wakili anayeshikilia pesa zangu",
    ),
    (
        "sw",
        (),
        "{p:amina hassan} alikuwa shahidi wakati wa mauzo ya ardhi anapatikana kwa "
        "{ph:733 000 912}",
    ),
    (
        "sw",
        (),
        "mama {p:nyambura kamau} wa nakuru alilipa wakili ksh 120,000 mwezi wa tatu lakini "
        "hakupewa risiti",
    ),
    (
        "sw",
        (),
        "tafadhali mpigie bwana {p:omondi barasa} kwa {ph:(0711) 000 358} ili apate taarifa "
        "kuhusu kesi",
    ),
    (
        "sw",
        (),
        "kitambulisho cha baba yangu ni {id:94 120 563} jina lake ni {p:joseph mutua} "
        "alifariki mwaka jana",
    ),
    (
        "sw",
        ("nickname",),
        "mtu mmoja anaitwa {p:mwas} ndiye alinipeleka kwa wakili hana namba ila yule "
        "msimamizi ana {ph:0799000275}",
    ),
    (
        "sw",
        (),
        "wakili {p:j k mwangi} alisema atanilipa tarehe 5 machi simu {ph:+254 722 000 481} "
        "id {id:85 003 118}",
    ),
    (
        "sw",
        ("code_switch",),
        "nimeona advert ya wakili {p:fatuma ali} lakini hakunipa receipt ya deposit yangu "
        "namba yangu {ph:+254722000482}",
    ),
    (
        "sw",
        (),
        "{p:wanjiku} alinitumia ksh 5,000 kwa simu {ph:0722 000 483} jana jioni",
    ),
    (
        "sw",
        (),
        "namba yangu ya akaunti ni {acc:99120045678} na barua pepe yangu ni "
        "{e:wanjiku.njeri@example.org} niandikie hapo",
    ),
    (
        "sw",
        (),
        "pin yangu ya kra ni {kra:A987654321Q} jina {p:joseph mutua} kitambulisho {id:0482913}",
    ),
    (
        "sw",
        (),
        "kesi namba ACC/WF/2025/0042 iliwasilishwa tarehe 12 machi 2025 kuhusu shamba la "
        "ekari mbili huko kitengela ksh 850,000",
    ),
    (
        "sw",
        (),
        "mkutano utakuwa nairobi kesho saa nane mchana tafadhali leta hati zote za mauzo ya "
        "ardhi ya kiambu",
    ),
    (
        "sw",
        ("hard_negative",),
        "shamba liko karibu na moi avenue mjini nairobi bei ni milioni mbili",
    ),
    # ---- Sheng
    (
        "sheng",
        (),
        "manze wakili {p:peter ochieng} ameniconi ksh 45k niliskia ako kwa mombasa road "
        "nimejaribu kumpigia {ph:0722 000 481} hapokei",
    ),
    (
        "sheng",
        ("nickname",),
        "msee anaitwa {p:kevo} ndio alinitumia kwa wakili ju sijui number yake ni {ph:0733000912}",
    ),
    (
        "sheng",
        (),
        "bro nimetuma doh kwa {ph:+254 711 000 358} ni ya {p:mary wambui} kumbe ni ujanja tu",
    ),
    (
        "sheng",
        (),
        "ngori sana wakili amenila ksh 120k id yangu ni {id:73 482 015} nisaidieni",
    ),
    (
        "sheng",
        ("nickname",),
        "{p:omosh} ndio alikuwa broker wa ile deal ya plot ya juja sasa anasema hakuna doh",
    ),
    (
        "sheng",
        ("nickname",),
        "dem wangu {p:wanjiz} alikuwa kwa deal ile ya plot kitengela sasa wanasema hakuna "
        "pesa nimemtext kwa {ph:0799 000 275}",
    ),
    (
        "sheng",
        (),
        "wakili {p:j k mwangi} anapenda kudelay nimempigia {ph:(0722) 000 484} mara kumi",
    ),
    (
        "sheng",
        (),
        "mathe yangu {p:esther muthoni} ako hospital na wakili amekataa kutoa doh yetu ya shamba",
    ),
    (
        "sheng",
        ("code_switch",),
        "sasa buda {p:hassan juma} said he will refund but ameblock number yangu "
        "{ph:+254722000485}",
    ),
    (
        "sheng",
        (),
        "id ya jamaa ni {id:048 2913} na jina lake ni {p:sammy kiprop} ako na deni ya ksh 30k",
    ),
    (
        "sheng",
        (),
        "{p:grace achieng} aliniambia nimsend doh kwa mpesa nikamtumia ksh 2k bado hajanipa "
        "receipt number yake {ph:07 22 000 486}",
    ),
    (
        "sheng",
        (),
        "bro tuma doh kwa account {acc:9301234567} ju wakili anataka deposit ya ksh 20k",
    ),
    (
        "sheng",
        (),
        "email yangu ni {e:kevo254@example.com} text me kwa {ph:0722 000 487} nimetuma kra pin "
        "{kra:A955512345Z}",
    ),
    (
        "sheng",
        (),
        "nimeenda kitengela jana ile deal ya plot ni ksh 850k na kesi ni ACC/WF/2025/0042 ju "
        "wakili anakataa kulipa",
    ),
    (
        "sheng",
        ("decoy_number",),
        "wakili anasema ntoe ksh 12500000 ju ya land ya thika road ndio nipate title ya 2024",
    ),
)

# ---------------------------------------------------------------------------- templates

# <P> and <P2> a person, <NICK> a nickname, <PH> a phone, <ID> an ID number, <PIN> a KRA PIN,
# <ACC> an account number, <EMAIL> an email, and the clean slots <AMT> <PLACE> <DATE> <CASE>
# <PLOT>. The words around them are lower case, with no punctuation, the way people type.
# Nothing in a template may be a name from the tables above.
Template = tuple[str, tuple[str, ...]]
PII_TEMPLATES: dict[str, tuple[Template, ...]] = {
    "en": (
        (
            "my advocate <P> sold my plot in <PLACE> and has not paid me my <AMT> call me on <PH>",
            (),
        ),
        ("<P> here id <ID> i want to report advocate <P2> for holding my money", ()),
        ("<P> told me to send <AMT> to <PH> before the title is released", ()),
        ("the seller is <P> id <ID> and he lives in <PLACE>", ()),
        (
            "i gave <AMT> to wakili <P> on <DATE> and he said he would call me on <PH> "
            "but he never did",
            (),
        ),
        ("please update my brother <NICK> his number is <PH>", ("nickname",)),
        ("<P> and <P2> were witnesses at <PLACE> on <DATE>", ()),
        ("complaint filed by <P> id no <ID> phone <PH> against the advocate for <AMT>", ()),
        ("she paid <AMT> in instalments to <P> at <PLACE> contact <PH>", ()),
        (
            "hi i am <P> wakili wangu <P2> amekataa kunipa pesa za <PLACE> reach me <PH>",
            ("code_switch",),
        ),
        ("the money should go to account <ACC> my email is <EMAIL>", ()),
        ("i am <P> kra pin <PIN> please confirm on <EMAIL>", ()),
    ),
    "sw": (
        ("wakili <P> aliuza shamba langu <PLACE> hajanipa <AMT> simu yangu ni <PH>", ()),
        ("naitwa <P> kitambulisho changu ni <ID> nimekuja kuripoti wakili <P2>", ()),
        ("<P> ndiye aliyenipokea ofisini <PLACE> tarehe <DATE> namba yake ni <PH>", ()),
        ("baba <NICK> alilipa <AMT> kwa wakili lakini hakupewa risiti", ("nickname",)),
        ("tafadhali mpigie <P> kwa <PH> ili apate taarifa kuhusu kesi", ()),
        ("kitambulisho <ID> ni cha <P> alikuwa shahidi wakati wa mauzo", ()),
        ("mimi ni mama <P> wa <PLACE> wakili wangu alichukua <AMT> za mauzo ya ardhi", ()),
        ("<P> na <P2> walishuhudia makubaliano ya <DATE> huko <PLACE>", ()),
        ("nimemtumia <P> <AMT> kwa <PH> tarehe <DATE> lakini hajanijibu", ()),
        (
            "nimeona <P> kwa ofisi ya wakili but hakuna receipt ya deposit yangu ya <AMT> "
            "call <PH>",
            ("code_switch",),
        ),
        ("tuma pesa kwa akaunti <ACC> barua pepe yangu ni <EMAIL>", ()),
        ("jina langu ni <P> pin ya kra ni <PIN> na kitambulisho <ID>", ()),
    ),
    "sheng": (
        ("manze wakili <P> ameniconi <AMT> niliskia ako <PLACE> nimempigia <PH> hapokei", ()),
        (
            "msee anaitwa <NICK> ndio alinitumia kwa wakili ju sijui number yake ni <PH>",
            ("nickname",),
        ),
        ("bro nimetuma doh kwa <PH> ni ya <P> kumbe ni ujanja", ()),
        ("ngori sana wakili amenila <AMT> id yangu ni <ID> nisaidieni", ()),
        (
            "<NICK> ndio alikuwa broker wa deal ya plot <PLACE> sasa anasema hakuna doh",
            ("nickname",),
        ),
        (
            "dem wangu <P> alikuwa kwa deal ile ya <PLACE> sasa wamesema hakuna pesa "
            "text yake <PH>",
            (),
        ),
        ("wakili <P> alisema ntoe <AMT> tarehe <DATE> nikatuma nikapewa nothing", ()),
        ("id ya jamaa ni <ID> jina ni <P> ako na deni ya <AMT>", ()),
        ("sasa buda <P> said he will refund lakini ameblock number <PH>", ("code_switch",)),
        ("tuma doh kwa account <ACC> email ni <EMAIL> bro", ()),
        ("pin yangu ya kra ni <PIN> na id <ID>", ()),
        ("bro <P> aliniambia nimtext kwa <EMAIL> ama nimpigie <PH>", ()),
    ),
}
CLEAN_TEMPLATES: dict[str, tuple[str, ...]] = {
    "en": (
        "the sale agreement is dated <DATE> for <PLOT> in <PLACE> at <AMT> case <CASE>",
        "please attend the hearing at <PLACE> on <DATE> bring all documents for case <CASE>",
        "he asked for <AMT> and promised a refund by <DATE> for land in <PLACE>",
        "the commission received <CASE> on <DATE> regarding <AMT> held by the advocate",
    ),
    "sw": (
        "kesi namba <CASE> iliwasilishwa tarehe <DATE> kuhusu shamba la <PLACE> <AMT>",
        "mkutano utakuwa <PLACE> tarehe <DATE> tafadhali leta hati zote za mauzo",
        "makubaliano yalifanyika <PLACE> tarehe <DATE> bei ilikuwa <AMT>",
        "wakili alikubali kulipa <AMT> kabla ya <DATE>",
    ),
    "sheng": (
        "nimeenda <PLACE> jana ile deal ya plot ni <AMT> na kesi ni <CASE> ju wakili "
        "anakataa kulipa",
        "mkutano ni <PLACE> <DATE> bro usilete mtu mwingine ni ya documents tu",
        "wakili ameahidi ntapata <AMT> kabla ya <DATE> tuone kama atafanya",
        "ile <PLOT> ya <PLACE> iko sawa kesi <CASE> ni ile ya <DATE>",
    ),
}
GENERATED_PER_LANG = 18
CLEAN_POSITIONS = (3, 7, 11, 15)  # in each language, these generated texts have no PII

# ---------------------------------------------------------------------------- fillers


def _pick(rng: Rng, words: Sequence[str]) -> str:
    return rng.choice(list(words))


def _digits(rng: Rng, count: int) -> str:
    return "".join(str(rng.below(10)) for _ in range(count))


def phone_text(rng: Rng) -> tuple[str, str, str]:
    """(number, bracket before, bracket after). The brackets are outside the planted span."""
    local = f"{_pick(rng, OPERATOR_PREFIXES)}000{rng.between(0, 999):03d}"  # 10 digits
    style = rng.weighted(
        [
            ("plain", 18),
            ("spaced", 28),
            ("half_spaced", 10),
            ("pairs", 6),
            ("intl_plus", 10),
            ("intl_plain", 5),
            ("intl_spaced", 9),
            ("no_zero", 6),
            ("bracket_area", 10),
            ("bracket_all", 6),
        ]
    )
    group = f"{local[:4]} {local[4:7]} {local[7:]}"
    if style == "plain":
        return local, "", ""
    if style == "spaced":
        return group, "", ""
    if style == "half_spaced":
        return f"{local[:4]} {local[4:]}", "", ""
    if style == "pairs":
        return f"{local[:2]} {local[2:4]} {local[4:7]} {local[7:]}", "", ""
    if style == "intl_plus":
        return "+254" + local[1:], "", ""
    if style == "intl_plain":
        return "254" + local[1:], "", ""
    if style == "intl_spaced":
        return f"+254 {local[1:4]} {local[4:7]} {local[7:]}", "", ""
    if style == "no_zero":  # typed without the leading 0: 9 digits
        return f"{local[1:4]} {local[4:7]} {local[7:]}", "", ""
    if style == "bracket_area":  # the opening bracket belongs to the number, as it closes inside it
        return f"({local[:4]}) {local[4:7]} {local[7:]}", "", ""
    return group, "(", ")"  # bracket_all: the brackets wrap the whole number, so they stay outside


def id_text(rng: Rng) -> str:
    """8 digits starting 5 to 9, or 7 digits starting with 0. Plain or grouped."""
    grouped = rng.chance(0.55)
    if rng.chance(0.6):
        digits = str(rng.between(5, 9)) + _digits(rng, 7)
        if not grouped:
            return digits
        return (
            f"{digits[:2]} {digits[2:5]} {digits[5:]}"
            if rng.chance(0.5)
            else (f"{digits[:4]} {digits[4:]}")
        )
    digits = "0" + _digits(rng, 6)
    return f"{digits[:3]} {digits[3:]}" if grouped else digits


def pin_text(rng: Rng) -> str:
    """A letter, 9 digits starting with 9, and a letter. The letters are capitals."""
    letters = "ABCDEFGHJKLMNPQRSTUVWXYZ"
    return f"{rng.choice('AP')}9{_digits(rng, 8)}{rng.choice(letters)}"


def account_text(rng: Rng) -> str:
    """10 to 13 digits starting with 9, plain or in groups of four."""
    digits = "9" + _digits(rng, rng.between(9, 12))
    if rng.chance(0.3):
        return " ".join(digits[i : i + 4] for i in range(0, len(digits), 4))
    return digits


def person_text(rng: Rng, *, avoid: str = "") -> str:
    """An invented name, lower case, in one of the ways people write one."""
    given, surname = _pick(rng, GIVEN_NAMES), _pick(rng, SURNAMES)
    for _ in range(20):
        if given != surname and avoid not in (given, surname):
            break
        given, surname = _pick(rng, GIVEN_NAMES), _pick(rng, SURNAMES)
    style = rng.weighted([("full", 55), ("first", 15), ("initials", 20), ("surname_first", 10)])
    if style == "first":
        return given
    if style == "initials":
        letters = [given[0]] + ([_pick(rng, GIVEN_NAMES)[0]] if rng.chance(0.4) else [])
        joiner = rng.choice([" ", ". ", ""])
        return f"{joiner.join(letters)}{'.' if joiner == '. ' else ''} {surname}"
    if style == "surname_first":
        return f"{surname} {given}"
    return f"{given} {surname}"


def email_text(rng: Rng) -> str:
    given, surname = _pick(rng, GIVEN_NAMES), _pick(rng, SURNAMES)
    local = rng.choice(
        [
            f"{given}.{surname}",
            f"{given[0]}{surname}",
            f"{given}{surname}",
            f"{given}{rng.between(1, 99)}",
            f"{surname}.{given}{rng.between(70, 99)}",
        ]
    )
    return f"{local}@{_pick(rng, EMAIL_DOMAINS)}"


def amount_text(rng: Rng) -> str:
    thousands = rng.choice([5, 12, 20, 30, 45, 120, 250, 850])
    style = rng.weighted([("comma", 40), ("plain", 30), ("k", 30)])
    if style == "k":
        return f"{thousands}k"
    unit = rng.choice(["ksh", "kes"])
    number = f"{thousands * 1000:,}" if style == "comma" else str(thousands * 1000)
    return f"{unit} {number}"


def date_text(rng: Rng, lang: str) -> str:
    day, month, year = rng.between(1, 28), rng.between(1, 12), rng.between(2023, 2025)
    if rng.chance(0.4):
        return f"{day:02d}/{month:02d}/{year}"
    months = MONTHS_SW if lang == "sw" else MONTHS_EN
    return f"{day} {months[month - 1]} {year}"


def case_text(rng: Rng) -> str:
    if rng.chance(0.6):
        return f"ACC/WF/{rng.between(2024, 2025)}/{rng.between(1, 999):04d}"
    return f"elc case {rng.between(1, 999)} of {rng.between(2022, 2025)}"


def plot_text(rng: Rng) -> str:
    if rng.chance(0.5):
        return f"plot {rng.between(1, 300)} block {rng.between(1, 40)}"
    return f"lr no {rng.between(100, 999)}/{rng.between(1000, 9999)}"


_SLOT = re.compile(r"<([A-Z0-9]+)>")


def _styled(text: str, casing: str, *, name: bool = False) -> str:
    """Apply the text's casing: lower, UPPER, or Title for names and places in the others."""
    if casing == "upper":
        return text.upper()
    if casing in ("title", "sentence") and name:
        return text.title()
    if casing == "lower":
        return text.lower()
    return text


def fill_template(template: str, rng: Rng, lang: str) -> list[Piece]:
    """Fill a template's slots. Returns the pieces, with every planted piece marked."""
    casing = rng.weighted([("lower", 60), ("title", 15), ("upper", 10), ("sentence", 15)])
    first_person = ""
    pieces: list[Piece] = []
    last = 0

    def literal(text: str) -> None:
        if text:
            pieces.append((_styled(text, casing), None))

    for match in _SLOT.finditer(template):
        literal(template[last : match.start()])
        slot = match[1]
        if slot in ("P", "P2"):
            name = person_text(rng, avoid=first_person)
            first_person = name.split()[0].rstrip(".")
            pieces.append((_styled(name, casing, name=True), "person"))
        elif slot == "NICK":
            pieces.append((_styled(_pick(rng, NICKNAMES), casing, name=True), "person"))
        elif slot == "PH":
            text, before, after = phone_text(rng)
            if before:
                pieces.append((before, None))
            pieces.append((text, "phone"))
            if after:
                pieces.append((after, None))
        elif slot == "ID":
            pieces.append((id_text(rng), "id_number"))
        elif slot == "PIN":
            pin = pin_text(rng)
            pieces.append((pin if casing == "upper" else _styled(pin, casing), "kra_pin"))
        elif slot == "ACC":
            pieces.append((account_text(rng), "account"))
        elif slot == "EMAIL":
            pieces.append((email_text(rng), "email"))  # an address is always typed in lower case
        elif slot == "AMT":
            pieces.append((_styled(amount_text(rng), casing, name=True), None))
        elif slot == "PLACE":
            pieces.append((_styled(_pick(rng, PLACES), casing, name=True), None))
        elif slot == "DATE":
            pieces.append((_styled(date_text(rng, lang), casing, name=True), None))
        elif slot == "CASE":
            pieces.append((_styled(case_text(rng), casing), None))
        elif slot == "PLOT":
            pieces.append((_styled(plot_text(rng), casing), None))
        else:
            raise ValueError(f"unknown slot <{slot}>")
        last = match.end()
    literal(template[last:])

    if casing == "sentence":
        first_text, first_kind = pieces[0]
        pieces[0] = (first_text[:1].upper() + first_text[1:], first_kind)
        pieces.append((".", None))
    return pieces


# ---------------------------------------------------------------------------- tags


def derive_tags(text: str, spans: Sequence[dict[str, Any]]) -> list[str]:
    """Tags that can be read off the text, so they cannot disagree with it."""
    tags: list[str] = []
    if text == text.lower():
        tags.append("lowercase")
    if text == text.upper() and any(ch.isalpha() for ch in text):
        tags.append("caps")
    if not re.search(r"[.,;:!?\"']", text):
        tags.append("no_punct")
    if not spans:
        tags.append("clean")
    for span in spans:
        kind, body, start = span["kind"], span["text"], span["start"]
        if kind == "person":
            if re.search(r"(^|\s)[A-Za-z]\.?(\s|$)", body):
                tags.append("initials")
            if start == 0 or text[:start].rstrip().endswith((".", "!", "?")):
                tags.append("name_at_start")
        elif kind == "phone":
            if re.search(r"[()]", body) or (start > 0 and text[start - 1] == "("):
                tags.append("phone_bracketed")
            if body.startswith(("+254", "254")):
                tags.append("phone_intl")
            if len(re.sub(r"\D", "", body)) == 9:
                tags.append("phone_no_zero")
            if " " in body:
                tags.append("phone_spaced")
        elif kind == "id_number":
            if " " in body:
                tags.append("id_spaced")
            tags.append(f"id_{len(body.replace(' ', ''))}_digits")
    return sorted(set(tags))


# ---------------------------------------------------------------------------- the set


def _item(
    number: int,
    lang: str,
    source: str,
    extra_tags: Sequence[str],
    pieces: Sequence[Piece],
) -> dict[str, Any]:
    text, spans = assemble(pieces)
    return {
        "id": f"r-{number:03d}",
        "split": SPLIT,
        "lang": lang,
        "source": source,
        "drafted_by": "model",
        "reviewed_by": None,
        "tags": sorted(set(derive_tags(text, spans)) | set(extra_tags)),
        "text": text,
        "spans": spans,
    }


def build_items(seed: int = DEFAULT_SEED) -> list[dict[str, Any]]:
    """All 100 texts: 46 written by hand, then 54 from templates. Ids run r-001 to r-100."""
    items: list[dict[str, Any]] = []
    for lang, extra, markup in HAND_WRITTEN:
        items.append(_item(len(items) + 1, lang, "hand-written", extra, from_markup(markup)))

    pii_used = {lang: 0 for lang in LANGS}
    clean_used = {lang: 0 for lang in LANGS}
    for j in range(GENERATED_PER_LANG):
        for lang in LANGS:
            rng = Rng(seed, "redaction", lang, j)
            if j in CLEAN_POSITIONS:
                clean = CLEAN_TEMPLATES[lang]
                template, extra = clean[clean_used[lang] % len(clean)], ()
                clean_used[lang] += 1
            else:
                pii = PII_TEMPLATES[lang]
                template, extra = pii[pii_used[lang] % len(pii)]
                pii_used[lang] += 1
            pieces = fill_template(template, rng, lang)
            items.append(_item(len(items) + 1, lang, "generator", extra, pieces))
    return items


def to_jsonl(items: Sequence[dict[str, Any]]) -> bytes:
    """One JSON object per line, UTF-8, a newline at the end. Stable for the same items."""
    lines = (json.dumps(item, ensure_ascii=False) for item in items)
    return ("\n".join(lines) + "\n").encode("utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(description="Write the redaction texts with planted PII.")
    parser.add_argument("--out", type=Path, required=True, help="the .jsonl file to write")
    parser.add_argument("--seed", type=int, default=DEFAULT_SEED, help=f"default {DEFAULT_SEED}")
    arguments = parser.parse_args()
    items = build_items(arguments.seed)
    arguments.out.parent.mkdir(parents=True, exist_ok=True)
    arguments.out.write_bytes(to_jsonl(items))
    planted = sum(len(item["spans"]) for item in items)
    print(f"Wrote {len(items)} texts with {planted} planted items to {arguments.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
