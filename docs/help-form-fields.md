# ACC Help Form: field list

Source: the ACC Help Form, English, "Summary of a complaint against an advocate", 7 pages, as printed (the blank form the user supplied). Publicly available from the Commission's site, acc.go.ke. The PDF itself is not in this repository.

Each row is one field the form asks for. The English label is as printed. The Kiswahili label is a **draft** and must be checked by the user before anything is shown to a person. The field `id` is the key used in `web/lib/intake/fields.ts` and in the saved `help_forms.form` JSON.

Types: `text`, `date` (YYYY-MM-DD), `money` (KES, stored as integer cents), `bool` (yes/no), `enum` (one of the options), `checkbox` (ticked or not). "unknown" is allowed on every field except `app_consent_given` and `decl_signed`: a person must answer consent and the declaration signature themselves.

Conditions: a field printed under a condition is asked only when that condition holds. Where the printed condition is vague, the assumption is noted.

## Section one: personal details

| id | Printed label (EN) | Kiswahili (rasimu, to check) | Type | Condition |
|---|---|---|---|---|
| `s1_1a_surname` | 1(a) Your full name: Surname | Jina la ukoo | text | |
| `s1_1a_first_name` | 1(a) Your full name: First name | Jina la kwanza | text | |
| `s1_1a_other_name` | 1(a) Your full name: Other | Majina mengine | text | |
| `s1_1b_title` | 1(b) Title | Cheo / Heshima | enum: Mr, Mrs, Miss, Other | |
| `s1_1c_id_number` | 1(c) Personal identification (e.g. identity card/passport/driving licence) number | Nambari ya kitambulisho (kitambulisho, pasipoti au leseni ya udereva) | text | |
| `s2_postal_address` | 2 Your postal address | Anwani yako ya posta | text | |
| `s3_physical_address` | 3 Physical address | Anwani ya mahali unapoishi | text | |
| `s3_town` | 3 Town | Mji | text | |
| `s3_county` | 3 County | Kaunti | text | |
| `s3_sub_county` | 3 Sub-County | Kaunti ndogo | text | |
| `s3_division` | 3 Division | Tarafa | text | |
| `s3_location` | 3 Location | Eneo | text | |
| `s3_sub_location` | 3 Sub location | Eneo dogo | text | |
| `s4_phone_mobile` | 4 Telephone number(s): Mobile | Simu ya mkononi | text | |
| `s4_phone_office` | 4 Telephone number(s): Office | Simu ya ofisini | text | |
| `s4_phone_home` | 4 Telephone number(s): Home | Simu ya nyumbani | text | |
| `s5_email` | 5 Email address | Barua pepe | text | |
| `s6_on_behalf` | 6 Are you making this complaint on behalf of another person such as a client or relative? | Je, unawasilisha malalamiko haya kwa niaba ya mtu mwingine, kama mteja au jamaa? | bool | |
| `s7a_other_person_name_address` | 7(a) Complainant's full name and postal address | Jina kamili na anwani ya posta ya mtu huyo | text | s6 = yes |
| `s7b_reason_on_behalf` | 7(b) Reason for complaining on behalf of someone else | Sababu ya kulalamika kwa niaba yake | text | s6 = yes |
| `s7c_authorised` | 7(c) Are you authorised to make this complaint on behalf of this person? (If yes, attach written authorisation. If no, seek written authorisation.) | Je, umeidhinishwa kuwasilisha malalamiko haya kwa niaba yake? (Ndiyo: ambatisha idhini ya maandishi. Hapana: pata idhini ya maandishi.) | bool | s6 = yes |

R18 (legal-rules.md): if `s6_on_behalf` is yes, the checklist requires an authorisation letter. The form asks in `s7c_authorised`; the app requires the letter as evidence.

## Section two: the advocate

