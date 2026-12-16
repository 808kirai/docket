// Pins the button look (docs/design.md, Layout): every size is a pill, the everyday size is 44px tall with 600-weight
// text, and pages use the shared button instead of hand-made square ones.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buttonVariants } from './button';

const SIZES = ['default', 'xs', 'sm', 'lg', 'icon', 'icon-xs', 'icon-sm', 'icon-lg'] as const;

function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : tsxFiles(path);
    return name.endsWith('.tsx') ? [path] : [];
  });
}

describe('buttons', () => {
  it.each(SIZES)('size %s is a pill, never a square corner', (size) => {
    const cls = buttonVariants({ size });
    expect(cls).toContain('rounded-full');
    expect(cls).not.toMatch(/rounded-(?:\[|lg|md|sm)/);
  });

  it('the everyday button is 44px tall with 600-weight text', () => {
    const cls = buttonVariants();
    expect(cls).toContain('h-11');
    expect(cls).toContain('font-semibold');
  });

  it('the outlined button has a visible edge', () => {
    expect(buttonVariants({ variant: 'outline' })).toContain('border-foreground/30');
  });

  it('pages use the shared button, not hand-made square ones', () => {
    const root = fileURLToPath(new URL('../../', import.meta.url));
    const files = [...tsxFiles(join(root, 'app')), ...tsxFiles(join(root, 'components'))].filter((f) => !f.includes(`${join('components', 'ui')}`));
    for (const file of files) {
      const src = readFileSync(file, 'utf8');
      expect(src, file).not.toMatch(/<button[^>]*className="(?:rounded(?:-md)? )?border(?: border-border)? px-[345] py-[12]/);
      expect(src, file).not.toMatch(/PendingSubmit native className=/);
    }
  });
});
