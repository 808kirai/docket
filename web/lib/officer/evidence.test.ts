import { describe, expect, it } from 'vitest';
import en from '../i18n/en.json';
import sw from '../i18n/sw.json';
import { CHECKLIST_ITEMS } from '../checklist/items';
import type { Rest } from '../advocate-link/rest';
import { loadEvidence } from './evidence';

const CASE = '11111111-2222-3333-4444-555555555555';
const NAME = 'Wanjiku Example';

function fakeRest(form: Record<string, unknown> | null, documents: Record<string, unknown>[]) {
  const calls: { table: string; query: string }[] = [];
  const rest: Rest = {
    async select(table, query) {
      calls.push({ table, query });
      if (table === 'help_forms') return form === null ? [] : [{ form }];
      if (table === 'documents') return documents;
      return [];
    },
    async insert() { throw new Error('the panel never writes'); },
    async rpc() { throw new Error('the panel never writes'); },
  };
  return { rest, calls };
}

describe('the evidence the complaint still needs', () => {
  it('with no documents, the id document is missing', async () => {
    const { rest } = fakeRest({ s21a_injured_names: NAME }, []);
    const view = await loadEvidence(rest, CASE);
    expect(view.missing.map((i) => i.id)).toContain('id_document');
    expect(view.required).toBeGreaterThanOrEqual(view.missing.length);
  });

  it('an uploaded id document is no longer missing', async () => {
    const { rest } = fakeRest({ s21a_injured_names: NAME }, [{ type: 'id' }]);
    const view = await loadEvidence(rest, CASE);
    expect(view.missing.map((i) => i.id)).not.toContain('id_document');
  });

  it('a case with no help form still gets a checklist, from empty answers', async () => {
    const { rest } = fakeRest(null, []);
    const view = await loadEvidence(rest, CASE);
    expect(view.missing.length).toBeGreaterThan(0);
  });

  it('reads only the document type, never the storage path, and the help form for this case', async () => {
    const { rest, calls } = fakeRest({}, []);
    await loadEvidence(rest, CASE);
    expect(calls.find((c) => c.table === 'documents')!.query).toBe(`select=type&case_id=eq.${CASE}`);
    expect(calls.find((c) => c.table === 'help_forms')!.query).toContain(`case_id=eq.${CASE}`);
    expect(calls.map((c) => c.query).join(' ')).not.toMatch(/storage|sha256|name|phone/);
  });

  it('no answer text leaves the module: the view holds item ids and labels only', async () => {
    const { rest } = fakeRest({ s21a_injured_names: NAME }, []);
    const view = await loadEvidence(rest, CASE);
    expect(JSON.stringify(view)).not.toContain(NAME);
  });

  it('refuses a case id that is not an id, before any call', async () => {
    const { rest, calls } = fakeRest({}, []);
    await expect(loadEvidence(rest, "x'; drop table documents; --")).rejects.toThrow('not an id');
    expect(calls).toHaveLength(0);
  });
});

describe('the checklist labels', () => {
  it.each(CHECKLIST_ITEMS.map((item) => [item.id, item.labelKey] as const))('item %s has a label in English and Kiswahili', (_id, key) => {
    expect((en as Record<string, string>)[key], key).toBeTruthy();
    expect((sw as Record<string, string>)[key], key).toBeTruthy();
  });

  it('the panel strings exist in both languages', () => {
    for (const key of ['officer.evidence.title', 'officer.evidence.none', 'checklist.missing']) {
      expect((en as Record<string, string>)[key], key).toBeTruthy();
      expect((sw as Record<string, string>)[key], key).toBeTruthy();
    }
  });
});
