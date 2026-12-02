// Source references: every figure in the ledger links to where it came from.
//
//   doc:<document id>#row:<n>   a row of an uploaded statement (the document's uuid, the row number
//                               docsvc gives it)
//   manual:<who>                entered by hand; <who> is a fixed word, never free text
//
// <who> is limited to a fixed list because source_ref is not masked in the audit log: a name typed
// here would be written there in clear. An invalid reference is never repaired or cut down: it is
// refused, and the error does not repeat what was given.

export const MANUAL_SOURCES = ['complainant', 'officer', 'advocate'] as const;
export type ManualSource = (typeof MANUAL_SOURCES)[number];

export type SourceRef =
  | { kind: 'doc'; documentId: string; rowNo: number }
  | { kind: 'manual'; by: ManualSource };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DOC_REF = /^doc:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})#row:([1-9][0-9]*)$/;

const isManualSource = (word: string): word is ManualSource =>
  (MANUAL_SOURCES as readonly string[]).includes(word);

/** The reference as text. Throws RangeError for a document id that is not a lower-case uuid, a row
 *  number that is not a positive whole number, or a manual source that is not on the list. */
export function formatSourceRef(ref: SourceRef): string {
  if (ref.kind === 'manual') {
    if (!isManualSource(ref.by)) throw new RangeError('Invalid source reference');
    return `manual:${ref.by}`;
  }
  if (ref.kind === 'doc') {
    if (!UUID.test(ref.documentId) || !Number.isSafeInteger(ref.rowNo) || ref.rowNo < 1) {
      throw new RangeError('Invalid source reference');
    }
    return `doc:${ref.documentId}#row:${ref.rowNo}`;
  }
  throw new RangeError('Invalid source reference');
}

/** The reference a text stands for, or null if it is anything other than exactly one of the two
 *  forms. No trimming, no case folding, no partial matches. */
export function parseSourceRef(text: string): SourceRef | null {
  if (typeof text !== 'string') return null;
  const doc = DOC_REF.exec(text);
  if (doc) {
    const [, documentId, row] = doc;
    const rowNo = Number(row);
    return documentId !== undefined && Number.isSafeInteger(rowNo) ? { kind: 'doc', documentId, rowNo } : null;
  }
  if (text.startsWith('manual:')) {
    const by = text.slice('manual:'.length);
    return isManualSource(by) ? { kind: 'manual', by } : null;
  }
  return null;
}

export const isSourceRef = (text: string): boolean => parseSourceRef(text) !== null;

/** The reference as text, or a RangeError that does not repeat the text. */
export function assertSourceRef(text: string): string {
  if (parseSourceRef(text) === null) throw new RangeError('Invalid source reference');
  return text;
}
