# Legal rules — ACC Withheld-Funds CMS

Status: Signed off 2026-11-29; R15 clarified 2026-11-30; R15, R03, R09 updated 2026-12-01; R03 updated 2026-12-02; R23 added 2026-12-02; R03 and R09 updated 2026-12-14. Version: 2026-12-14-v1.6
Primary source: Advocates Act Cap. 16, s.53 as consolidated 26 Apr 2024
(Kenya Law). Quotes were checked against the Rev. 2017 text; no amendment to
s.53 since then was found (Q6). Not legal advice.

## How to read this file
- Each rule: ID, source, what the law says (short quote or paraphrase),
  system behaviour, parameters, tests.
- "STATUTE" = from an Act. "ACC POLICY" = from the ACC website.
  "APP DEFAULT" = our own choice, NOT law. Label it that way in the UI too.
- If a case is not covered here, the system flags it for an officer.
  It never guesses.
- Money is integer cents (KES). KES 100,000 = 10_000_000 cents.

## Global rules

### G1 — AI never decides (DPA 2019 s.35; ODPC AI Guidance Note, July 2026)
AI output is a suggestion. Every route, rejection, redirect, order,
deadline change and verification result needs a named officer action.
Tests: T-R02-*

### G2 — No invented law; product settings live elsewhere
LEGAL values (time limits, caps, section numbers, legal tests) may appear
in code only if they are in this file, with a citation, and in
web/lib/rules/constants.ts.
PRODUCT settings (reminder timing, link expiry, job frequency, retries,
UI timeouts) live only in web/lib/config/app-settings.ts. They are labelled
APP SETTING, never cite a section, and are never shown to users as legal
requirements. Exception: R03's default response window stays in
constants.ts with statutory: false, because R03 refers to it.
A value may not appear in both files.

## Intake and jurisdiction

### R01 — Every complaint is received (STATUTE s.53(4))
The Commission has a duty to "receive and consider" complaints by any person
about any advocate, firm of advocates, or any member or employee thereof.
System: every submission creates a case with a file reference and a
tracking PIN, including ones flagged out of scope. No auto-rejection.
Tests: T-R01-*

### R23 — Advocate has sued for unpaid costs (ACC POLICY; ACC Help Form, question 11(i))
The Help Form says that generally the ACC cannot handle a complaint if the
advocate has started legal proceedings to recover unpaid costs.
System: if the complainant says the advocate has sued them for unpaid fees,
record the answer and the date the proceedings started, and flag
R23_COSTS_SUIT for the officer. The complaint is still received (R01) and
nothing is rejected automatically. "I do not know" is recorded as unknown,
with no flag. An officer decides what follows.
Tests: T-R23-*

### R18 — Who may complain (ACC POLICY)
The complainant, or someone acting for them with an authorisation letter.
System: if acting_for_other = true, the checklist requires
"authorisation_letter".
Tests: T-R18-*

### R19 — No lodging time limit (Q1)
No time limit was found in s.53, the Structure and Procedure Rules
(L.N. 213/2003) or the ACC procedure page. Whether the Limitation of Actions
Act applies is unknown (Q1).
System: never block or flag a complaint for its age. Record the date of the
events (events_date) and show the officer how old the matter is. The officer
decides.

### R14 — Out-of-scope respondents (ACC POLICY; Office of the Attorney-General Act s.9(5)(d))
The ACC does not handle complaints against State Counsel, court staff,
judges or magistrates.
System: suggest a redirect and still create the case (R01). An officer
confirms. Suggested bodies:
- judge, magistrate, court staff -> Judicial Service Commission;
  Office of the Judiciary Ombudsman
- State Counsel -> Office of the Attorney-General (Solicitor-General),
  SUGGESTED (no public channel documented); if a prosecutor -> ODPP (Q2).
  The Solicitor-General is responsible for the discipline of State Counsel
  (Office of the Attorney-General Act s.9(5)(d)). screenRespondent returns
  only the Attorney-General's office; the UI shows the Office of the Director
  of Public Prosecutions (PROSECUTOR_REDIRECTS) as a second option, "If this
  is a prosecutor". The officer confirms which applies.
Tests: T-R14-*

