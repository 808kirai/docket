// The 20 drafted cases in eval/data/checklist-dev.jsonl. The labels are drafted by the model and NOT checked
// by a person, so the accuracy printed here is UNVERIFIED. The test checks the file is well formed and that
// every expected id is a real item; it does not fail on a wrong label, because the labels are not settled yet.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checklistFor, type Answers } from './checklist';
import { CHECKLIST_ITEMS } from './items';

interface Case { id: string; answers: Answers; expected: string[] }

const cases: Case[] = readFileSync(join(__dirname, '..', '..', '..', 'eval', 'data', 'checklist-dev.jsonl'), 'utf8')
  .split('\n').filter((line) => line.trim().length > 0).map((line) => JSON.parse(line) as Case);

describe('the drafted checklist cases (UNVERIFIED)', () => {
  it('has 20 well-formed cases whose expected ids are real items', () => {
    expect(cases).toHaveLength(20);
    const real = new Set(CHECKLIST_ITEMS.map((i) => i.id));
    for (const c of cases) for (const id of c.expected) expect(real.has(id), `${c.id}: ${id}`).toBe(true);
  });

  it('prints the match with the drafted labels, marked unverified', () => {
    let matched = 0;
    for (const c of cases) {
      const got = checklistFor(c.answers).map((i) => i.id).sort();
      if (JSON.stringify(got) === JSON.stringify([...c.expected].sort())) matched++;
    }
    console.log(`checklist dev set (UNVERIFIED, labels not checked by a person): ${matched}/${cases.length} cases match`);
    expect(matched).toBeGreaterThanOrEqual(0);
  });
});
