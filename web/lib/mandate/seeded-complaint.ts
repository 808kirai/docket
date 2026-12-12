// The made-up help forms the demo seed stores (db/seed): without a complaint text there is nothing to suggest from. They
// live here, not in the seed, so the test that checks them against the form's rules runs in the web package. Invented
// facts only, and no number of any kind. Written in English, because the suggestion looks up legal text by its words.

/** Brian's story (db/seed/data.ts): a deposit his advocate still holds, and no answer when he asks. */
export const BRIAN_FORM: Readonly<Record<string, string>> = {
  s1_1a_first_name: 'Brian',
  s1_1a_surname: 'Otieno',
  s8_advocate_surname: 'Kielelezo',
  s15a_legal_work: 'buying a plot',
  s22_complaint:
    'I paid my advocate a deposit for buying a plot. The purchase has not happened and the advocate still holds my money. ' +
    'I have asked for the money and for an account several times and have had no answer.',
};

/** The other seeded cases. No names, so it fits any of their advocates and complainants. */
export const DASHBOARD_FORM: Readonly<Record<string, string>> = {
  s15a_legal_work: 'a property sale',
  s22_complaint:
    'My advocate received money on my behalf and has not paid it to me or given an account of it. ' +
    'I have asked for it and have had no answer.',
};