| id | Printed label (EN) | Kiswahili (rasimu, to check) | Type | Condition |
|---|---|---|---|---|
| `s8_advocate_surname` | 8 Advocate's Surname | Jina la ukoo la wakili | text | |
| `s8_advocate_first_name` | 8 Advocate's First name | Jina la kwanza la wakili | text | |
| `s8_advocate_other_name` | 8 Advocate's Other name | Majina mengine ya wakili | text | |
| `s8a_firm_name` | 8(a) Name of the advocate's firm, if applicable | Jina la kampuni ya wakili, kama ipo | text | |
| `s8b_firm_size` | 8(b) Number of advocates in the law firm | Idadi ya mawakili katika kampuni | enum: sole_practitioner, 2_10, above_11, unknown | |
| `s8c_postal_address` | 8(c) Advocate's Postal Address | Anwani ya posta ya wakili | text | |
| `s8c_postcode` | 8(c) Postcode | Msimbo wa posta | text | |
| `s8d_town` | 8(d) Town | Mji | text | |
| `s8e_building` | 8(e) Advocate's Physical Address: Building | Jengo | text | |
| `s8e_street` | 8(e) Physical Address: Street | Barabara | text | |
| `s8e_town` | 8(e) Physical Address: Town | Mji | text | |
| `s8f_phone_office` | 8(f) Telephone numbers: Office | Simu ya ofisini | text | |
| `s8f_phone_mobile` | 8(f) Telephone numbers: Mobile | Simu ya mkononi | text | |
| `s8g_email` | 8(g) Email address | Barua pepe | text | |
| `s9_relationship` | 9 Your relationship to the advocate | Uhusiano wako na wakili | enum: client, former_client, opposing_party, opposing_advocate, other | |
| `s9_relationship_other` | 9 Relationship, if "other" (text) | Uhusiano mwingine (andika) | text | s9 = other |
| `s10_first_contact` | 10 If you are a client: Date of first contact with advocate | Tarehe ya mawasiliano ya kwanza na wakili | date | s9 = client or former_client |
| `s10_last_contact` | 10 If you are a client: Date of last contact with advocate | Tarehe ya mawasiliano ya mwisho na wakili | date | s9 = client or former_client |
| `s11a_raised_in_writing` | 11(a) Have you already raised your complaint in writing with the advocate or a senior partner? | Je, umeshawasilisha malalamiko yako kwa maandishi kwa wakili au mkuu wa kampuni? | bool | acting for you (assumed: s9 = client or former_client) |
| `s11a_i_raised_with_whom` | 11(a)(i) If so, who? | Ni nani? | text | s11a = yes |
| `s11a_ii_correspondence` | 11(a)(ii) If yes, enclose copies of all relevant correspondence | Ambatisha nakala za barua zote husika | enum: enclosed, not_enclosed | s11a = yes |
| `s11a_iii_why_not_in_writing` | 11(a)(iii) If no, why not raised in writing | Kwa nini hukuwasilisha kwa maandishi | text | s11a = no |
| `s11a_iv_advocate_file_ref` | 11(a)(iv) Advocate's file reference number | Nambari ya faili ya wakili | text | |
| `s11b_first_raised_date` | 11(b) When did you first raise your complaint with your advocate(s) | Ulilalamika kwa wakili mara ya kwanza lini | date | |
| `s11c_advocate_ceased` | 11(c) Have the advocates told you they will no longer act for you? | Je, mawakili wamekuambia hawatakuwakilisha tena? | bool | |
| `s11d_last_contact_detail` | 11(d) When was the last time you were in contact with the advocate and what occurred at that time | Mara ya mwisho kuwasiliana na wakili ilikuwa lini na nini kilitokea | text | |
| `s11e_fee_note_received` | 11(e) If finalised, have you received a fee note/invoice/bill of costs? (Attach a copy if available) | Ikikamilika, je, umepokea hati ya ada/ankara/hati ya gharama? (Ambatisha nakala) | bool | |
| `s11f_written_fee_agreement` | 11(f) Did you have a written fee agreement duly executed? (Attach a copy) | Je, ulikuwa na makubaliano ya ada ya maandishi yaliyotiwa saini? (Ambatisha nakala) | bool | |
| `s11g_fee_understanding` | 11(g) If no written fee agreement, your understanding regarding payment of fees, expenses, costs | Ikiwa hakuna makubaliano ya maandishi, unavyoelewa kuhusu malipo ya ada, gharama | text | s11f = no |
| `s11h_paid_any_fee` | 11(h) Have you paid any fee to your advocate(s)? | Je, umemlipa wakili ada yoyote? | bool | |
| `s11h_i_amount_paid` | 11(h)(i) If so, how much have you paid? (Kshs) | Umelipa kiasi gani? (Kshs) | money | s11h = yes |
| `s11h_ii_receipts_issued` | 11(h)(ii) Were you issued with receipts? (Attach copies) | Je, ulipewa risiti? (Ambatisha nakala) | bool | s11h = yes |
| `s11i_court_case_for_fees` | 11(i) Has the advocate taken you to court for unpaid legal fees? | Je, wakili amekupeleka mahakamani kwa ada ambazo hazijalipwa? | enum: yes, no, unknown | |
| `s11i_proceedings_start_date` | 11(i) If yes, when did the advocate commence the legal proceedings? | Ikiwa ndiyo, wakili alianza kesi lini? | date | s11i = yes |

Printed note under 11(i), EN: "Please note, generally the ACC cannot handle a complaint if the advocate has commenced legal proceedings to recover the unpaid costs." The app records the answer and the start date and flags the officer (R23, legal-rules.md v1.5). It does not reject, block or refuse the complaint. "I do not know" is recorded as unknown with no flag.

