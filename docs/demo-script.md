# Demo script: about six minutes, from the live site

Synthetic data only: every name, number and file here is made up.

Live site: https://docket-puce-three.vercel.app

Brian's steps follow the order of the end-to-end spec for his demo (`e2e/specs/brian.spec.ts`): the demo clock passes his answer period, the advocate replies late, the officer routes the case to IHADR, the settlement is saved, the first payment is confirmed, and the clock skips past the second instalment. Do not reorder those steps.

Every step is on main and runs on the live site. If a step's screen differs on the day, say what you see and move on.

## Before you start

1. **Seed for the day you will present.** Run `DASHBOARD_DATA=1 make seed DEMO_DATE=<the weekday you present or record>`. `DASHBOARD_DATA=1` adds the dashboard cases, which steps 11 and 12 need. The seed defaults to 10 December 2026, and with that date Brian is already overdue from 15 December, so step 5 shows nothing new. Re-seed after every rehearsal, so Brian's case starts again from the same place.
2. **Wake the services two minutes before step 4.** The document service runs on Render's free plan, which sleeps after a quiet spell. Open the home page, then open the document service's `/health` page (the address is `DOCSVC_URL`), and wait until it answers.
3. **Demo logins are given privately.** They are not in this repository, and they are never shown on screen. Do not write them into any file.
4. **Brian's file reference and PIN are given privately with the logins.** The seed prints them for the rehearsal database. The advocate's reply link is made on the officer screen in step 5.
5. **Do not run the AI eval on a demo or recording day.** The eval and the live site share the same Gemini quota, and step 12 needs it.
6. **Brian's case is used once, in order.** The clock skips and the reply change it. Re-seed before the next run.
7. **Check Brian's case on the web tracker at most five times in 15 minutes, rehearsals included.** Every check counts, right PIN or wrong. After five, the tracker says "Too many tries. Wait a few minutes and try again." See step 13.
8. Keep the recorded backup video open in a second window (see the fallbacks at the end).
9. Find the links before the room does. From the home page: "Make a complaint" goes to `/intake`, "Check your case" goes to `/track`, and "Staff sign-in" is the button next to the language switch at the top right (on a phone it sits under the site name), which goes to `/staff/sign-in`. In Kiswahili, the same pages are under `/sw/`.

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
- **Expect:** the home page with "Make a complaint" and "Check your case", and "Staff sign-in" next to the language switch. The made-up-data notice is on every page.
- **If it fails:** go straight to step 2, and say the page is loading slowly.

### 2. Brian makes a complaint (0:35)

- **Persona:** Brian Otieno, who speaks Sheng and says an advocate kept his deposit.
- **Click path:** "Make a complaint" (or `/sw/intake` in Kiswahili). Show the first page. Do not save a second complaint. Then sign in as an officer at "Staff sign-in". Sign-in lands on the case queue. Open Brian's case from its file reference.
- **Say:** "Brian filed in Sheng. Before he saves, every answer is read back to him. The evidence panel lists what is missing from the checklist, and a missing item is a flag, not a refusal."
- **Expect:** on the intake page, the read-back heading "Check before you go on". On the case, the "Evidence" panel, with "Missing:" lines for any checklist items not yet provided. Where nothing is missing, it says "Nothing is missing from the checklist for this complaint." The seed holds Brian's deposit of KSh 45,000 as a ledger line.
- **If it fails:** show the read-back heading on the intake page and say the evidence panel lists what is missing.

### 3. Check the advocate (0:15)

- **Persona:** Officer Achieng.
- **Click path:** on Brian's case, the panel "Advocate verification". Use "Look the advocate up" only if asked.
- **Say:** "The register lookup shows what it finds. An officer confirms it. Nothing changes until they do."
- **Expect:** Brian's advocate is already "Confirmed by an officer" in the seed, and the panel shows the Roll and practising status recorded for them. For a new lookup, the panel says "An officer confirms the result" and shows any candidates, or "Nobody with that name or number is in the register." when nothing matches. It does not say the person is not an advocate.
- **If it fails:** read the confirmation line on the panel aloud and move on.

### 4. The statement, and the money trail (0:30)

