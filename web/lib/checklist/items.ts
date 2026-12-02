// The documents a complaint can ask for, and what asks for each one. Data, not logic: the conditions
// are read by checklist.ts. Each item names its source. Two kinds of source exist:
//   'form'  a request printed on the ACC Help Form, tied to its question (docs/help-form-fields.md)
//   'app'   an item the app asks for, not printed on the form. Labelled as such, with the plan's reason.
// ASSUMPTION (all items): a person checks this list against the official form and the plan before it is
// relied on. Nothing here is a legal rule except R18, which lives in checklist.ts.
// The document types in db/migrations/0001_types.sql (document_type).
export const DOCUMENT_TYPES = ['id', 'mpesa_statement', 'bank_statement', 'letter', 'sale_agreement', 'title', 'receipt', 'authorisation_letter', 'other'] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export type Condition =
  | { kind: 'always' }
  | { kind: 'rule'; rule: 'R18' }
  | { kind: 'answer_yes'; field: string }
  | { kind: 'any_filled'; fields: string[] }
  | { kind: 'answer_filled'; field: string }
  | { kind: 'answer_equals'; field: string; value: string };

export interface ChecklistItem {
  id: string;
  /** The document type that satisfies the item. A statement may be either an M-Pesa or a bank statement. */
  accepts: DocumentType[];
  source: { kind: 'form'; ref: string } | { kind: 'app'; ref: string };
  condition: Condition;
  /** The string key in en.json and sw.json. */
  labelKey: string;
  /** A specific assumption about this item, shown to the person who checks the list. */
  assumption?: string;
}

export const CHECKLIST_ITEMS: ChecklistItem[] = [
  {
    id: 'id_document', accepts: ['id'], source: { kind: 'form', ref: '1(c)' }, condition: { kind: 'always' },
    labelKey: 'checklist.item.id_document',
    assumption: 'The form asks for the number in 1(c), not a copy. Asking for the copy is an app request made against 1(c).',
  },
  {
    id: 'authorisation_letter', accepts: ['authorisation_letter'], source: { kind: 'form', ref: '7(c)' }, condition: { kind: 'rule', rule: 'R18' },
    labelKey: 'checklist.item.authorisation_letter',
  },
  {
    id: 'correspondence', accepts: ['letter'], source: { kind: 'form', ref: '11(a)(ii)' }, condition: { kind: 'answer_yes', field: 's11a_raised_in_writing' },
    labelKey: 'checklist.item.correspondence',
  },
  {
    id: 'fee_note', accepts: ['other'], source: { kind: 'form', ref: '11(e)' }, condition: { kind: 'answer_yes', field: 's11e_fee_note_received' },
    labelKey: 'checklist.item.fee_note',
  },
  {
    id: 'fee_agreement', accepts: ['other'], source: { kind: 'form', ref: '11(f)' }, condition: { kind: 'answer_yes', field: 's11f_written_fee_agreement' },
    labelKey: 'checklist.item.fee_agreement',
  },
  {
    id: 'fee_receipts', accepts: ['receipt'], source: { kind: 'form', ref: '11(h)(ii)' }, condition: { kind: 'answer_yes', field: 's11h_paid_any_fee' },
    labelKey: 'checklist.item.fee_receipts',
  },
  {
    id: 'court_documents', accepts: ['other'], source: { kind: 'form', ref: '15(c)' }, condition: { kind: 'answer_filled', field: 's15c_suit_particulars' },
    labelKey: 'checklist.item.court_documents',
    assumption: 'Form 15(c) has no printed condition. "Filled in" stands in for "a suit was filed", which is the form\'s own description of 15(c).',
  },
  {
    id: 'police_abstract', accepts: ['other'], source: { kind: 'form', ref: '21' }, condition: { kind: 'any_filled', fields: ['s21a_injured_names', 's21b_insured_defendant', 's21c_insurer', 's21d_policy_number', 's21e_claim_number'] },
    labelKey: 'checklist.item.police_abstract',
    assumption: 'Form 21 says: if the matter relates to a road accident, answer in full and attach the police abstract. Asked when any of the 21(a) to 21(e) text answers is filled. The app question app_estate_or_accident is not used here.',
  },
  {
    id: 'statement', accepts: ['mpesa_statement', 'bank_statement'], source: { kind: 'app', ref: 'plan M2' }, condition: { kind: 'always' },
    labelKey: 'checklist.item.statement',
    assumption: 'App item, not on the form. Plan M2 names statements for a withheld-funds case; applies to every case in this app, which is about withheld funds.',
  },
  {
    id: 'sale_agreement', accepts: ['sale_agreement'], source: { kind: 'app', ref: 'plan M2' }, condition: { kind: 'always' },
    labelKey: 'checklist.item.sale_agreement',
    assumption: 'App item, not on the form. Plan M2 example: "Missing: sale agreement" for a withheld-funds case.',
  },
];
