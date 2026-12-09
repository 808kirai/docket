# Demo script: five minutes, one complaint each

Draft for rehearsal. Synthetic data only: every name, number and file here is made up.

Target: about five minutes, spoken in English. Steps marked **Coming (#NN)** are in open pull requests and are not on main yet. Do not show them as working until they merge. A step marked **Coming (no PR yet)** is not wired on main at all.

## Before you start

1. Seed the demo database with `make seed`. It defaults to 10 December 2026. Pick a Monday to Friday date if you change it; the seed refuses the dates that break the demo clock.
2. The seed prints Brian's file reference, his PIN and the last day he can be answered by. Write these down before you go on stage. Do not print the seeded logins or `DEMO_USER_PASSWORD`.
3. Check the web app is up (`make dev-web`) and that `DEMO_MODE=true` is set, or the demo clock is hidden.
4. Have the recorded backup video open in a second window (see the fallback notes).

## Words to use

- Say **suggestion** for anything the system proposes. The officer decides.
- Say **flag** for a warning the system raises, such as a missing document.
- Say **inconsistent** when a statement's own balances do not agree.
- Do not say "rejected by AI", "fake", "fraud" or "verified authentic". The system does not reject complaints and does not judge people.

## The five minutes

### 1. Open (0:15)

- **Persona:** me, the presenter.
- **Click path:** the home page, `/`.
- **Say:** "This prototype is for the Advocates Complaints Commission. It runs on made-up data. It suggests, and officers decide."
- **Expect:** the home page, with the made-up-data notice.
- **If it fails:** go straight to step 2. Say the page is loading slowly and continue.

### 2. Brian's complaint: the intake and the checklist (0:40)

- **Persona:** Brian Otieno, who speaks Sheng and complains that an advocate kept his deposit. His case is already saved: file reference and PIN from the seed printout.
- **Click path:** open `/sw/intake` to show the first page in Kiswahili. Do not save a second complaint. Then sign in as an officer at `/staff/sign-in`, open the queue at `/staff/queue`, and open Brian's case from its file reference.
- **Say:** "Brian filed in Sheng. Before Brian saves, every answer is read back. The checklist shows which documents are present and which are missing. Missing is a flag, not a refusal."
- **Expect:** the checklist lines read "Present" or "Missing" (`checklist.present`, `checklist.missing`). The seed holds Brian's deposit of KSh 45,000 as a ledger line.
- **Check in rehearsal:** where the checklist shows on the saved case. If it is not on the case page, show it on the intake page instead.
- **If it fails:** say the checklist is shown at intake, and show the intake page only.

### 3. Check the advocate (0:25)

- **Persona:** Officer Achieng.
- **Click path:** on Brian's case, the panel titled "Check the advocate".
- **Say:** "The register lookup shows what it finds. An officer confirms it. Nothing changes until they do."
- **Expect:** the register status line, and the sentence "An officer confirms the result. Nothing changes until then." If the register finds no match, the page says so and does not say the person is not an advocate.
- **If it fails:** read the sentence on the panel aloud and move on.

### 4. Statements: the upload, and the money trail (0:20)

- **Persona:** Officer Achieng.
- **Click path:** on Brian's case, the "Statement upload" section. Upload a synthetic statement PDF (from `eval/generators`).
- **Say:** "The system reads the statement and checks its balances. If a balance does not agree, the statement is flagged as inconsistent, and the officer checks the rows the reader marked."
- **Expect:** either "No break found in the balances." or "Flag: the balances are inconsistent somewhere in this statement...". Then "Statement on file: N rows saved."
- **Coming (#111):** the money trail, in draft. Until #111 merges, say: "The money trail is the next step. Brian's deposit is in the record already." Do not show it.
- **If it fails:** show the flag text from the rehearsal recording, and move on.

### 5. The advocate's reply link (0:20)

- **Persona:** the advocate, Mfano & Co. Advocates (an invented firm; check that no real advocate or firm has this name before the demo).
- **Click path:** the link the officer sends from the case, opened at `/respond/<token>` (English) or `/sw/respond/<token>` (Kiswahili).
- **Say:** "The advocate answers each payment line: admit it in full, admit part, or dispute it, with a reason."
- **Expect:** **Coming (no PR yet).** The officer screen does not send the link on main: the code that issues it exists in `web/lib/advocate-link/link.ts`, but nothing calls it. Until that is wired, show the link states that the page does give: "This link does not exist. Check that you copied the whole link." (`respond.state.unknown`).
- **If it fails:** show the unknown-link page, and say the reply screen is in the next step.

### 6. Drafts and four eyes (0:40)

- **Persona:** Officer Achieng drafts, Senior Officer Kamau approves.
- **Click path:** on Brian's case, the Drafts section. Achieng chooses a draft kind and saves it. Achieng selects Approve. Then Kamau signs in, opens the same case, and selects Approve.
- **Say:** "Achieng drafts. Kamau approves. The same officer cannot approve twice. An order is not issued until a second, different officer has approved it."
- **Expect:** the draft shows one approval after Achieng, then two after Kamau. The database refuses a second approval by the same officer.
- **Check in rehearsal:** the seed gives Brian's case no drafts, and "Surrender order" needs admitted money, which the reply link does not supply yet. Use "Call for an answer". If that draft is refused on the day, use "Summary for the complainant".
- **If it fails:** show the draft list and say the approval rule in one sentence.

### 7. The demo clock (0:25)

- **Persona:** Officer Achieng.
- **Click path:** the "Demo clock" panel on the case page. Enter 15 and select "Move the clock on".
- **Say:** "Time is moved forward for the demo only. Every move is written to the audit log."
- **Expect:** "The demo clock has moved forward." Brian's answer period has passed, so Brian's advocate deadline shows as overdue. On USSD the same case reads "The advocate response is overdue" (`channel.status.overdue`).
- **If it fails:** show the audit log lines for the earlier moves, if any, and say what the skip would show.

### 8. Mr Odhiambo: a complaint against a magistrate (0:40)

- **Persona:** Mr Odhiambo, who speaks English and complains about a magistrate.
- **Click path:** `/intake`. In "Who is this complaint against?", choose "A magistrate". Save. Note the file reference and PIN. Then sign in as an officer and open the case.
- **Say:** "The complaint still gets a file reference. The system suggests where it goes: the Judicial Service Commission and the Office of the Judiciary Ombudsman. The officer confirms."
- **Expect:** after saving, "Your complaint is saved" with the file reference and PIN. On the case, the panel "Respondent screening (a suggestion)" says the complaint is outside the Commission's remit, and lists the two bodies. It also says "The officer confirms."
- **If it fails:** the screen for the saved complaint is in the recorded video. Say the save step went through in rehearsal.

### 9. The senior officer's dashboard (0:20)

- **Persona:** Senior Officer Kamau.
- **Click path:** sign in at `/staff/sign-in`, then open `/staff/dashboard`. Select the CSV download.
- **Say:** "The dashboard counts cases by status. The export is logged."
- **Expect:** the title "Commission dashboard: cases by status", a table with a count for each status, and an open or closed column.
- **Overdue counts:** the `dashboard_overdue` view exists on main (#90), but no page reads it yet. Do not show an overdue section on the page. If asked, say the view exists and is not shown yet.
- **If it fails:** sign in as a role that may not open the dashboard, to show the refusal: "Only senior officers and the Commissioner can open this dashboard."

### 10. Brian checks his case: the web tracker, then USSD (0:25)

- **Persona:** Brian, on a phone, with the file reference and PIN from the seed printout.
- **Click path, web:** `/sw/track` (Kiswahili) or `/track` (English). Enter the file reference (`ACC/YYYY/NNNNNN`) and the six-digit tracking PIN, then select "Check".
- **Click path, USSD:** the Africa's Talking simulator, dialling the sandbox code (`AT_USSD_CODE`). Choose "1. Check my case", then enter the file reference and PIN.
- **Say:** "The same status shows on the web tracker, on USSD and on SMS. Brian does not need an account."
- **Expect, web:** the page shows "Status" and "Next step", in the case's language, with the same status as the case page.
- **Expect, USSD:** "Welcome to ACC / 1. Check my case", then "Case <reference>: <status>".
- **Lockout: do not rehearse wrong PINs on Brian's case.** Five wrong tries lock that case for 15 minutes. A wrong PIN and a locked case both show the same refusal: "We could not find a case with those details, or too many attempts were made. Check the reference and PIN, or try again later." USSD shows "Too many attempts. Please try again later." when locked. To rehearse a wrong PIN, use a different case reference, or wait 15 minutes.
- **If it fails:** check the sandbox is set up for USSD, and the web tracker is on the same deployment. Show the recorded video, and say the USSD channel is tested in code but not yet run against Africa's Talking here.

### Close (0:10)

- **Say:** "The system suggests. Officers decide, and every change is in the audit log. Money is kept in whole shillings and cents."

## Legal points used

Only what is in [docs/legal-rules.md](legal-rules.md). If a legal point is not there, do not make it in the demo.

- Step 2, and in general: complaints are received and given a file reference (R01). Nothing is refused by the system.
- Step 3: the register check is confirmed by an officer (R15 and G1).
- Step 6: the order to surrender funds has no Court-registration block (R07).
- Step 8: a complaint against a magistrate or a judge is suggested for the Judicial Service Commission and the Office of the Judiciary Ombudsman, and the officer confirms (R14).
- Throughout: the AI only suggests (G1).

## Fallbacks for the whole demo

- The recorded backup video has every step that is on main. Keep it open.
- If the web app is down, show this script and the rehearsal recording. Do not improvise a live fix on stage.
- If an external service is down (Africa's Talking, the language model), say so in one sentence and move on. The system is built to keep working without them for the screens shown above.