- **Persona:** Officer Achieng.
- **Before the step:** make the synthetic statement PDF from the repository root, with `docsvc/.venv/Scripts/python eval/generators/generate.py --out eval/data/statements`, and choose one of the PDFs it writes.
- **Click path:** on Brian's case, the "Statement upload" section. Upload the PDF. Then the review table: tick the rows that belong to the case, pick a direction for each, and select "Save the ticked rows". The money trail is below, once the rows are saved.
- **Say:** "The system reads the statement and checks its balances. If a balance does not agree, the statement is flagged as inconsistent. The officer ticks the rows that belong to the case. Nothing is picked for them."
- **Expect:** either "No break found in the balances." or "Flag: the balances are inconsistent somewhere in this statement...", then "Statement on file: N rows saved." After saving the rows, "N movements saved for this case." The money trail shows the claim lines and the money that moved, and each figure links to its statement row.
- **If it fails:** show the flag text from the rehearsal recording, and move on.

### 5. The reply link, then the clock passes Brian's answer period (0:30)

- **Persona:** Officer Achieng.
- **Click path:**
  1. On Brian's case, the "Advocate's reply link" section. Select "Make the reply link", then copy the link from "Reply link (shown once)". Keep it for step 6.
  2. The "Demo clock" panel, near the bottom of the page. Choose 15 from the "Days to move forward" dropdown, then select "Move the clock on".
- **Order matters:** make the link first. The button shows only while the status is "Waiting for the advocate's response". Once the clock passes the last day, the case can turn overdue and the button is gone. The link expires by real time, not the demo clock, so it still works after the skip.
- **Say:** "The officer makes a private link and sends it to the advocate. It works for one reply. Time is moved forward for the demo only, and every move is written to the audit log. Brian's answer period has passed, so the advocate's reply will be a late one."
- **Expect:** "The reply link is ready. It is shown once." Then "The demo clock has moved forward."
- **If it fails:** show the audit log lines for the earlier moves, and say what the skip would show.

### 6. The advocate replies late (0:30)

- **Persona:** the advocate, Wakili Kielelezo of Kielelezo & Co. Advocates, the advocate in the seed. This is an invented firm; check that no real advocate or firm has this name before the demo.
- **Click path:** open the link copied in step 5 in a private window, as the advocate. The page is at `/respond/<token>`. The advocate admits each payment line in full and selects "Send my reply".
- **Say:** "The advocate answers each payment line: admit it in full, admit part, or dispute it, with a reason. The last day has passed, so the reply is marked late, and it is still received."
- **Expect:** "The last day has passed. Your reply will still be received and will be marked late." Then "Your reply has been received. The Commission will review it." Back on Brian's case, the status reads "The advocate has responded".
- **If it fails:** if the link was lost, it cannot be shown again. If the case is still waiting for the advocate, make a new one. Otherwise show the reply step in the recorded video and move on.

### 7. The officer routes the case to IHADR (0:20)

- **Persona:** Officer Achieng.
- **Click path:** on Brian's case, select "Start the money review". The status reads "Money under review". Then, in the "Route decision" form, choose "Section 53(5): IHADR", give a reason, and submit.
- **Say:** "The officer chooses the route. The system only suggested it, and the officer decides. Reconciliation, under R04, is the route for this."
- **Expect:** the status reads "IHADR (settlement)".
- **If it fails:** IHADR can be chosen only once the money is under review. If the route is refused, check that the status reads "Money under review" first.

### 8. The settlement, and the first payment (0:40)

- **Persona:** Officer Achieng.
- **Click path:**
  1. The "Settlement" panel. Find the "Settlement agreed" section. Write the terms of the agreement. For each instalment, enter the amount in whole shillings and the last day to pay. Two instalments of KSh 15,000 each. Select "Save the settlement and track it".
  2. Select "Confirm payment received" for the first instalment.
- **Say:** "The officer enters each agreed amount. The system works none out, and it does not change the status by itself. Once a payment is confirmed, it cannot be changed."
- **Expect:** "The settlement is saved and the case is being tracked." The status reads "Settlement being tracked". The first instalment shows as confirmed.
- **If it fails:** show the settlement panel on a seeded settlement case (`DASHBOARD_DATA=1 make seed`), and say the form saves the same way.