### R15 — Person not on the Roll (STATUTE s.9, s.31, s.34)
Only someone admitted, on the Roll and holding a practising certificate in
force is qualified to act as an advocate (s.9). An unqualified person acting
as an advocate commits an offence (s.31).
System:
- Respondent verified as on the Roll -> in scope. If the practising
  certificate is not current -> in scope + flag R15_NO_CURRENT_PC. If the
  certificate has not been checked yet -> in scope + flag
  R15_VERIFICATION_PENDING.
- A register status of "inactive", for an advocate on the Roll, means the
  practising certificate is not current for the practising year (1 January to
  31 December) -> in scope + flag R15_NO_CURRENT_PC. An officer's explicit
  answer that the certificate is current takes precedence.
- Recorded as type advocate, not on the Roll, but linked to a firm as a
  member or employee -> in scope (s.53(4) covers members and employees) +
  flag R15_NOT_ON_ROLL.
- Not on the Roll and not linked to a firm -> flag R15_NOT_ON_ROLL and
  suggest a redirect to the National Police Service and the Law Society of
  Kenya; officer confirms.
- Recorded as type firm or firm_employee (s.53(4)) -> in scope, no flags,
  whether or not they are on the Roll. This applies only to those two
  recorded types: being linked to a firm isn't enough on its own.
- Not verified yet -> officer review + flag R15_VERIFICATION_PENDING.
Tests: T-R15-*

## Routes (s.53(4) and (5))

### R02 — The routes; only an officer sets one (STATUTE s.53(4); G1)
- 53_4_a: reject, no substance
- 53_4_b: refer to the Disciplinary Tribunal (the Act's s.53 text says
  "Disciplinary Committee"; s.57 now establishes the Disciplinary Tribunal)
- 53_4_cd: "there is substance in the complaint but that it does not
  constitute a disciplinary offence" -> notify the advocate and require an
  answer, then investigate (summon witnesses, require documents, examine on
  oath) and make an order
- 53_4_e: facts "do not disclose a disciplinary offence with which the
  Disciplinary Committee can properly deal" -> advise the complainant to
  go to court
- 53_5_ihadr: reconciliation (R04)
- out_of_scope_other_body (R14), redirect_not_advocate (R15)
System: a route decision is valid only if actor.type = officer with an id.
Routes a, b, e and both redirects also need a written reason
(at least 10 characters).
Each route leads to one status: see ROUTE_TARGET_STATUS and
ROUTE_ALLOWED_FROM in constants.ts.
Calling for an answer (53_4_cd) can be chosen at preliminary enquiry, or from
IHADR when an early reconciliation fails. Either way it starts a new answer
period (R03). Nothing in s.53 rules out asking for an answer after
reconciliation fails, and no source says either way.
Tests: T-R02-*

### R03 — Advocate's answer period (STATUTE s.53(4)(c) and (d))
The answer is due within "such reasonable period as shall be specified by
the Commission". The Act gives NO fixed number of days.
System: the officer sets the period in each notice, in working days.
Saturdays, Sundays and public holidays are skipped, and the day the notice is
served doesn't count. answerDeadline() works out the last day, and the notice
states it.
The answer period starts (the notice is "served") when the officer chooses route 53_4_cd.
DEFAULT_ADVOCATE_RESPONSE_DAYS = 10 working days is an APP DEFAULT, shown as
"default — officer may change". Never label it statutory.
Public holidays come from the public_holidays table, including Sunday
substitute days and holidays announced in the Gazette. When a holiday is added
after a notice is served, the deadline is worked out again: it can only move
later, and the advocate is told the new date.
For R03 and R09, a holiday is added when it is announced: the date of its
Gazette notice, not the date it is entered in the system.
- Announced on or before the deadline's last day (the last day included): it
  counts, whenever it is entered.
- Announced after the last day: it does not move the deadline, whether or not
  the case is already marked overdue.
- Fixed and substitute holidays (kind fixed or substitute) always count. A
  gazetted holiday with no announcement date goes to an officer to check;
  nothing moves automatically.
- If the case is already marked overdue when a holiday that counts is entered,
  the last day is corrected and the advocate is told. The status stays overdue,
  with a note for the officer. No status move is added.
