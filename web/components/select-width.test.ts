// A drop-down takes the width of its longest option. On a phone that can be wider than the screen, so every select
// on the staff and public pages is capped to its column (max-w-full or a smaller cap) and the page never scrolls sideways.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const dir = new URL('./', import.meta.url);
const files = readdirSync(dir).filter((name) => name.endsWith('.tsx'));

describe('drop-down width', () => {
  it.each(files)('every select in %s is capped to its column', (name) => {
    const src = readFileSync(new URL(name, dir), 'utf8');
    const selects = [...src.matchAll(/<select\b[\s\S]*?className="([^"]*)"/g)];
    for (const [, classes] of selects) {
      const capped = classes.split(/\s+/).some((c) => c === 'w-full' || c === 'max-w-full' || c === 'max-w-xs' || /^max-w-\[[^\]]+\]$/.test(c));
      expect(capped, `${name}: ${classes}`).toBe(true);
    }
  });

  it('the case page route and draft-kind drop-downs are capped', () => {
    const src = readFileSync(new URL('officer-pages.tsx', dir), 'utf8');
    expect(src).toMatch(/<select name="route" className="[^"]*\bmax-w-full\b/);
    expect(src).toMatch(/<select name="kind" className="[^"]*\bmax-w-full\b/);
  });
});
