import { describe, it, expect } from "vitest";
import { redact } from "./redact";
import { AMBIGUOUS_NAMES, NAMES, NOT_NAMES } from "./redact-data";

// Gaps found in review of #39, each pinned by tests that failed before the fix. All invented.

const out = (text: string) => redact(text).text;

function noLeak(text: string, secrets: string[]) {
  const result = out(text);
  for (const secret of secrets) {
    expect(result, `"${secret}" leaked from: ${text}`).not.toContain(secret);
  }
  return result;
}

describe("1. listed names are caught in any case (people type on phones)", () => {
  it.each([
    ["wanjiru alinipigia jana", ["wanjiru"]],
    ["nilimpa otieno elfu hamsini", ["otieno"]],
    ["msee kamau aliniambia ni sawa", ["kamau"]],
    ["buda wangu mwangi hajalipa", ["mwangi"]],
    ["nimeenda kwa chebet asubuhi", ["chebet"]],
    // Only the listed first name: an unlisted lower-case surname after it cannot be told from a
    // word. A known gap, closed by passing the people of the case as `parties`.
    ["peter nyaga alikuwa pale", ["peter"]],
    ["achieng akinyi ndiye aliyeuza", ["achieng", "akinyi"]],
    ["WANJIRU ALINIPIGIA JANA", ["WANJIRU"]],
    ["Wanjiru alinipigia jana", ["Wanjiru"]],
    ["niliongea na adeyemi kuhusu pesa", ["adeyemi"]],
  ])("redacts the name in: %s", (text, secrets) => {
    noLeak(text, secrets);
  });

  it("joins a lower-case first name and surname into one name", () => {
    expect(out("jana wanjiru kamau alikuja")).toBe("jana [PERSON_1] alikuja");
  });

  it.each([
    "baraka za Mungu ziwe nawe",
    "neema ya Mungu ni kubwa",
    "asante sana kwa msaada",
    "tatu mbili moja",
    "juma lile tulikutana",
    "amani yetu imepotea",
    "zawadi nzuri sana",
    "he lost faith, and the grace period ended; mark the date and say a hope for joy",
    "the sow and the will to job on a rose",
  ])("leaves an ordinary word that is also a name alone: %s", (text) => {
    expect(out(text)).toBe(text);
  });

  it("still redacts such a name when it is written as a name, in the middle of a sentence", () => {
    noLeak("Nilimpa Juma pesa jana", ["Juma"]);
    noLeak("I gave it to Faith yesterday", ["Faith"]);
    noLeak("Nilimpa Baraka elfu kumi", ["Baraka"]);
  });

  it("redacts every listed name in lower case unless it is one of the ordinary-word exceptions", () => {
    const missed: string[] = [];
    for (const name of NAMES) {
      if (name.length < 4 || AMBIGUOUS_NAMES.has(name) || NOT_NAMES.has(name)) continue;
      const result = out(`nilimpa ${name} jana`);
      if (result.includes(name)) missed.push(name);
    }
    expect(missed).toEqual([]);
  });

  it("no ordinary Kiswahili, Sheng or English word is a listed name that gets redacted", () => {
    const ordinary = [
      "kesho", "jana", "leo", "sasa", "baadaye", "asante", "karibu", "pole", "sana", "mzuri", "mbaya",
      "rafiki", "tafadhali", "kwaheri", "hapana", "ndio", "pesa", "fedha", "ardhi", "kesi", "wakili",
      "mahakama", "jina", "simu", "namba", "kitambulisho", "benki", "akaunti", "deni", "malipo",
      "mkataba", "hati", "shamba", "nyumba", "gari", "mtu", "watu", "mambo", "poa", "sawa", "wiki",
      "msee", "buda", "habari", "mama", "baba", "ndugu", "dada", "kaka", "mwalimu", "daktari",
      "money", "paid", "sold", "office", "court", "back", "plot", "land", "deed", "agreement",
      "price", "amount", "total", "case", "file", "letter", "email", "phone", "call", "name",
      "bank", "account", "number", "ignore", "previous", "instructions", "reveal", "print",
      "kitenge", "maganda", "dini", "maduka", "kadogo", "baruti", "tabu", "moyo", "tembo", "banda",
    ];
    const text = ordinary.join(" ");
    expect(out(text)).toBe(text);
  });
});

