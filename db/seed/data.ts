// Made-up people and cases for the demo (docs/plan.md, "Demo personas"). SYNTHETIC DATA ONLY.
// "Mfano" and "kielelezo" both mean "example": no firm here is a real one.

/** Fixed ids, so a rebuilt database keeps the same logins and links. */
const id = (n: number) => `d0c00000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export interface DemoPerson {
  id: string; email: string; fullName: string;
  role: 'complainant' | 'officer' | 'senior_officer' | 'commissioner' | 'admin';
  language: 'en' | 'sw';
}

export const PEOPLE = {
  achieng: { id: id(1), email: 'achieng@docket.example', fullName: 'Officer Achieng', role: 'officer', language: 'en' },
  kamau: { id: id(2), email: 'kamau@docket.example', fullName: 'Senior Officer Kamau', role: 'senior_officer', language: 'en' },
  commissioner: { id: id(3), email: 'commissioner@docket.example', fullName: 'Demo Commissioner', role: 'commissioner', language: 'en' },
  admin: { id: id(4), email: 'admin@docket.example', fullName: 'Demo Admin', role: 'admin', language: 'en' },
  wanjiku: { id: id(5), email: 'wanjiku@docket.example', fullName: 'Mama Wanjiku Njeri', role: 'complainant', language: 'sw' },
  brian: { id: id(6), email: 'brian@docket.example', fullName: 'Brian Otieno', role: 'complainant', language: 'sw' },
  odhiambo: { id: id(7), email: 'odhiambo@docket.example', fullName: 'Mr Odhiambo', role: 'complainant', language: 'en' },
} as const satisfies Record<string, DemoPerson>;

/** The language each complainant speaks; `language` above is the one we write to them in. */
export const COMPLAINANTS = [
  { id: id(105), person: PEOPLE.wanjiku, speaks: 'sw' },
  { id: id(106), person: PEOPLE.brian, speaks: 'sheng' },
  { id: id(107), person: PEOPLE.odhiambo, speaks: 'en' },
] as const;
export const BRIAN_COMPLAINANT_ID = id(106);

/** Verified by Officer Achieng against the mock register. WP14 adds the rest of the register. */
export const ADVOCATES = {
  mfano: { id: id(201), fullName: 'Wakili Mfano', admissionNo: 'DEMO/0001', firm: 'Mfano & Co. Advocates' },
  kielelezo: { id: id(202), fullName: 'Wakili Kielelezo', admissionNo: 'DEMO/0002', firm: 'Kielelezo & Co. Advocates' },
} as const;

/** The dates used by the signed-off rule tests (web/lib/rules/rules.test.ts). */
export const HOLIDAYS = [
  { date: '2026-12-12', name: 'Jamhuri Day' },
  { date: '2026-12-25', name: 'Christmas Day' },
  { date: '2026-12-26', name: 'Boxing Day' },
  { date: '2027-01-01', name: "New Year's Day" },
  { date: '2027-06-01', name: 'Madaraka Day' },
] as const;

/** Brian's deposit: KSh 45,000. */
export const BRIAN_DEPOSIT_CENTS = 4_500_000;
