# Demo script: about five minutes, from the live site

Synthetic data only: every name, number and file here is made up.

Live site: https://docket-puce-three.vercel.app

Steps marked **Coming (no PR yet)** are not wired on main. Everything else is on main and runs on the live site. If a step's screen differs on the day, say what you see and move on.

## Before you start

1. **Open the live site a few minutes early.** The document service runs on Render's free plan, which sleeps after a quiet spell. The first request after that is slow. Open the home page and wait for it to load before you start talking.
2. **Demo logins are given privately.** They are not in this repository, and they are never shown on screen. Do not write them into any file.
3. **Brian's file reference and PIN are given privately with the logins.** The seed prints them for the rehearsal database.
4. **Do not rehearse wrong PINs on Brian's case.** Five wrong tries lock that case for 15 minutes. See step 12.
5. Keep the recorded backup video open in a second window (see the fallbacks at the end).
6. Find the links before the room does. From the home page: "Make a complaint" goes to `/intake`, "Check your case" goes to `/track`, and "Staff sign-in" is the button under the language switch at the top right, which goes to `/staff/sign-in`. In Kiswahili, the same pages are under `/sw/`.

## Words to use

- Say **suggestion** for anything the system proposes. The officer decides.
- Say **flag** for a warning the system raises, such as a missing document.
- Say **inconsistent** when a statement's own balances do not agree.
- Do not say "rejected by AI", "fake", "fraud" or "verified authentic". The system does not reject complaints and does not judge people.

## The steps

### 1. Open on the home page (0:15)

- **Persona:** me, the presenter.
- **Click path:** the live site home page.
- **Say:** "This prototype is for the Advocates Complaints Commission. It runs on made-up data. It suggests, and officers decide."
- **Expect:** the home page with "Make a complaint" and "Check your case", and "Staff sign-in" under the language switch. The made-up-data notice is on every page.
- **If it fails:** go straight to step 2, and say the page is loading slowly.

### 2. Brian makes a complaint (0:35)

- **Persona:** Brian Otieno, who speaks Sheng and says an advocate kept his deposit.
- **Click path:** "Make a complaint" (or `/sw/intake` in Kiswahili). Show the first page. Do not save a second complaint. Then sign in as an officer at "Staff sign-in", open the "Case queue" link, and open Brian's case from its file reference.
- **Say:** "Brian filed in Sheng. Before he saves, every answer is read back to him. The checklist shows which documents are present and which are missing. Missing is a flag, not a refusal."
- **Expect:** on the intake page, the read-back heading "Check before you go on". On the case, the checklist lines read "Present" or "Missing". The seed holds Brian's deposit of KSh 45,000 as a ledger line.
- **Check in rehearsal:** where the checklist shows on the saved case. If it is not on the case page, show it on the intake page instead.
- **If it fails:** say the checklist is shown at intake, and show the intake page only.

### 3. Check the advocate (0:15)

- **Persona:** Officer Achieng.
- **Click path:** on Brian's case, the panel "Check the advocate".
- **Say:** "The register lookup shows what it finds. An officer confirms it. Nothing changes until they do."
- **Expect:** the register status line, and "An officer confirms the result. Nothing changes until then." If the register finds no match, the page says the person is not found on the register and does not say they are not an advocate.
- **If it fails:** read the sentence on the panel aloud and move on.

### 4. The statement, and the money trail (0:30)

- **Persona:** Officer Achieng.
- **Click path:** on Brian's case, the "Statement upload" section. Upload a synthetic statement PDF (from `eval/generators`). Then "Review the statement": tick the rows that belong to the case, pick a direction for each, and select "Save the ticked rows".
- **Say:** "The system reads the statement and checks its balances. If a balance does not agree, the statement is flagged as inconsistent. The officer ticks the rows that belong to the case. Nothing is picked for them."
- **Expect:** either "No break found in the balances." or "Flag: the balances are inconsistent somewhere in this statement...", then "Statement on file: N rows saved." After saving the rows, "N movements saved for this case." The money trail below shows the claim lines and the money that moved, and each figure links to its statement row.
- **If it fails:** show the flag text from the rehearsal recording, and move on.

### 5. The advocate's reply link (0:15) -- Coming (no PR yet)

