// Text pins for the hosted timer workflow and the Render blueprint. Neither file is run here, so these checks keep
// the parts that matter for safety: when the job runs, what it can read, and that the secret is never printed.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');

describe('.github/workflows/timers.yml', () => {
  const text = read('../../../.github/workflows/timers.yml');
  // The run block is the last part of the step, so everything after "run:" is the script.
  const runBlock = text.slice(text.indexOf('run:'));
  const triggers = text.slice(text.indexOf('on:'), text.indexOf('permissions:'));

  it('runs only on schedule and by hand (no push or pull_request)', () => {
    expect(triggers).toMatch(/^\s+schedule:/m);
    expect(triggers).toMatch(/^\s+workflow_dispatch:/m);
    expect(triggers).not.toMatch(/push|pull_request/);
  });

  it('gives the token read-only contents permission', () => {
    expect(text).toMatch(/permissions:\s*\n\s+contents: read\s*\n/);
  });

  it('reads secrets and variables only under env:, never inside the script', () => {
    expect(text).toContain('CRON_SECRET: ${{ secrets.CRON_SECRET }}');
    expect(text).toContain('TIMERS_URL: ${{ vars.TIMERS_URL }}');
    expect(runBlock).not.toMatch(/secrets\.|vars\./);
  });

  it('never traces the script or prints the secret', () => {
    expect(runBlock).not.toMatch(/set -x|\s-v\b|--verbose/);
    expect(runBlock).not.toMatch(/echo[^\n]*CRON_SECRET\b[^\n]*\$/);
    expect(runBlock).not.toMatch(/echo[^\n]*\$\{?CRON_SECRET/);
  });

  it('keeps curl silent, with the body sent to /dev/null and failure on HTTP errors', () => {
    expect(runBlock).toMatch(/curl --fail --silent --show-error --output \/dev\/null/);
  });

  it('runs once an hour, on the minute the workflow file names', () => {
    expect(text).toMatch(/cron: "\d+ \* \* \* \*"/);
  });

  it('posts to the timer route, which exists and exports POST', () => {
    expect(runBlock).toMatch(/"\$\{TIMERS_URL%\/\}\/api\/cron\/timers"\s*$/m);
    expect(read('../../app/api/cron/timers/route.ts')).toMatch(/export (async )?function POST|export const POST/);
  });

  it('uses POST, the only method the route accepts', () => {
    expect(runBlock).toMatch(/--request POST/);
    expect(runBlock).not.toMatch(/--request GET/);
  });

  it('sends the secret only as the bearer header, never in the URL', () => {
    expect(runBlock).toMatch(/--header "Authorization: Bearer \$\{CRON_SECRET\}"/);
    const lines = runBlock.split(/\r?\n/);
    const urlLine = lines.find((l) => l.includes('/api/cron/timers')) ?? '';
    expect(urlLine).not.toMatch(/CRON_SECRET|key=|\?/);
  });

  it('skips with exit 0 when the URL is not set, and fails when the URL is set but the secret is not', () => {
    expect(runBlock).toMatch(/TIMERS_URL" \]; then[\s\S]*?exit 0/);
    expect(runBlock).toMatch(/CRON_SECRET" \]; then[\s\S]*?exit 1/);
  });
});

describe('render.yaml', () => {
  const text = read('../../../render.yaml');

  it('keeps the shared secret out of the file (sync: false, no value)', () => {
    expect(text).toMatch(/- key: DOCSVC_SHARED_SECRET\s*\n\s+sync: false\s*(\n|$)/);
    expect(text).not.toMatch(/DOCSVC_SHARED_SECRET\s*\n\s+value:/);
  });

  it('checks /health', () => {
    expect(text).toMatch(/^\s+healthCheckPath: \/health\s*$/m);
  });
});
