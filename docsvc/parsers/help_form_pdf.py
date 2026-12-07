"""A PDF copy of a complaint record, laid out in the order of the ACC Help Form.

This is a working copy for the person to check and keep. It is NOT the Commission's official form,
and the page says so. The field labels are the English printed labels from docs/help-form-fields.md
(the Commission's form: acc.go.ke). No coat of arms or Commission logo is used.

Every value is user text. It is escaped before it reaches reportlab's Paragraph, which reads markup,
so typed tags such as <b> are shown as text, never interpreted.
"""

from __future__ import annotations

import io
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from reportlab.platypus.doctemplate import LayoutError

from parsers.errors import DocsvcError

# Bounds on what the PDF will take. Named, so a reviewer can see them in one place.
MAX_VALUE_CHARS = 500  # the web schema caps text at 500 too
MAX_FIELDS = 400

# (section title, [(field id, printed English label), ...]). Order follows the form.
SECTIONS: tuple[tuple[str, tuple[tuple[str, str], ...]], ...] = (
    ("1. Personal details", (
        ("s1_1a_surname", "1(a) Surname"),
        ("s1_1a_first_name", "1(a) First name"),
        ("s1_1a_other_name", "1(a) Other name"),
        ("s1_1b_title", "1(b) Title"),
        ("s1_1c_id_number", "1(c) Identification number"),
        ("s2_postal_address", "2 Postal address"),
        ("s3_physical_address", "3 Physical address"),
        ("s3_town", "3 Town"),
        ("s3_county", "3 County"),
        ("s3_sub_county", "3 Sub-County"),
        ("s3_division", "3 Division"),
        ("s3_location", "3 Location"),
        ("s3_sub_location", "3 Sub location"),
        ("s4_phone_mobile", "4 Telephone: Mobile"),
        ("s4_phone_office", "4 Telephone: Office"),
        ("s4_phone_home", "4 Telephone: Home"),
        ("s5_email", "5 Email address"),
        ("s6_on_behalf", "6 Complaint made on behalf of another person"),
        ("s7a_other_person_name_address", "7(a) That person's full name and postal address"),
        ("s7b_reason_on_behalf", "7(b) Reason for complaining on their behalf"),
        ("s7c_authorised", "7(c) Authorised to make this complaint for them"),
    )),
    ("2. The advocate", (
        ("s8_advocate_surname", "8 Advocate's surname"),
        ("s8_advocate_first_name", "8 Advocate's first name"),
        ("s8_advocate_other_name", "8 Advocate's other name"),
        ("s8a_firm_name", "8(a) Law firm"),
        ("s8b_firm_size", "8(b) Number of advocates in the firm"),
        ("s8c_postal_address", "8(c) Postal address"),
        ("s8c_postcode", "8(c) Postcode"),
        ("s8d_town", "8(d) Town"),
        ("s8e_building", "8(e) Physical address: Building"),
        ("s8e_street", "8(e) Physical address: Street"),
        ("s8e_town", "8(e) Physical address: Town"),
        ("s8f_phone_office", "8(f) Telephone: Office"),
        ("s8f_phone_mobile", "8(f) Telephone: Mobile"),
        ("s8g_email", "8(g) Email address"),
        ("s9_relationship", "9 Your relationship to the advocate"),
        ("s9_relationship_other", "9 Relationship, if other"),
        ("s10_first_contact", "10 Date of first contact"),
        ("s10_last_contact", "10 Date of last contact"),
        ("s11a_raised_in_writing", "11(a) Raised in writing with the advocate or a senior partner"),
        ("s11a_i_raised_with_whom", "11(a)(i) Raised with whom"),
        ("s11a_ii_correspondence", "11(a)(ii) Copies of correspondence"),
        ("s11a_iii_why_not_in_writing", "11(a)(iii) Why not raised in writing"),
        ("s11a_iv_advocate_file_ref", "11(a)(iv) Advocate's file reference number"),
        ("s11b_first_raised_date", "11(b) Date first raised with the advocate"),
        ("s11c_advocate_ceased", "11(c) Advocate has said they will no longer act"),
        ("s11d_last_contact_detail", "11(d) Last contact and what occurred"),
        ("s11e_fee_note_received", "11(e) Fee note, invoice or bill of costs received"),
        ("s11f_written_fee_agreement", "11(f) Written fee agreement"),
        ("s11g_fee_understanding", "11(g) Understanding of fees, expenses and costs"),
        ("s11h_paid_any_fee", "11(h) Paid any fee to the advocate"),
        ("s11h_i_amount_paid", "11(h)(i) Amount paid (KES)"),
        ("s11h_ii_receipts_issued", "11(h)(ii) Receipts issued"),
        ("s11i_court_case_for_fees", "11(i) Advocate has taken you to court for fees"),
        ("s11i_proceedings_start_date", "11(i) Date the advocate started proceedings"),
        ("s12_new_advocate", "12 Instructed a new advocate in the same matter"),
        ("s12a_new_name", "12(a) New advocate's name"),
        ("s12b_new_firm", "12(b) New advocate's law firm"),
        ("s12c_postal_address", "12(c)(i) New advocate's postal address"),
        ("s12c_physical_address", "12(c)(ii) New advocate's physical address"),
        ("s12c_phone_office", "12(c)(iii) New advocate's telephone: Office"),
        ("s12c_phone_mobile", "12(c)(iii) New advocate's telephone: Mobile"),
        ("s12c_email", "12(c)(iv) New advocate's email"),
        ("s13_new_instructed_date", "13 Date new advocate instructed"),
        ("s14_contact_new_advocate", "14 May contact the new advocate"),
    )),
    ("3. The kind of work", (
        ("s15a_legal_work", "15(a) Legal work the advocate was instructed to do"),
        ("s15b_work_status", "15(b) Status of the work so far"),
        ("s15c_suit_particulars", "15(c) Suit particulars"),
    )),
    ("4. Estate and road accident matters", (
        ("s16_deceased_name", "16 Name of the deceased"),
        ("s17_date_of_death", "17 Date of death"),
        ("s18_representatives", "18 Those dealing with the deceased's affairs"),
        ("s19_beneficiary", "19 Beneficiary of the estate"),
        ("s20_other_beneficiaries", "20 Other beneficiaries"),
        ("s21a_injured_names", "21(a) Injured or killed"),
        ("s21b_insured_defendant", "21(b) Insured or defendant"),
        ("s21c_insurer", "21(c) Insurer"),
        ("s21d_policy_number", "21(d) Insurance policy number"),
        ("s21e_claim_number", "21(e) Insurance claim number"),
        ("s21f_compensation_awarded", "21(f) Compensation awarded (KES)"),
        ("s21g_amount_paid_to_you", "21(g) Amount paid to you or a beneficiary (KES)"),
    )),
    ("5. The complaint", (
        ("s22_complaint", "22 What you are dissatisfied with, and what the advocate did or failed"),
    )),
    ("6. What you want", (
        ("s23_documents_returned", "23 Documents or file returned (which)"),
        ("s23_better_communication", "23 Better communication with the advocate"),
        ("s23_better_service", "23 Better service from the advocate"),
        ("s23_apology", "23 An apology"),
        ("s23_resolve_fees", "23 Resolve the dispute about fees"),
        ("s23_resolve_dispute", "23 Resolve the dispute with the advocate"),
        ("s23_other", "23 Other (specify)"),
    )),
    ("Declaration", (
        ("decl_signed", "Declaration signed by the complainant"),
        ("decl_date", "Date of declaration"),
    )),
)

