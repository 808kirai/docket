import { FIELD_TYPE, type FieldId, type FieldType } from '../intake/fields';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import en from '../i18n/en.json';
import sw from '../i18n/sw.json';
import { CHECKLIST_ITEMS, DOCUMENT_TYPES } from './items';

// The Help Form's field list, as docs/help-form-fields.md prints it (the source of every 'form' item).
const FORM_DOC = readFileSync(new URL('../../../docs/help-form-fields.md', import.meta.url), 'utf8');

describe('the checklist data', () => {
  it('every item has a unique id, a source, and accepts only real document types', () => {
    expect(new Set(CHECKLIST_ITEMS.map((i) => i.id)).size).toBe(CHECKLIST_ITEMS.length);
    for (const item of CHECKLIST_ITEMS) {
      expect(item.source.ref.length, item.id).toBeGreaterThan(0);
      expect(item.accepts.length, item.id).toBeGreaterThan(0);
      for (const type of item.accepts) expect(DOCUMENT_TYPES).toContain(type);
    }
  });

  it('every form item names a question that is in the Help Form field list', () => {
    for (const item of CHECKLIST_ITEMS.filter((i) => i.source.kind === 'form')) {
      const ref = item.source.ref.replace(/\(/g, '\\(').replace(/\)/g, '\\)');
      expect(FORM_DOC, item.id).toMatch(new RegExp(`\\| \`[^\`]+\` \\| ${ref}`));
    }
  });

  it('every app item says it is an app item, and carries the plan reason', () => {
    for (const item of CHECKLIST_ITEMS.filter((i) => i.source.kind === 'app')) {
      expect(item.source.ref).toBe('plan M2');
      expect(item.assumption ?? '').toMatch(/App item, not on the form/);
    }
  });

  it('every item has a label in both languages, and an assumption where it is inferred', () => {
    for (const item of CHECKLIST_ITEMS) {
      expect(en).toHaveProperty(item.labelKey);
      expect(sw).toHaveProperty(item.labelKey);
    }
    expect(CHECKLIST_ITEMS.find((i) => i.id === 'court_documents')!.assumption).toBeDefined();
  });

  it('the Kiswahili checklist strings are present in both files', () => {
    for (const key of ['checklist.missing', 'checklist.present', 'checklist.askWhich', 'checklist.checkList']) {
      expect(en).toHaveProperty(key);
      expect(sw).toHaveProperty(key);
    }
  });
});

// The conditions are read from the help form's answers as the merged intake schema stores them. A
// condition must name a real field, and its kind must fit that field's type.
describe('every checklist condition fits the real intake schema', () => {
  const KIND_TYPE: Record<string, FieldType[]> = {
    answer_yes: ['bool'],
    answer_filled: ['text'],
    answer_equals: ['enum'],
  };
  for (const item of CHECKLIST_ITEMS) {
    const c = item.condition;
    if (c.kind === 'always' || c.kind === 'rule') continue;
    if (c.kind === 'any_filled') {
      it(`${item.id}: any_filled names only text fields that exist`, () => {
        for (const field of c.fields) {
          expect(Object.keys(FIELD_TYPE)).toContain(field);
          expect(FIELD_TYPE[field as FieldId], field).toBe('text');
        }
      });
      continue;
    }
    it(`${item.id}: ${c.kind} on ${c.field} uses a field of a matching type`, () => {
      expect(Object.keys(FIELD_TYPE)).toContain(c.field);
      expect(KIND_TYPE[c.kind]).toContain(FIELD_TYPE[c.field as FieldId]);
    });
  }
});