This differs from the fee-note period (R09), which the Act fixes at 14 days
from the date of the order, so R09 stays in calendar days.
When the period expires with no answer, s.53(4)(d) says the Commission
"shall proceed to investigate the matter". System: the case moves
awaiting_advocate -> overdue -> escalated -> ledger_review, and the officer
is shown "investigate under s.53(4)(d)" as the next step. Silence never
becomes an admission (R07, Q4).
An answer that arrives after the case has moved past overdue is stored,
marked late and shown to the officer. The status does not change, and no
amount or ledger line changes until an officer reviews it.
Tests: T-R03-*

### R04 — Reconciliation (STATUTE s.53(5))
In cases that do not appear "to the Commission" to be "of a serious or
aggravated nature", the Commission shall promote reconciliation and amicable
settlement. The Act does not define "serious or aggravated" (Q3); it is the
Commission's own judgement.
System: suggestIhadr() is an APP HEURISTIC, not the legal test. It suggests
IHADR only if: no allegation of dishonesty, admitted amount > 0, and no prior
complaints against the advocate. The officer decides. UI text: "Suggestion;
the Commission decides whether a matter is serious or aggravated."
Tests: T-R04-*

## Money powers

### R05 — Compensation cap (STATUTE s.53(6))
Where the complainant has suffered loss or damage from the advocate's
conduct, the Commission may award compensation or reimbursement "not
exceeding one hundred thousand shillings".
System: COMPENSATION_CAP_CENTS = 10_000_000, applied PER COMPLAINT (Q9a,
stricter reading): awardable = min(requested, cap - alreadyAwarded).
Compensation may sit alongside a 6B surrender order (Q9b) but must not
repeat the surrendered amount; an officer checks.
alreadyAwarded = the sum of earlier approved s.53(6) awards on the same
complaint (approved compensation_rec drafts). Awardable is never below 0.
If no loss is shown -> 0 + R05_NO_LOSS_SHOWN. If capped -> R05_CAPPED.
The cap applies ONLY to s.53(6) compensation, NOT to s.53(6B) surrender.
Tests: T-R05-*

### R06 — Registration of compensation orders (STATUTE s.53(6A); Q7)
"An order made under subsection (6) shall be registered with the Court" and
is then enforceable like a Court order. s.53(6A) covers subsection (6)
orders only.
System: compensation orders (s.53(6)) carry a "For registration with the
High Court under s.53(6A)" block. Surrender orders (s.53(6B)) do NOT (R07).

### R07 — Surrender of undisputed funds or property (STATUTE s.53(6B))
Where the matter relates to surrender of funds or property by an advocate to
a client, the Commission may order surrender of "all refunds or property
which the advocate does not dispute". Proviso: not where the complainant
"has filed a civil suit against the advocate" over the same funds or
property.
System:
- amount = sum of ADMITTED PARTS: the whole line if status = admitted, the
  admittedCents part if status = partly_admitted. Nothing else counts.
- The part an advocate does not admit is disputed. If the reason is
  fees_claimed, suggest a s.53(6D) fee-note order (officer decides).
- claimed, disputed and unanswered lines are EXCLUDED. Silence is not
  "not disputing" (Q4): the statutory next step after silence is
  investigation under s.53(4)(d) (R03), and any surrender order then rests on
  what the investigation establishes and the officer records.
- blocked if civil_suit_filed = true -> R07_CIVIL_SUIT_BAR. The proviso says
  "has filed", so a pending, withdrawn or decided suit all count (Q10,
  literal reading). Record the suit status for the officer.
- blocked if the matter is not surrender of funds/property -> R07_NOT_SURRENDER_MATTER
- blocked if amount = 0 -> R07_NOTHING_UNDISPUTED
- NO cap (R05 does not apply)
- 6B drafts carry NO Court-registration block (s.53(6A) covers only
  subsection (6) orders, Q7); they cite s.77 (non-compliance is an offence).
  Order text: "Failure to comply with this order without good and lawful
  excuse is an offence under section 77 of the Advocates Act and may lead to
  proceedings under section 60."
Tests: T-R07-*

