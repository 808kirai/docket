import { describe, expect, it } from 'vitest';
import { auditLines } from './audit';

describe('the audit view', () => {
  it('shows when, what and who, in time order, with no before or after values', () => {
    const lines = auditLines([
      { created_at: '2026-12-02T10:00:00Z', action: 'update', entity: 'drafts', actor_db_role: 'authenticated', case_id: 'c' },
      { created_at: '2026-12-01T09:00:00Z', action: 'insert', entity: 'cases', actor_db_role: null, case_id: 'c' },
    ]);
    expect(lines).toEqual([
      { at: '2026-12-01T09:00:00Z', action: 'insert', entity: 'cases', actorRole: 'unknown' },
      { at: '2026-12-02T10:00:00Z', action: 'update', entity: 'drafts', actorRole: 'authenticated' },
    ]);
    expect(Object.keys(lines[0]!)).toEqual(['at', 'action', 'entity', 'actorRole']);
  });
});
