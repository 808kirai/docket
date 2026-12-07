// Every code an officer can see has a label in both languages. A missing label would show a raw code.
import { describe, expect, it } from 'vitest';
import en from '../i18n/en.json';
import sw from '../i18n/sw.json';
import { AUDIT_ENTITIES, DEADLINE_KINDS, DEADLINE_STATUSES, DRAFT_STATUSES, ROUTE_CODES, STATUS_CODES, auditEntityKey, deadlineKindKey, deadlineStatusKey, draftStatusKey, routeKey, statusKey } from './labels';

const both = (key: string) => [key, (en as Record<string, string>)[key], (sw as Record<string, string>)[key]] as const;

describe('officer labels', () => {
  it.each([
    ['status', STATUS_CODES, statusKey],
    ['route', ROUTE_CODES, routeKey],
    ['deadline kind', DEADLINE_KINDS, deadlineKindKey],
    ['deadline status', DEADLINE_STATUSES, deadlineStatusKey],
    ['draft status', DRAFT_STATUSES, draftStatusKey],
    ['audit entity', [...AUDIT_ENTITIES, 'other'], auditEntityKey],
  ])('every %s has an English and a Kiswahili label', (_name, codes, keyOf) => {
    for (const code of codes) {
      const [key, english, kiswahili] = both(keyOf(code));
      expect(english, key).toBeTruthy();
      expect(kiswahili, key).toBeTruthy();
    }
  });

  it('an unknown audit entity shows the generic label, never the table name', () => {
    expect(auditEntityKey('secret_table')).toBe('officer.audit.entity.other');
  });
});