### R08 — Review (STATUTE s.53(6C))
An advocate who has not appealed under s.62 may apply to the Disciplinary
Tribunal for review of the order.
System: every order letter states this.

### R09 — Fee note (STATUTE s.53(6D); Cap. 2 s.57)
The Commission may order a detailed fee note for taxation. If it is not
produced within 14 days of the order, the Commission may assess the fee.
System: FEE_NOTE_DAYS = 14, counted "from the date of such order" (Q8),
not from service or receipt. Record served_at for information only.
"The date of the order" is the date the case moves to order_issued.
- Day counting (Cap. 2 s.57(a)): exclude the order day. deadline = order
  date + 14 calendar days.
- If the deadline falls on an excluded day (Sunday, public holiday, and
  Saturday while SATURDAY_IS_EXCLUDED = true), move it to the next day that
  is not excluded (Cap. 2 s.57(b)).
- Saturday: s.57(b) names Sunday, public holidays and "all official
  non-working days". Whether Saturday is one is unknown (Q5).
  SATURDAY_IS_EXCLUDED = true gives the later deadline, so the Commission
  never acts a day early. Keep it configurable.
- Public holidays come from a config list, never hard-coded in logic.
- When a public holiday that counts under R03 falls on the last day, the
  deadline is worked out again. It can only move later, and the advocate and
  the officer are told the new date. A holiday announced after the last day
  does not move it.
- After the deadline: SUGGEST "Commission may assess the fee". An officer
  decides.
- A deadline date is a Nairobi calendar date. It expires at the END of that
  day: 00:00 EAT on the next day (21:00 UTC on the deadline date). The hour
  is an APP DECISION (no statute sets it); the day count is Cap. 2 s.57.
- Overdue means now >= expiry. The demo clock offset is added to "now".
Tests: T-R09-*

### R10 — Accounts investigation (STATUTE s.53(6E))
The Commission may investigate an advocate's accounts and order books and
documents produced.
System: suggest a 6E inquiry when lines are disputed with no evidence, or
when R16 fires. Suggestion only.

### R16 — Client account hint (Advocates (Accounts) Rules, r.2)
A "client account" is a bank account in the advocate's name with "client"
or "trust" in its title.
System: clientAccountHint(name) = true when the receiving account name has
no whole word client, clients or trust (case-insensitive). Shown as "worth
checking", NEVER as a finding of wrongdoing.
Tests: T-R16-*

### R11 — Warrant and enforcement (STATUTE s.53(7); s.77; Q7)
The Commission may issue a warrant to levy "any sum ordered to be paid by
virtue of this section", by distress and sale. Whether this reaches a
s.53(6B) order for surrender of funds or property is not settled by the
text (Q7).
System: for an unpaid order, show the officer the options as suggestions:
a warrant under s.53(7) (if applicable), or a referral under s.77 / s.60.
Mark them "enforcement route to be confirmed". No automation.

### R12 — Appeal (STATUTE s.53(8))
Any party aggrieved may appeal to the High Court, whose decision is final.
System: every decision and order letter states this.

### R13 — Quarterly report (STATUTE s.53(9))
The Commission publishes a quarterly report on complaints.
System: the dashboard can export quarter totals.

### R17 — Tribunal powers, information only (STATUTE s.60(4))
If misconduct is proved, the Tribunal may order (among other things) a fine
of up to KES 1,000,000 or compensation of up to KES 5,000,000.
System: whenever compensation is capped under R05, including when earlier
awards on the same complaint have used up the cap, show the officer that a
tribunal referral (R02 53_4_b), a surrender order (R07) or court (53_4_e)
may fit better. Information only.
Tests: T-R17-*

### R22 — Rules version on orders and decisions (Q6)
System: every order draft footer shows RULES_VERSION and
STATUTE_TEXT_VERSION ("s.53 as consolidated 26 Apr 2024"). Every route
decision and every order also records the RULES_VERSION it was made under.
RULES_VERSION in constants.ts always equals the Version above (tested), and a
release build fails while this file is marked DRAFT.
Risk: the draft Advocates Complaints Commission Bill 2022 would replace s.53
with a standalone Act. No sign it was enacted (Q6). Re-check before any real
deployment.

## Contested areas — no hard rule