- **Persona:** the advocate, Mfano & Co. Advocates. This is an invented firm; check that no real advocate or firm has this name before the demo.
- **Click path:** the reply page is live at `/respond/<token>` (Kiswahili: `/sw/respond/<token>`). The officer screen does not send the link yet: the code that issues it exists in `web/lib/advocate-link/link.ts`, but nothing calls it.
- **Say:** "The advocate answers each payment line: admit it in full, admit part, or dispute it, with a reason."
- **Expect:** the reply page shows the link states it gives, for example "This link does not exist. Check that you copied the whole link." Do not show a working reply until the officer screen sends links.
- **If it fails:** show the unknown-link page, and say the reply step is the next piece.

### 6. Drafts and four eyes (0:30)

- **Persona:** Officer Achieng drafts, Senior Officer Kamau approves.
- **Click path:** on Brian's case, the "Drafts" section. Achieng chooses a draft kind and saves it, then selects "Approve". Kamau signs in, opens the same case, and selects "Approve".
- **Say:** "Achieng drafts. Kamau approves. The same officer cannot approve twice. An order is not issued until a second, different officer has approved it."
- **Expect:** one approval after Achieng, then two after Kamau. The database refuses a second approval by the same officer.
- **Check in rehearsal:** the seed gives Brian's case no drafts, and "Surrender order" needs admitted money, which the reply step does not supply yet. Use "Call for an answer". If that draft is refused on the day, use "Summary for the complainant".
- **If it fails:** show the draft list, and say the approval rule in one sentence.

### 7. Route to IHADR, and the settlement (0:45)

- **Persona:** Officer Achieng sets the route. Senior Officer Kamau is not needed for this step.
- **Click path:**
  1. On Brian's case, the "Route decision" form. Choose "Section 53(5): IHADR", the reconciliation route (R04), give a reason, and submit.
  2. The "Settlement" panel. Open "Settlement agreed". Write the terms of the agreement. For each instalment, enter the amount in whole shillings and the last day to pay. Select "Save the settlement and track it".
  3. When an instalment is paid, select "Confirm payment received" for that instalment.
- **Say:** "The officer chooses the route. The system only suggested it. The officer enters each agreed amount. The system works none out, and it does not change the status by itself."
- **Expect:** "The settlement is saved and the case is being tracked." The status reads "In settlement (IHADR)", then "Settlement being tracked". Each instalment shows its last day to pay. After confirmation, that instalment shows as confirmed.
- **Check in rehearsal:** the route is allowed only from a status that allows IHADR. If the route is refused on Brian's case, open a seeded settlement case instead: rebuild with `DASHBOARD_DATA=1 make seed`, which includes a case in settlement and a reopened case.
- **If it fails:** show the settlement panel on the seeded case, and say the form saves the same way.

### 8. The demo clock, and the reopened case (0:30)

- **Persona:** Officer Achieng.
- **Click path:** the "Demo clock" panel on the case page. Enter the number of days that takes the next unpaid instalment past its last day to pay (the rehearsal sets this number), then select "Move the clock on".
- **Say:** "Time is moved forward for the demo only. Every move is written to the audit log. The system does not decide what happens next. The officer does."
- **Expect:** "The demo clock has moved forward." The unpaid instalment is missed, so the case reads "Reopened", with the notice "An instalment was not paid by its due date. The case is reopened for review. The officer decides the next step."
- **If it fails:** show the audit log lines for the earlier moves, and say what the skip would show.

### 9. Mr Odhiambo: a complaint against a magistrate (0:30)

- **Persona:** Mr Odhiambo, who speaks English and complains about a magistrate.
- **Click path:** "Make a complaint" (`/intake`). In "Who is this complaint against?", choose "A magistrate". Save. Note the file reference and PIN. Then sign in as an officer and open the case.
- **Say:** "The complaint still gets a file reference. The system suggests where it goes: the Judicial Service Commission and the Office of the Judiciary Ombudsman. The officer confirms."
- **Expect:** after saving, "Your complaint is saved", with the file reference and PIN. On the case, the panel "Respondent screening (a suggestion)" says the complaint is outside the Commission's remit and lists the two bodies. It also says the officer confirms.
- **If it fails:** the screen for the saved complaint is in the recorded video. Say the save step went through in rehearsal.

### 10. The staff links, and the senior officer's dashboard (0:20)