### 9. The second instalment is missed, and the case reopens (0:30)

- **Persona:** Officer Achieng.
- **Click path:** the "Demo clock" panel on Brian's case. Move the clock on in steps, until it is past the second instalment's last day to pay and the grace days (the rehearsal sets the number of days, and each step is one of 1, 3, 15 or 30).
- **Say:** "The second instalment was not paid. The clock is moved for the demo only, and the system opens the case for review. The officer decides the next step."
- **Expect:** the status reads "Reopened", with the notice "An instalment was not paid by its due date. The case is reopened for review. The officer decides the next step."
- **If it fails:** show the audit log lines for the moves, and say what the skip would show.

### 10. Mr Odhiambo: a complaint against a magistrate (0:30)

- **Persona:** Mr Odhiambo, who speaks English and complains about a magistrate.
- **Click path:** the full intake will not fit in this time. Show the saved screen from the recording, not a live intake. If there is time, start "Make a complaint" (`/intake`) and choose "A magistrate" in "Who is this complaint against?".
- **Say:** "The complaint still gets a file reference. The system suggests where it goes: the Judicial Service Commission and the Office of the Judiciary Ombudsman. The officer confirms."
- **Expect:** after saving, "Your complaint is saved", with the file reference and PIN. On the case, the panel "Respondent screening (a suggestion)" says the complaint is outside the Commission's remit and lists the two bodies. It also says the officer confirms.
- **If it fails:** the screen for the saved complaint is in the recorded video. Say the save step went through in rehearsal.

### 11. The staff links, and the senior officer's dashboard (0:20)

