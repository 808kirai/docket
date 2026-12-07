import { expect, it } from "vitest";
import { redact } from "./redact";

// A second clean pool, written after the first and not looked at while tuning. Ordinary text only.
const CLEAN2 = [
  "dear sir, kindly find attached the copy of the agreement and the receipt for the deposit.",
  "hi team, the meeting has moved to thursday at ten. please bring the file and the receipts.",
  "sawa, nitakutumia picha ya risiti kesho asubuhi ukiwa umeamka.",
  "poa sana, tutaonana saa tisa kwa ofisi ya tume karibu na stendi.",
  "mambo, nimeona ujumbe wako. ile form bado haijajazwa, subiri kidogo.",
  "the commission acknowledges receipt of your letter and will respond within the period set by law.",
  "the hearing was adjourned to a date to be fixed, and the parties were told to file their submissions.",
  "please confirm whether the plot in kitengela was sold before or after the agreement was signed.",
  "i have attached the bank statement for january, february and march, which shows the transfers.",
  "they told us the form has to be signed in front of a commissioner for oaths and stamped.",
  "nilimwambia wakili kwamba sitalipa ada mpaka nipate hesabu kamili ya gharama zote.",
  "huduma hii ni bure kwa wananchi wote, na unaweza kuwasilisha malalamiko yako mtandaoni.",
  "the fee note was dated the fifth of may and the advocate asked for payment within thirty days.",
  "the office will be closed on monday for the holiday, and the portal will remain open.",
  "msee, si unajua mambo ya ofisi, kila kitu kinachelewa, lakini tutapata majibu hivi karibuni.",
  "we are happy to help. Please keep your reference number safe and quote it in every message.",
  "the sum of ksh 45,000 was paid on 3 march and the receipt number is attached to this form.",
  "section 53 says the commission may receive complaints from any person about an advocate.",
  "tell the registry to send the notice again, the first one never reached the postal address.",
  "with the documents in hand we can now ask the commission to make a decision on the surrender.",
  "jina la faili ni complaint_march.pdf na linaonyesha risiti tatu za malipo kutoka benki.",
  "sistaa anasema form imekataliwa kwa sababu ya sahihi, hivyo tujaribu tena wiki ijayo.",
  "the advocate wrote on the tenth to say that the matter was still under review by the firm.",
  "from my side the money has been paid in full, so please close the file if nothing else is needed.",
];

it("clean pool 2", () => {
  const touched = CLEAN2.filter((t) => redact(t).text !== t);
  if (process.env.CLEAN === "1") console.log(`clean2 touched ${touched.length}/${CLEAN2.length}\n` + touched.map((t) => `  ${t}\n  -> ${redact(t).text}`).join("\n"));
  // Allow one slip, so a single odd sentence does not fail the build; more than that is a regression.
  expect(touched.length).toBeLessThanOrEqual(1);
});
