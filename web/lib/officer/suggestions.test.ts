import { describe, expect, it } from 'vitest';
import { visibleSuggestions } from './suggestions';

describe('the suggestions offered for review', () => {
  it('hides a discarded answer and keeps the others, in their order', () => {
    const list = [
      { id: 'a', output: { status: 'suggested', route: '53_4_cd' } },
      { id: 'b', output: { status: 'discarded', reason: 'no_citation' } },
      { id: 'c', output: { status: 'rule', route: 'out_of_scope_other_body' } },
    ];
    expect(visibleSuggestions(list).map((s) => s.id)).toEqual(['a', 'c']);
  });

  it('keeps an entry with no status (an older row)', () => {
    expect(visibleSuggestions([{ id: 'x', output: null }]).map((s) => s.id)).toEqual(['x']);
  });
});
