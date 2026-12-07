// Turns the answer form's fields into the answer that answer.ts checks. Field names:
//   position_<line id>   admit | admit_part | dispute
//   amount_<line id>     the part admitted, typed as shillings (admit_part only)
//   reason_<line id>     one of the five reasons, or empty
//   statement            optional free text
// The amount is turned into cents here with parseKesCents, so the checked answer never holds a float.
import { parseKesCents } from './money';

export function answerFromForm(field: (name: string) => string | null, lineIds: readonly string[]): unknown {
  const lines = lineIds.map((id) => {
    const position = field(`position_${id}`) ?? '';
    const reason = field(`reason_${id}`) || undefined;
    if (position === 'admit') return { ledgerLineId: id, position };
    if (position === 'admit_part') {
      return {
        ledgerLineId: id,
        position,
        admittedCents: parseKesCents(field(`amount_${id}`) ?? ''),
        ...(reason ? { reason } : {}),
      };
    }
    return { ledgerLineId: id, position, ...(reason ? { reason } : {}) };
  });
  const statement = field('statement') || undefined;
  return { ...(statement ? { statement } : {}), lines };
}

/** The line ids the page put in the form, in the order it showed them. */
export function lineIdsFromField(value: string | null): string[] {
  return (value ?? '').split(',').map((id) => id.trim()).filter((id) => id.length > 0);
}