| id | Printed label (EN) | Kiswahili (rasimu, to check) | Type | Condition |
|---|---|---|---|---|
| `s12_new_advocate` | 12 Have you instructed a new advocate in the same matter? | Je, umemweka wakili mpya katika suala hili? | bool | |
| `s12a_new_name` | 12(a) New advocate: Surname / Middle name / Other name | Jina la wakili mpya | text | s12 = yes |
| `s12b_new_firm` | 12(b) Name of the new advocate's law firm | Jina la kampuni ya wakili mpya | text | s12 = yes |
| `s12c_postal_address` | 12(c)(i) Postal address, postcode | Anwani ya posta ya wakili mpya | text | s12 = yes |
| `s12c_physical_address` | 12(c)(ii) Physical address: Building, Street, Town | Anwani ya mahali alipo | text | s12 = yes |
| `s12c_phone_office` | 12(c)(iii) Telephone: Office | Simu ya ofisini | text | s12 = yes |
| `s12c_phone_mobile` | 12(c)(iii) Telephone: Mobile | Simu ya mkononi | text | s12 = yes |
| `s12c_email` | 12(c)(iv) Email address | Barua pepe | text | s12 = yes |
| `s13_new_instructed_date` | 13 When did you instruct your new advocate(s) | Ulimweka wakili mpya lini | date | s12 = yes |
| `s14_contact_new_advocate` | 14 Can we contact your new advocate(s) to discuss your complaint? | Je, tunaweza kuwasiliana na wakili wako mpya kujadili malalamiko yako? | bool | s12 = yes |

## Section three: the kind of work

| id | Printed label (EN) | Kiswahili (rasimu, to check) | Type | Condition |
|---|---|---|---|---|
| `s15a_legal_work` | 15(a) What kind of legal work you instructed your advocate(s) to do | Aina ya kazi ya kisheria uliyomwagiza wakili | text | |
| `s15b_work_status` | 15(b) Status of the legal work done so far | Hali ya kazi iliyofanyika hadi sasa | text | |
| `s15c_suit_particulars` | 15(c) If a suit has been filed: suit number, the court, parties, stage reached (attach copies of court documents) | Ikiwa kesi imefunguliwa: nambari ya kesi, mahakama, pande zinazohusika, hatua iliyofikiwa | text | any suit in the legal work |