### R20 — Fraud or forgery allegations
Whether these belong with the ACC or the DCI is publicly disputed (Senate
committee session, April 2025).
System: no automatic routing. Show the officer both options.

## Case status machine

### R21 — Allowed status moves (APP DESIGN, enforced in the DB)
See TRANSITIONS in constants.ts. Any other move is refused. Terminal states:
redirected_out_of_scope, rejected_no_substance, advised_to_court,
referred_tribunal, closed_recovered.
Route moves are a subset of status moves (test T-R02-7).
Tests: T-R21-*

## Open questions (researched 29 Nov 2026; answers and defaults below)
Answers below come from research on 29 Nov 2026. Every "still open" item
keeps the safe default and must be checked before any real deployment.

Q1 Any time limit for lodging an ACC complaint?
   Answered in part. None in s.53, L.N. 213/2003 or the ACC procedure page.
   Still open: does the Limitation of Actions Act apply? Read Ex parte Mpuko
   Nahason Mwiti [2015] KEHC 4147 (a Tribunal case; holding unknown). If it
   says limitation applies, add a rule then. -> R19
Q2 Where should complaints about State Counsel be redirected?
   Answered in part. Discipline sits with the Solicitor-General in the
   Office of the Attorney-General (OAG Act s.9(5)(d), s.20B(c), s.24(3)).
   Prosecutors: ODPP. Still open: the exact public channel; the OAG Act sets
   no public complaint procedure. -> R14
Q3 What does the ACC treat as "serious or aggravated"?
   Still open. Not defined in the Act, on the State Law Office ACC page or in
   the draft ACC Bill 2022. A 2025 Parliament annex hints that serious matters
   go to the Tribunal (fragment only). -> R04 stays an app heuristic.
Q4 Does an advocate's silence count as "not disputing" under s.53(6B)?
   Design answered: no. s.53(4)(d) makes investigation the next step after
   silence. Legal point still open: no judgment on s.53(6B) found. -> R03, R07
Q5 Is Saturday an excluded day under Cap. 2 s.57(b)?
   Still open. Keep SATURDAY_IS_EXCLUDED = true. It rarely matters: a 14-day
   deadline lands on a Saturday only if the order is dated on a Saturday.
   -> R09
Q6 Any amendment to s.53 since the Rev. 2017 text?
   Answered, medium confidence. None found; the 2023–2025 Advocates
   (Amendment) Bills target other sections. -> R22
Q7 Do s.53(6B) orders need Court registration like s.53(6A) orders?
   Answered on registration: no, s.53(6A) covers subsection (6) orders only.
   Still open: how a 6B order is enforced (whether s.53(7) reaches it).
   -> R06, R07, R11
Q8 Does the 14-day fee-note period run from the order or from service?
   Answered (statute text): from the date of the order. The s.53(6D) proviso
   says "within 14 days from the date of such order". Record served_at for
   information only; late service doesn't move the date. -> R09
Q9a Is the KES 100,000 cap per complaint or per order?
   Still open: neither the text nor any judgment found settles it. The build
   applies it per complaint, the stricter reading. -> R05
Q9b Can compensation sit alongside a 6B surrender order?
   Partly answered: the text doesn't forbid it; ACC practice unknown. Allowed,
   kept separate; it must not repeat the surrendered money. -> R05
Q10 Does a withdrawn or decided civil suit still block 6B?
   Still open. The proviso says "has filed"; read literally, any filed suit
   blocks. Record the suit's case number and status. -> R07

