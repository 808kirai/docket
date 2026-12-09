// The advocate reply page shows each amount through formatKsh ("KSh 45,000"), never the raw number of cents.
// The page imports through the "@/" alias, which vitest does not resolve, so this reads the file as text.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('the advocate reply page shows amounts with the display formatter', () => {
  const page = readFileSync(new URL('./respond-page.tsx', import.meta.url), 'utf8');

  it('formats each payment line with formatKsh', () => {
    expect(page).toContain('formatKsh(line.amountCents)');
  });

  it('never shows the raw cents or the plain round-trip formatter', () => {
    expect(page).not.toMatch(/KSh \{line\.amountCents\}/);
    expect(page).not.toContain('formatKesCents');
  });
});