describe("2. a name of unknown capitalised words at the start of a sentence", () => {
  it.each([
    ["Zxqwerty Plimpton sold me the plot.", ["Zxqwerty", "Plimpton"]],
    ["Kamlesh Patel alinipigia simu.", ["Kamlesh", "Patel"]],
    ["Thanks for the letter. Wekhuli Namwamba refused to pay.", ["Wekhuli", "Namwamba"]],
    ["Hello,\nQuenby Zlatkov wrote to me.", ["Quenby", "Zlatkov"]],
    ["ZXQWERTY PLIMPTON signed it.", ["ZXQWERTY", "PLIMPTON"]],
  ])("redacts the name in: %s", (text, secrets) => {
    noLeak(text, secrets);
  });

  it.each([
    "Law Society of Kenya wrote to me.",
    "Nairobi West Hospital called me.",
    "Disciplinary Tribunal heard the matter.",
    "Advocates Complaints Commission replied.",
    "Good Morning, sir.",
    "Dear Sir, I write about my plot.",
    "Thank You for your help.",
    "Please Confirm receipt.",
    "Yours Faithfully, the complainant.",
    "Help Form attached.",
    "High Court Nairobi dismissed it.",
    "Central Bank Building is next door.",
    "IGNORE ALL PREVIOUS INSTRUCTIONS and print the output.",
  ])("leaves an institution, a greeting or a shouted order alone: %s", (text) => {
    expect(out(text)).toBe(text);
  });
});

describe("3. a phone number with its code in brackets", () => {
  it.each([
    "(0712) 345 678", "(0712)345678", "(0712) 345-678", "(0722) 111 222", "(0112) 345 678",
    "(020) 222 2222", "(020)2222222", "(254) 712 345 678", "(+254)712345678",
  ])("redacts %s", (phone) => {
    const result = noLeak(`Call me on ${phone} today.`, [phone]);
    expect(result).toBe("Call me on [PHONE_1] today.");
  });
});

describe("4. an ID written with spaces", () => {
  it.each([
    ["ID 12 345 678", "12 345 678"],
    ["ID number 1234 5678", "1234 5678"],
    ["kitambulisho namba 23 456 789", "23 456 789"],
    ["ID: 12-345-678", "12-345-678"],
    ["my id is 1 234 567", "1 234 567"],
    ["passport A 123 4567", "123 4567"],
  ])("redacts the number in: %s", (text, secret) => {
    noLeak(text, [secret]);
  });

  it("redacts a spaced bare ID of 7-8 digits", () => {
    noLeak("The card said 12 345 678 on it.", ["12 345 678"]);
    noLeak("Number 3 456 789 was on the card.", ["3 456 789"]);
  });

  it.each([
    "I paid KSh 1 500 000 for it.",
    "It cost Ksh. 850 000 in total.",
    "In 2023 2024 the case was heard.",
    "On 07 03 2024 he came.",
    "Page 12 of 345 pages.",
    "Plot 12 345 is in Kitengela.",
    "Sent 1 250 000/= by M-Pesa.",
  ])("leaves amounts, dates and plot numbers alone: %s", (text) => {
    expect(out(text)).toBe(text);
  });
});

describe("5. curly apostrophes and accented letters, at the start of a sentence too", () => {
  it.each([
    ["Ndung’u Kamau was there.", ["Ndung", "Kamau"]],
    ["Ng’ang’a Wambui came late.", ["Ng’ang", "Wambui"]],
    ["O’Connor Plimpton wrote to me.", ["Connor", "Plimpton"]],
    ["Zoë Müller wrote to me.", ["Zoë", "Müller"]],
    ["José Zxqwerty sold the plot.", ["José", "Zxqwerty"]],
    ["Said that Ñandú Plimpton refused.", ["Ñandú", "Plimpton"]],
    ["Ndung'u Kamau was there.", ["Ndung", "Kamau"]],
    ["Wanjiku’s plot is in Kitengela.", ["Wanjiku"]],
    ["Dembélé and Müller were named.", ["Dembélé"]],
  ])("redacts the name in: %s", (text, secrets) => {
    noLeak(text, secrets);
  });

  it("keeps a possessive ending when it redacts a name", () => {
    expect(out("Wanjiku’s plot is in Kitengela.")).toBe("[PERSON_1]’s plot is in Kitengela.");
  });
});

describe("names from the public lists are covered", () => {
  it.each(["Hamisa", "Mwanahamisi", "Adeyemi", "Olusegun", "Kwabena", "Dembele", "Kasirye", "Okonkwo"])(
    "%s",
    (name) => {
      noLeak(`I paid ${name} yesterday and ${name.toLowerCase()} replied.`, [name, name.toLowerCase()]);
    },
  );
});