- **Persona:** Officer Achieng, then Senior Officer Kamau.
- **Click path:** the staff bar shows "Case queue" for an officer. A senior officer also sees "Dashboard". On any case page, "Back to the queue" is at the top. Sign in as Kamau and select "Dashboard".
- **Say:** "Officers work the queue. Senior officers and the Commissioner also see the dashboard, which counts cases by status."
- **Expect:** the title "Commission dashboard: cases by status", with a count for each status.
- **Overdue counts:** the `dashboard_overdue` view exists on main (#90), but no page reads it yet. Do not show an overdue section. If asked, say the view exists and is not shown yet.
- **If it fails:** sign in as an officer, to show that "Dashboard" is not in the staff bar for that role.

### 11. Ask for a suggestion (0:20)

- **Persona:** Officer Achieng.
- **Click path:** on a case page, the "Suggestions for the officer" section. Select "Ask for a suggestion".
- **Say:** "The assistant suggests a route, with the text it relied on. It is a suggestion only. The status does not change, and I decide with the route form."
- **Expect:** "The suggestion is stored below." Then the suggestion, labelled "Suggestion", with "The Commission decides. This is a suggestion only."
- **Other results:** "No suggestion could be stored. Try again later, or decide without one." means the assistant did not answer. "The model's suggestion could not be checked against the source text, so no suggestion is shown. The officer decides." means the check failed. Say which one you see, and decide without a suggestion.
- **Check in rehearsal:** the live site needs the legal text folder set for the assistant (`MANDATE_CORPUS_DIR`). Without it, the button shows the first failure message above.

### 12. Brian checks his case: the web tracker, then USSD (0:25)

- **Persona:** Brian, on a phone, with the file reference and PIN given privately.
- **Click path, web:** "Check your case" (`/track`, or `/sw/track` in Kiswahili). Enter the file reference (`ACC/YYYY/NNNNNN`) and the six-digit tracking PIN, then select "Check".
- **Click path, USSD:** the Africa's Talking simulator, dialling the sandbox code (`AT_USSD_CODE`). Choose "1. Check my case", then enter the file reference and PIN.
- **Say:** "The same status shows on the web tracker, on USSD and on SMS. Brian does not need an account."
- **Expect, web:** "Status" and "Next step", in the case's language, with the same status as the case page.
- **Expect, USSD:** "Welcome to ACC / 1. Check my case", then "Case <reference>: <status>".
- **Lockout: do not rehearse wrong PINs on Brian's case.** Five wrong tries lock that case for 15 minutes. A wrong PIN and a locked case both show the same refusal on the web: "We could not find a case with those details, or too many attempts were made. Check the reference and PIN, or try again later." USSD shows "Too many attempts. Please try again later." when locked. To rehearse a wrong PIN, use a different case reference, or wait 15 minutes.
- **If it fails:** check the sandbox is set up for USSD. Show the recorded video, and say the USSD channel is tested in code but not yet run against Africa's Talking here.

### Close (0:10)

- **Say:** "The system suggests. Officers decide, and every change is in the audit log. Money is kept in whole shillings and cents."

**Timing:** the steps add to about six minutes. If the room runs short, cut step 5 (the reply link) and step 11 (the suggestion). Do not cut steps 2, 7 or 8.

## Legal points used

Only what is in [docs/legal-rules.md](legal-rules.md). If a legal point is not there, do not make it in the demo.

- Step 2, and in general: complaints are received and given a file reference (R01). Nothing is refused by the system.
- Step 3: the register check is confirmed by an officer (R15 and G1).
- Step 4: the officer ticks the rows, and nothing is picked for them.
- Step 6: an order to surrender funds has no Court-registration block (R07).
- Step 7: the IHADR route is the reconciliation route (R04).
- Step 9: a complaint against a magistrate or a judge is suggested for the Judicial Service Commission and the Office of the Judiciary Ombudsman, and the officer confirms (R14).
- Throughout: the AI only suggests (G1).

## Fallbacks for the whole demo

- The recorded backup video has every step that is on main. Keep it open.
- If the live site is down, show this script and the rehearsal recording. Do not improvise a live fix on stage.
- If an external service is down (Africa's Talking, the language model, or the document service on Render), say so in one sentence and move on.
