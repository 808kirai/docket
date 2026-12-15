import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Both case pages (English and Kiswahili) start the docsvc wake-up without awaiting it.
const PAGES = [
  join(__dirname, '..', '..', 'app', '(en)', 'staff', 'cases', '[id]', 'page.tsx'),
  join(__dirname, '..', '..', 'app', '(sw)', 'sw', 'staff', 'cases', '[id]', 'page.tsx'),
];

describe('case pages warm the document service', () => {
  for (const page of PAGES) {
    it(page.includes('(sw)') ? 'Kiswahili case page' : 'English case page', () => {
      const source = readFileSync(page, 'utf8');
      expect(source).toContain('after(warmDocsvc());');
      expect(source).not.toMatch(/await\s+warmDocsvc/);
      // Only for staff who may see the case: the call comes after the forbidden check.
      expect(source.indexOf('after(warmDocsvc());')).toBeGreaterThan(source.indexOf('staff.status === "forbidden"'));
    });
  }
});