## Sources
- Advocates Act Cap. 16: Kenya Law consolidation 26 Apr 2024
  (https://new.kenyalaw.org/akn/ke/act/1989/18/eng@2024-04-26); Rev. 2017 PDF
  (https://policyvault.africa/wp-content/uploads/policy/KEN264.pdf); LSK copy
  (https://lsk.or.ke/wp-content/uploads/2023/11/AdvocatesAct_Cap16-1.pdf)
- s.53 second reading (Sheriaplex):
  https://www.sheriaplex.com/kenya-acts/5693-section-53-establishment-of-complaints-commission
- ACC complaints procedure: https://www.acc.go.ke/complaints-procedure
- Advocates (Accounts) Rules, L.N. 137/1966:
  https://www.judy.legal/legislation/akn/ke/act/ln/1966/137
- Advocates (Complaints Commission) (Structure and Procedure) Rules,
  L.N. 213/2003: https://new.kenyalaw.org/akn/ke/act/ln/2003/213/eng@2022-12-31
- Interpretation and General Provisions Act Cap. 2, s.57 (Rev. 2020):
  https://policyvault.africa/wp-content/uploads/policy/KEN907.pdf;
  Wesonga v Musalimwa [2026] KEHC 736:
  https://new.kenyalaw.org/akn/ke/judgment/kehc/2026/736/eng@2026-01-30
- Office of the Attorney-General Act (as at 26 Apr 2024):
  https://new.kenyalaw.org/akn/ke/act/2012/49/eng%402024-04-26/source
- Judicial Service Commission FAQ: https://jsc.go.ke/faq/
- ODPP complaints: https://odpp.go.ke/?p=40
- Draft Advocates Complaints Commission Bill 2022:
  https://statelaw.go.ke/wp-content/uploads/2022/05/Advocates-Complaints-Commission-Draft-Bill-2022.pdf

## Changes
- v1.6 (2026-12-14): R03 says when the answer period starts: when the officer
  chooses route 53_4_cd. R09 says what "the date of the order" is: the date the
  case moves to order_issued.
- v1.5 (2026-12-02): new R23. When the advocate has sued for unpaid costs, the
  officer is flagged and the complaint is still received.
- v1.4 (2026-12-02): R03 says what happens to an answer that arrives after
  the case has moved past overdue.
- v1.3 (2026-12-01): R03 and R09 now say what a public holiday does to an
  existing deadline, depending on when it was announced.
- v1.2 (2026-12-01): R15 now says what a register status of "inactive" means
  for an advocate on the Roll. Before, it stayed R15_VERIFICATION_PENDING
  until an officer answered. The complaint is in scope either way.
- v1.1 (2026-11-30): R15 wording clarified. The no-flags line applies only
  to respondents recorded as type firm or firm_employee. The v1 text also
  named members and employees, which contradicted the R15_NOT_ON_ROLL line.
  No change in behaviour.
- v1 (2026-11-29): signed off. R02: calling for an answer is also allowed from
  IHADR and starts a new answer period. R03: the answer period counts working
  days, with a default of 10. R22: every route decision and order records the
  rules version. All 15 golden scenarios agreed.
- draft.2, WP20 (2026-11-29): R15 now states the R15_NOT_ON_ROLL flag on the
  police/LSK redirect, that firms and their members or employees are in
  scope with no flags, and that an advocate on the Roll with an unchecked
  certificate is in scope with R15_VERIFICATION_PENDING. R17 applies
  whenever compensation is capped, including by earlier awards. Matches
  golden scenarios LS-07, LS-08 and LS-15.
- draft.2, round 2 (2026-11-29): G2 split into legal values (here and
  constants.ts) and product settings (web/lib/config/app-settings.ts).
  R07 counts admitted parts (partly_admitted lines); money trail with four
  directions (netHeldCents). R02/R21 route-to-status mapping
  (ROUTE_TARGET_STATUS, ROUTE_ALLOWED_FROM, statusForRoute) and five new
  status moves. R09 deadline expires at 00:00 Nairobi after the last day
  (deadlineExpiresAt, isOverdue, NAIROBI_UTC_OFFSET_HOURS). Golden scenarios
  LS-03 to LS-15 added; unsigned scenarios are skipped, with a release gate.
- draft.2 (2026-11-29): applied the answers to Q1–Q10. Changed R03, R04,
  R05, R06, R07, R09, R11, R14, R19; added R22. Constants: RULES_VERSION,
  STATE_COUNSEL_REDIRECTS, new PROSECUTOR_REDIRECTS and STATUTE_TEXT_VERSION.
  Types: CompensationInput.alreadyAwardedCents. Tests: T-R14-2 now expects the
  Attorney-General's office; new T-R05-4b, T-R05-5, T-R05-6 and a
  per-complaint cap property, T-R17-1, and a ledger-total overflow test.
- draft (2026-11-29): first version.
