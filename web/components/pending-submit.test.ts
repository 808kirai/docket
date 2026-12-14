// The submit button outside a form is idle: it shows its own label and is not disabled. The pending label and the
// disabled state appear while its form waits on the server (useFormStatus), which a static render cannot show.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PendingSubmit } from './pending-submit';

describe('the pending submit button', () => {
  it('shows its own label, and is enabled, when no form is waiting', () => {
    const html = renderToStaticMarkup(createElement(PendingSubmit, { idle: 'Sign in', pending: 'Signing in…' }));
    expect(html).toContain('>Sign in</button>');
    expect(html).not.toContain('Signing in');
    expect(html).not.toMatch(/ disabled="/);
    expect(html).toContain('type="submit"');
  });

  it('a native button keeps its own classes and is enabled when idle', () => {
    const html = renderToStaticMarkup(createElement(PendingSubmit, { native: true, className: 'border px-4 py-2', idle: 'Confirm', pending: 'Working…' }));
    expect(html).toContain('class="border px-4 py-2"');
    expect(html).toContain('>Confirm</button>');
    expect(html).not.toMatch(/ disabled="/);
  });
});