Note: 15(c) covers any suit in the legal work. It is not R07. R07 (the complainant's civil suit against the advocate over the same funds) is asked separately as `app_civil_suit_filed`, with its own case number and status.

## Section four: estate and road accident matters (conditional)

Asked only when the complaint concerns an estate or a road accident. Assumption: the app asks the first question of this section ("is this about an estate or a road accident?") and shows the rest only when the answer is yes. That question is an app field, not a printed one.

| id | Printed label (EN) | Kiswahili (rasimu, to check) | Type | Condition |
|---|---|---|---|---|
| `s16_deceased_name` | 16 Name of the deceased | Jina la marehemu | text | estate |
| `s17_date_of_death` | 17 Date of death | Tarehe ya kifo | date | estate |
| `s18_representatives` | 18 Name(s) and address(es) of those dealing with the deceased's affairs (executor, administrators) | Majina na anwani za wanaoshughulikia mali ya marehemu | text | estate |
| `s19_beneficiary` | 19 Are you a beneficiary of the estate? | Je, wewe ni mrithi wa mali hiyo? | bool | estate |
| `s20_other_beneficiaries` | 20 Names and addresses of other beneficiaries | Majina na anwani za warithi wengine | text | estate |
| `s21a_injured_names` | 21(a) Name(s) and address(es) of the person(s) injured or killed | Majina na anwani za waliojeruhiwa au kufariki | text | road accident |
| `s21b_insured_defendant` | 21(b) Name and address(es) of insured/defendant, if any | Jina na anwani ya aliyekatiwa bima au mshtakiwa, ikiwa ipo | text | road accident |
| `s21c_insurer` | 21(c) Name and address(es) of insurer(s) | Jina na anwani ya kampuni ya bima | text | road accident |
| `s21d_policy_number` | 21(d) Insurance policy number | Nambari ya sera ya bima | text | road accident |
| `s21e_claim_number` | 21(e) Insurance claim number | Nambari ya dai la bima | text | road accident |
| `s21f_compensation_awarded` | 21(f) Amount of compensation awarded/settlement (Kshs) | Kiasi cha fidia kilichotolewa (Kshs) | money | road accident |
| `s21g_amount_paid_to_you` | 21(g) Amount paid to you or beneficiary (Kshs) | Kiasi kilicholipwa kwako au kwa mrithi (Kshs) | money | road accident |

Printed note, EN: "Please attach copies of all relevant documents and a list of these documents." Section 21 must be answered in full and a photocopy of the police abstract attached (printed as "must be answered in full; attach photocopy of police abstract").

## Section five: the complaint

| id | Printed label (EN) | Kiswahili (rasimu, to check) | Type | Condition |
|---|---|---|---|---|
| `s22_complaint` | 22 What you are dissatisfied with and why, and/or what the advocate did wrong or failed to do | Unachoridhika nacho na kwa nini, na/au wakili alifanya nini vibaya au alishindwa kufanya nini | text | |

## Section six: setting your complaint

| id | Printed label (EN) | Kiswahili (rasimu, to check) | Type | Condition |
|---|---|---|---|---|
| `s23_documents_returned` | 23 Have my documents/file returned to me (specify which) | Nirudishiwe nyaraka/faili langu (taja zipi) | text (checked if filled) | |
| `s23_better_communication` | 23 Improve my communication with the advocate | Mawasiliano yangu na wakili yaboreshwe | checkbox | |
| `s23_better_service` | 23 Improve the service provided by the advocate | Huduma ya wakili iboreshwe | checkbox | |
| `s23_apology` | 23 Receive an apology | Nipewe msamaha | checkbox | |
| `s23_resolve_fees` | 23 Resolve my dispute about fees | Mzozo wangu kuhusu ada usuluhishwe | checkbox | |
| `s23_resolve_dispute` | 23 Resolve my dispute with the advocate | Mzozo wangu na wakili usuluhishwe | checkbox | |
| `s23_other` | 23 Other (specify) | Nyingine (taja) | text (checked if filled) | |

## Declaration

| id | Printed label (EN) | Kiswahili (rasimu, to check) | Type |
|---|---|---|---|
| (printed statement, not a field) | "I declare that the information I have provided above is true and accurate to the best of my knowledge. I understand that all information that I submit can be disclosed to the advocate." | "Natamka kwamba taarifa nilizotoa hapo juu ni za kweli na sahihi kadiri ya ufahamu wangu. Naelewa kuwa taarifa zote ninazowasilisha zinaweza kufichuliwa kwa wakili." | printed statement |
| `decl_signed` | Signed | Sahihi | bool (signed in person; the app never signs) |
| `decl_date` | Date | Tarehe | date |

## Where the form is sent

Printed footer: The Secretary, ACC, Cooperative Bank House, 20th Floor, Haile Selassie Avenue, P.O. Box 48048-00100 Nairobi. Tel +254-20-2224029, 251915. Fax 315317. acc@ag.go.ke. These are for reference only; the app's PDF does not reproduce the coat of arms and does not present itself as the official form.

## Fields the app keeps apart from the form

The plan asks for fields the form does not have. They are app fields, stored separately from the form's own JSON and never printed on the Help Form PDF:
- `app_civil_suit_filed`, `app_civil_suit_case_number`, `app_civil_suit_status` (R07, Q10): whether the complainant has filed a civil suit against the advocate over the same funds. Asked separately from 15(c), which covers any suit in the legal work. Statuses: pending, withdrawn, decided, unknown.
- `app_events_date` (R19: the date of the events, recorded, never used to flag a complaint for its age)
- `app_s7a_name`, `app_s7a_address`: asked as two questions; the form field `s7a_other_person_name_address` is their join (name, then address). Only the name is passed to the redactor as a party, so address words are never taken for names.
- `app_estate_or_accident` (opens Section 4)
- `app_out_of_scope_respondent` (R14, a suggestion an officer confirms)
- `app_respondent_type` (who the complaint is against: advocate, firm, firm_employee, judge, magistrate, court_staff, state_counsel, or unknown). Only these types, the ones screenRespondent takes. After the record is saved, screenRespondent runs on the type and its flags are stored with the case (migration 0016): set once, never changed. A judge, magistrate or court staff gets the suggested route out_of_scope_other_body (R14); the officer confirms it through the route form. The case stays "received" until then.
- `app_consent_given` (the consent screen)
- The file reference and tracking PIN are issued by `create_case` and checked by `check_tracking_pin`; the person does not type them.
- The amount claimed on the complaint and the M-Pesa evidence are not on the form; they belong to the ledger and the checklist (WP3, WP9), not to this record.

## Assumptions to confirm

1. Section 11 is asked when the complainant is or was a client (s9). The printed form does not say this; it says only "if the advocate is acting for you".
2. Section 4 is opened by an app question ("estate or road accident?"), since the printed form does not have one.
3. All Kiswahili labels are drafts and need the user's check. Several are simple translations of the printed wording, not terms the Commission uses.
4. Money on the form is in Kenya shillings; the app stores integer cents.