- **Persona:** Officer Achieng, then Senior Officer Kamau.
- **Click path:** the staff bar shows "Case queue" for an officer. A senior officer also sees "Dashboard". On any case page, "Back to the queue" is at the top. To switch officers: select "Sign out" in the staff bar, then sign in as Kamau at "Staff sign-in". Sign-in lands on the case queue; select "Dashboard". Sign out first: while someone is signed in, the sign-in page sends them on to their own page.
- **Say:** "Officers work the queue. Senior officers and the Commissioner also see the dashboard, which counts cases by status."
- **Expect:** the title "Commission dashboard: cases by status", with a count for each status.
- **Overdue counts:** the `dashboard_overdue` view exists on main (#90), but no page reads it yet. Do not show an overdue section. If asked, say the view exists and is not shown yet.
- **If it fails:** sign in as an officer, to show that "Dashboard" is not in the staff bar for that role.

### 12. Ask for a suggestion (0:20)

- **Persona:** Senior Officer Kamau, still signed in from step 11. Any officer can ask.
- **Where the button shows:** "Ask for a suggestion" shows only while a route can still be chosen. From "Waiting for the advocate's response" onwards, the page says "No route can be chosen from this status, so no suggestion is offered." So it does not show on Brian's case.
- **Click path, model suggestion:** from the case queue, open ACC/2026/000038 (seeded with `DASHBOARD_DATA=1`, status "Preliminary enquiry"). Use this case: the other seeded cases at "Received" or "Preliminary enquiry" do not work for a model suggestion. In "Suggestions for the officer", select "Ask for a suggestion". The case already has a seeded suggestion; the new one replaces it on screen. This calls the model, so it needs the live Gemini settings (`LLM_PROVIDER`, `GEMINI_API_KEY`, `GEMINI_MODEL`) and quota left for the day.
- **Mr Odhiambo's case:** do not ask for a suggestion there. The rules have already answered: his case shows it in "Respondent screening (a suggestion)" (step 10). The model is not asked.
- **Say:** "The assistant suggests a route, and shows its reasons, the text it quotes, the facts it says are missing, and how confident it is. It is a suggestion only. The status does not change, and I decide with the route form."
- **Expect:** "The suggestion is stored below." Then the newest suggestion only, labelled "Suggestion", with "Reasons given for this suggestion", "Text it quotes", "Facts it says are missing" and "Confidence". Older suggestions stay on the record but are not shown.
- **Other results:** "No suggestion could be stored. Try again later, or decide without one." means the assistant did not answer. "The model's suggestion could not be checked against the source text, so no suggestion is shown. The officer decides." means the check failed. Say which one you see, and decide without a suggestion.

### 13. Brian checks his case: the web tracker, then USSD (0:25)

- **Persona:** Brian, on a phone, with the file reference and PIN given privately.
- **Click path, web:** "Check your case" (`/track`, or `/sw/track` in Kiswahili). Enter the file reference (`ACC/YYYY/NNNNNN`) and the six-digit tracking PIN, then select "Check".
- **Click path, USSD:** the Africa's Talking simulator, dialling the sandbox code (`AT_USSD_CODE`). Choose "1. Check my case", then enter the file reference and PIN.
- **Say:** "The same status shows on the web tracker, on USSD and on SMS. Brian does not need an account."
- **Expect, web:** "Status" and "Next step", with the same status as the case page. The Kiswahili page has a Kiswahili form, but the answer for Brian's Sheng case comes back in English; see the known gaps.
- **Expect, USSD:** "Welcome to ACC / 1. Check my case", then "Case <reference>: <status>".
- **Limit: check Brian's case on the web tracker at most five times in 15 minutes, rehearsals included.** Every web check counts, right PIN or wrong; after five the tracker says "Too many tries. Wait a few minutes and try again." A wrong PIN shows "We could not find a case with those details, or too many attempts were made. Check the reference and PIN, or try again later." On USSD only wrong tries count, and five lock the case: "Too many attempts. Please try again later." To rehearse, use a different case reference, or wait 15 minutes.
- **If it fails:** check the sandbox is set up for USSD. Show the recorded video, and say the USSD channel is tested in code but not yet run against Africa's Talking here.

### Optional: drafts and four eyes

Not in the end-to-end run for Brian. Use it only if time allows, and check it in rehearsal first.

- **Persona:** Officer Achieng drafts, Senior Officer Kamau approves.
- **Click path:** on a case, the "Drafts" section. Achieng chooses a draft kind and saves it, then selects "Approve". Kamau signs in, opens the same case, and selects "Approve".
- **Say:** "Achieng drafts. Kamau approves. The same officer cannot approve twice. An order is not issued until a second, different officer has approved it."
- **Expect:** one approval after Achieng, then two after Kamau. The database refuses a second approval by the same officer.

### Close (0:10)

- **Say:** "The system suggests. Officers decide, and every change is in the audit log. Money is kept in whole shillings and cents."

**Timing:** the steps, including the close, add to 5 minutes 50 seconds, so the title says six minutes. If the room runs short, cut step 12 (the suggestion), step 10 (Mr Odhiambo) and the optional drafts. Do not cut steps 5 to 9: they are Brian's story, in order.

## Known gaps for now

These are known and will not be fixed on the day. Say so if they come up.

- **Step 13, `/sw/track`:** the Kiswahili tracker page has a Kiswahili form, but the answer for Brian's Sheng case comes back in English. The database maps any case language other than Kiswahili to English. A fix may follow in a separate PR.

## Legal points used

Only what is in [docs/legal-rules.md](legal-rules.md). If a legal point is not there, do not make it in the demo.

- Step 2, and in general: complaints are received and given a file reference (R01). Nothing is refused by the system.
- Step 3: the advocate's place on the Roll is confirmed by an officer (R15 and G1).
- Step 4: the officer ticks the rows, and nothing is picked for them.
- Step 6: the answer period is set by the officer in working days (R03). The late-reply notice is a product message, not a rule.
- Step 7: the IHADR route is the reconciliation route (R04).
- Step 10: a complaint against a magistrate or a judge is suggested for the Judicial Service Commission and the Office of the Judiciary Ombudsman, and the officer confirms (R14).
- If asked about costs suits: when the complainant answers yes to "Has the advocate taken you to court for unpaid fees?", the respondent screening shows a flag that the advocate has started proceedings to recover unpaid costs. The complaint is still received, and the officer decides what follows (R23, R01).
- Throughout: the AI only suggests (G1).

## Fallbacks for the whole demo

- The recorded backup video has every step that is on main. Keep it open.
- If the live site is down, show this script and the rehearsal recording. Do not improvise a live fix on stage.
- If an external service is down (Africa's Talking, the language model, or the document service on Render), say so in one sentence and move on.
