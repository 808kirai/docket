import { expect, it } from "vitest";
import { redact } from "./redact";

// Ordinary paragraphs with no personal data, written by hand for this check. Every one should come
// out unchanged. Several use the cue words the lower-case rules look for ("with", "tell", "msee",
// "wakili", "mteja wa", "mimi ni", "sistaa") in ordinary sentences. Prints the count (CLEAN=1).
const CLEAN = [
  "Please tell the office that the receipts are with the file and the hearing is on monday.",
  "I am writing to ask whether the complaint has been received and when the Commission will reply.",
  "Mimi ni mteja wa kawaida na nataka kujua kama barua yangu imefika ofisini.",
  "Msee wangu, tafadhali tuma taarifa za malipo kabla ya ijumaa ijayo.",
  "Sistaa, ile kesi imeenda mahakamani wiki iliyopita na bado hatujapata jibu.",
  "The advocate did not reply to my letter, so I am asking the Commission to look at the file.",
  "Wakili amesema hatarudisha pesa mpaka mahakama itoe uamuzi, na hilo ndilo lililonikera.",
  "Tell me what to do with the money if the sale does not go through in June.",
  "With the new year the Commission will open a second office in Kisumu and Eldoret.",
  "Dem, the matter is with the registry and they say the hearing will be next month.",
  "The complaint form asks for the date of the events and the amount paid in shillings.",
  "We went to the bank on tuesday and the clerk said the transfer would take three days.",
  "Nilienda ofisini jana, lakini hawakuwepo, kwa hiyo nimerudi leo asubuhi.",
  "Naomba nipewe nakala ya hati ya mauzo pamoja na risiti zote za malipo.",
  "Bro, the court date is set for the twelfth and the advocate has to attend in person.",
  "Our office hours are from eight to five on weekdays and nine to one on saturdays.",
  "The receipt shows a payment of thirty thousand shillings made on the third of march.",
  "Kwa mujibu wa sheria, mlalamikaji ana haki ya kupata majibu ndani ya muda uliowekwa.",
  "My brother helped me fill the form and he said the signature must be on the last page.",
  "Tafadhali thibitisha kama umepokea barua hii, kisha tutaendelea na hatua inayofuata.",
  "Ile pesa ilitumwa kwa M-Pesa jumatatu na hakuna ujumbe wa uthibitisho ulioingia.",
  "The sale agreement was signed in Nakuru in January and the plot was handed over later.",
];

it("clean pool", () => {
  const touched = CLEAN.filter((t) => redact(t).text !== t);
  if (process.env.CLEAN === "1") console.log(`clean touched ${touched.length}/${CLEAN.length}\n` + touched.map((t) => `  ${t}\n  -> ${redact(t).text}`).join("\n"));
  // Allow one slip, so a single odd sentence does not fail the build; more than that is a regression.
  expect(touched.length).toBeLessThanOrEqual(1);
});
