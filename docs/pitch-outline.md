# Pitch outline: Docket

Ten slides, about ten minutes, with the live demo in the middle. Each slide has a title, at most three bullets, and a speaker note. Everything here is synthetic: no real complaint, person or statement is used. The live demo follows `docs/demo-script.md`.

---

## 1. Docket: from a complaint to a money trail

- A citizen reports withheld client money in Kiswahili or English, and tracks it to the end.
- The system rebuilds the money trail, the advocate answers line by line, and an officer signs off.
- Built for the Advocates Complaints Commission (ACC). Synthetic data only.

**Speaker note:** "This is a prototype we built for the Commission's withheld-funds complaints. Everything you will see uses invented people and invented statements. I'll show you one case from start to finish."

---

## 2. The problem is the backlog

- 3,433 complaints were pending on 30 September 2026, and 314 were disposed of that quarter.
- Withheld client funds made up 64.4% of new files in Q1 2025.
- The ACC recovered KSh 112.1 million for complainants in FY2025/26.

**Speaker note:** Quote the numbers as reported, with their sources: People Daily (3,433 pending, 143rd quarterly report), Business Daily (64.4%, Q1 2025), and Kenya News Agency (KSh 112.1 million). See the Sources list at the end of `docs/plan.md`. Say that the system does not change these figures; it changes how a file moves.

---

## 3. Who it is for

- **Complainant:** reports in Kiswahili, English or Sheng, and tracks the case by web, USSD or SMS, without an account.
- **Officer:** reads the evidence, checks each suggestion, and decides. The officer is the one who decides.
- **Advocate:** answers each claim line through a secure link, line by line.

**Speaker note:** Each of the three gets a screen built for their job. The complainant never needs to log in. The advocate sees only their own case, through a single-use link. The officer sees the whole file.

---

## 4. The flow, from intake to IHADR

- Intake (bilingual guided conversation) → evidence checklist (M-Pesa and bank statements) → money ledger.
- Advocate reply → officer review → draft orders → status by web, USSD and SMS → IHADR settlement tracking.
- Each step is recorded, so the file shows who did what and when.

**Speaker note:** Walk the chain once, quickly. The point is that every step leaves a record, and the money is never shown as a single number without its source line.

---

## 5. The money trail, and the officer's review

- Two sides: the money that moved (who paid whom, which way, from which statement row) and the claim lines (what is claimed, admitted, disputed or unanswered).
- Totals are worked out in whole shillings and cents, by the rules, never by a model.
- The officer ticks the statement rows that belong to the case and picks each direction. Nothing is picked for them.

**Speaker note:** Every figure links to its source row. The officer decides which rows count; the system only adds them up.

---

## 6. Live demo: one case, start to finish

- The demo is Brian's complaint: intake, statement upload, the advocate's reply, drafts, the demo clock, and the tracker.
- Run it from `docs/demo-script.md`: five minutes, with a recorded backup for each step that can fail.
- The USSD channel is tested in code; it has not yet been run against Africa's Talking here.

**Speaker note:** Follow the demo script step by step. If a step fails, show the recording and move on. Check the demo case on the web tracker at most five times in 15 minutes, rehearsals included: every check counts.

---

## 7. AI with a human in the loop

- The model suggests a route and cites the text it relied on. The system flags what needs a look. The statement parser marks a balance inconsistent: a code check, not the model.
- The model never decides: it does not compute amounts, set deadlines, change a case's status, reject a complaint, or decide an advocate's verification.
- An officer accepts, edits or overrides each suggestion, with a reason, and every suggestion is stored whether or not it is accepted.

**Speaker note:** The words on screen are "suggestion", "flag" and "inconsistent". Say that plainly. The model is a reader, not a judge.

---

## 8. Privacy: personal details are masked before the model

- Personal details (ID numbers, phone numbers, names) are masked by rules before any model call, and the model receives the text only after that masking. The masking misses some details: it finds 91.3% on a test set it was never tuned on, and names are what it misses.
- Access is limited by role, and uploaded statements sit in private storage behind signed links.
- All data in the prototype is synthetic. A banner says so on every page.

**Speaker note:** Masking is the first step of every model call, and it is tested against labelled examples (see slide 9). Say plainly that some personal details still get through the masking, and that closing that gap is the next step. Say what is not yet done too: a hosted privacy review is still to come.

---

## 9. Results

- Redaction, on an independent set never used for tuning: recall 91.3% (n = 286, 95% interval 87.4% to 94.0%) against a 99.0% target: **missed**. Precision 88.1% (n = 302) against 90.0%: **missed**.
- Checklist: recall 100.0% (n = 96, 95% interval 96.2% to 100.0%) against 90.0%, and precision 100.0% (n = 96, same interval) against 80.0%: both met.
- Route suggestion: 30 of 40 right (75.0%, 95% interval 59.8% to 85.8%) against 80.0%: **missed**. Seven of the ten misses were failed model calls.

**Speaker note:** The redaction number is from a set made by a separate generator and never tuned on; the checklist and route numbers are from the dev split. Say the misses first, before anyone asks. Source: `eval/REPORT.md`.

---

## 10. What is next

- Redaction recall: better name detection to close the gap to the 99.0% target, measured on a fresh independent set.
- Route suggestions: more repeats and a larger test set, and find why some model calls fail.
- Replace the mock advocate register with a live verification source.

**Speaker note:** End on the gap. Say what needs to happen before the system is used on a real file, and who it needs to be checked by.
