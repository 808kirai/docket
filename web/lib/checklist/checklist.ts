// Which documents a complaint needs, and which of them are still missing. Pure code: the items and their
// sources are in items.ts. The only legal rule here is R18: when the complainant acts for another person
// (form 6 = yes), the checklist requires an authorisation letter. Nothing is ever "fake": a document is
// either present or missing, and a missing one is only a flag for the officer.
import { CHECKLIST_ITEMS, type ChecklistItem, type Condition, type DocumentType } from './items';

/** The answers as the help form stores them: a yes/no is a boolean, a choice a string, a text a string. */
export type Answers = Record<string, string | boolean | null | undefined>;

export function requiredBy(condition: Condition, answers: Answers): boolean {
  switch (condition.kind) {
    case 'always':
      return true;
    case 'rule':
      // R18: acting for another person (form 6 = yes) requires the authorisation letter (form 7(c)).
      return condition.rule === 'R18' && answers.s6_on_behalf === true;
    case 'answer_yes':
      return answers[condition.field] === true;
    case 'any_filled':
      return condition.fields.some((field) => {
        const value = answers[field];
        return typeof value === 'string' && value.trim().length > 0;
      });
    case 'answer_filled': {
      const value = answers[condition.field];
      return typeof value === 'string' && value.trim().length > 0;
    }
    case 'answer_equals':
      return answers[condition.field] === condition.value;
  }
}

/** The items this complaint needs, in the order of items.ts. */
export function checklistFor(answers: Answers, items: readonly ChecklistItem[] = CHECKLIST_ITEMS): ChecklistItem[] {
  return items.filter((item) => requiredBy(item.condition, answers));
}

export interface UploadedDocument {
  /** The type the document was read as, once accepted (see detect.ts). Null when not accepted yet. */
  type: DocumentType | null;
  /** The checklist item the person confirmed this upload is for. Required for an 'other' document. */
  item?: string;
}

export interface ChecklistStatus {
  item: ChecklistItem;
  status: 'present' | 'missing';
}

/**
 * Whether one upload satisfies one item. An upload confirmed for an item (item set) satisfies only that item,
 * and only if its type is accepted there. An unconfirmed upload satisfies items by type, but an 'other'
 * document never does: it needs the item it is for. So one 'other' upload cannot mark four items present.
 */
export function satisfies(item: ChecklistItem, doc: UploadedDocument): boolean {
  if (doc.type === null || !item.accepts.includes(doc.type)) return false;
  if (doc.item !== undefined) return doc.item === item.id;
  return doc.type !== 'other';
}

/** Each required item is present when a document satisfies it (see satisfies), else missing. */
export function checklistStatus(required: readonly ChecklistItem[], documents: readonly UploadedDocument[]): ChecklistStatus[] {
  return required.map((item) => ({
    item,
    status: documents.some((d) => satisfies(item, d)) ? 'present' : 'missing',
  }));
}
