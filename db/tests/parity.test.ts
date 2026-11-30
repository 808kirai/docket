// The database enforces the status machine, so it holds a copy of it. web/lib/rules is the source of
// truth; these tests fail when the copy differs.
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CASE_STATUSES, MIN_REASON_LENGTH, ROUTE_ALLOWED_FROM, ROUTE_TARGET_STATUS, ROUTES, ROUTES_NEEDING_REASON, TRANSITIONS,
} from '../../web/lib/rules/constants';
import { deadlineExpiresAt, ledgerTotals } from '../../web/lib/rules/index';
import type { LedgerLine, LineStatus } from '../../web/lib/rules/types';
import { buildWorld, type World } from './fixture';
import { startDb, type TestDb } from './harness';

let db: TestDb;
let world: World;
beforeAll(async () => { db = await startDb(); world = await buildWorld(db); });
afterAll(() => db.close());

const enumValues = async (type: string) =>
  (await db.query<{ value: string }>(`select unnest(enum_range(null::public.${type}))::text as value`)).map((row) => row.value);

describe('the database copy of the rules', () => {
  it('R21 has the same statuses', async () => {
    expect(await enumValues('case_status')).toEqual([...CASE_STATUSES]);
  });

  it('R21 allows exactly the moves in TRANSITIONS', async () => {
    const rows = await db.query<{ from_status: string; to_status: string }>(
      'select from_status::text, to_status::text from app.status_moves()');
    const expected = CASE_STATUSES.flatMap((from) => TRANSITIONS[from].map((to) => `${from} -> ${to}`));
    expect(rows.map((row) => `${row.from_status} -> ${row.to_status}`).sort()).toEqual(expected.sort());
  });

  it('R02 has the same routes, sources, targets and reason requirements', async () => {
    expect(await enumValues('case_route')).toEqual([...ROUTES]);
    const rows = await db.query<{ route: string; from_status: string; to_status: string; needs_reason: boolean }>(
      'select route::text, from_status::text, to_status::text, needs_reason from app.route_moves()');
    const expected = ROUTES.flatMap((route) => ROUTE_ALLOWED_FROM[route].map((from) =>
      [route, from, ROUTE_TARGET_STATUS[route], (ROUTES_NEEDING_REASON as readonly string[]).includes(route)].join(' ')));
    expect(rows.map((row) => Object.values(row).join(' ')).sort()).toEqual(expected.sort());
  });

  it('R02 every move into a route status is a route move, so a route can never be skipped', () => {
    const routeTargets = new Set<string>(Object.values(ROUTE_TARGET_STATUS));
    const routeMoves = new Set(ROUTES.flatMap((route) => ROUTE_ALLOWED_FROM[route].map((from) => `${from} ${ROUTE_TARGET_STATUS[route]}`)));
    for (const from of CASE_STATUSES) {
      for (const to of TRANSITIONS[from]) if (routeTargets.has(to)) expect(routeMoves.has(`${from} ${to}`), `${from} ${to}`).toBe(true);
    }
  });

  it('R02 has the same minimum reason length', async () => {
    expect(await db.query('select app.min_reason_length() as n')).toEqual([{ n: MIN_REASON_LENGTH }]);
  });

  it('P: counts length the way JavaScript does, so an emoji is two', async () => {
    const piece = fc.constantFrom('a', 'é', ' ', '漢', '😀', '𝒳', '퟿', '￿', '\u{10000}', '\u{10ffff}');
    await fc.assert(fc.asyncProperty(fc.array(piece, { maxLength: 12 }).map((p) => p.join('')), async (text) => {
      const [row] = await db.query<{ n: number }>('select app.utf16_length($1) as n', [text]);
      expect(row!.n).toBe(text.length);
    }), { numRuns: 200 });
  });

  it('P: measures a reason the way the rules engine does', async () => {
    const blank = fc.constantFrom(' ', '\t', '\n', ' ', ' ', '﻿', '　');
    const piece = fc.oneof(blank, fc.constantFrom('a', 'ng', 'é', '​', 'x y', '😀', '𝒳'));
    await fc.assert(fc.asyncProperty(fc.array(piece, { maxLength: 14 }).map((p) => p.join('')), async (text) => {
      const [row] = await db.query<{ t: string }>('select app.trimmed($1) as t', [text]);
      expect(row!.t).toBe(text.trim());
    }), { numRuns: 200 });
  });
});

describe('the database agrees with the rules engine on amounts and dates', () => {
  const cents = fc.oneof(
    fc.integer({ min: -2, max: 6 }),
    fc.constantFrom(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER - 1, Number.MAX_SAFE_INTEGER + 1, 1.5),
  );
  const status = fc.constantFrom<LineStatus>('claimed', 'admitted', 'partly_admitted', 'disputed', 'unanswered');

  it('P: R07 stores a ledger line exactly when ledgerTotals() accepts it', async () => {
    let accepted = 0;
    await fc.assert(fc.asyncProperty(cents, status, fc.option(cents, { nil: undefined }), async (amountCents, st, admittedCents) => {
      const line: LedgerLine = { id: 'line', amountCents, status: st, admittedCents };
      let ok = true;
      try { ledgerTotals([line]); } catch { ok = false; }

      const insert = db.undo(() => db.query(
        `insert into public.ledger_lines (case_id, description, amount_cents, status, admitted_cents, source_ref)
         values ($1, 'x', $2::text::bigint, $3::public.line_status, $4::text::bigint, 'manual')`,
        [world.cases.a1, String(amountCents), st, admittedCents === undefined ? null : String(admittedCents)]));
      const stored = await insert.then(() => true, () => false);
      expect(stored, JSON.stringify(line)).toBe(ok);
      if (ok) accepted += 1;
    }), { numRuns: 2000 });
    expect(accepted).toBeGreaterThan(50);
  });

  it('P: R09 stores a deadline exactly when due_at is deadlineExpiresAt(last_day)', async () => {
    const day = fc.integer({ min: 0, max: 4000 }).map((n) => new Date(Date.UTC(2026, 0, 1) + n * 86_400_000).toISOString().slice(0, 10));
    await fc.assert(fc.asyncProperty(day, fc.constantFrom(-3_600_000, -1, 0, 1, 10_800_000), async (lastDay, offMs) => {
      const dueAt = new Date(Date.parse(deadlineExpiresAt(lastDay)) + offMs).toISOString();
      const insert = db.undo(() => db.query(
        `insert into public.deadlines (case_id, kind, last_day, due_at) values ($1, 'fee_note_6d', $2::date, $3::timestamptz)`,
        [world.cases.a1, lastDay, dueAt]));
      expect(await insert.then(() => true, () => false)).toBe(offMs === 0);
    }), { numRuns: 200 });
  });
});