KNOWN_IDS = frozenset(fid for _, rows in SECTIONS for fid, _ in rows)


class PdfInputInvalid(DocsvcError):
    code = "invalid_form"
    http_status = 422


def _display(value: object) -> str:
    if isinstance(value, bool):
        return "Yes" if value else "No"
    if isinstance(value, int):
        # Money is integer cents. Shown as KES with two decimals, by integer arithmetic only.
        return f"{value // 100:,}.{value % 100:02d}"
    return str(value)


def _check(fields: dict[str, object]) -> None:
    if len(fields) > MAX_FIELDS:
        raise PdfInputInvalid
    for fid, value in fields.items():
        if fid not in KNOWN_IDS and not fid.startswith("app_"):
            raise PdfInputInvalid
        if isinstance(value, str) and len(value) > MAX_VALUE_CHARS:
            raise PdfInputInvalid
        if not isinstance(value, (str, bool, int)):
            raise PdfInputInvalid


def render_help_form(fields: dict[str, object]) -> bytes:
    """The PDF bytes for one record. Fields not filled in are shown as blank, not as unknown."""
    _check(fields)
    styles = getSampleStyleSheet()
    body = styles["BodyText"]
    heading = styles["Heading3"]
    note = styles["Italic"]

    story: list = [
        Paragraph("Complaint summary: working copy", styles["Title"]),
        Paragraph(
            escape("This is a copy to check and keep. It is not the Advocates Complaints "
                   "Commission's "
                   "official Help Form. File the official form as the Commission asks."),
            note,
        ),
        Spacer(1, 12),
    ]
    for title, rows in SECTIONS:
        story.append(Paragraph(escape(title), heading))
        data = []
        for fid, label in rows:
            value = fields.get(fid)
            shown = "" if value is None else _display(value)
            data.append([Paragraph(escape(label), body), Paragraph(escape(shown), body)])
        table = Table(data, colWidths=[200, 300])
        table.setStyle(TableStyle([
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("GRID", (0, 0), (-1, -1), 0.25, colors.grey),
        ]))
        story.extend([table, Spacer(1, 10)])

    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf, pagesize=A4, title="Complaint summary: working copy", author="ACC withheld-funds CMS",
        leftMargin=48, rightMargin=48, topMargin=48, bottomMargin=48,
    )
    try:
        doc.build(story)
    except LayoutError:
        # A value that cannot be laid out, whatever its length: refused, not a server error.
        raise PdfInputInvalid from None
    return buf.getvalue()
