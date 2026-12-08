// Wrong PIN tries over USSD, counted in memory. check_tracking_pin (0005_create_case.sql) does not limit
// attempts, so the caller does. Keys are hashes, so no phone number or reference sits in memory as text.
// GAP: this counter lives in one server process. Several instances each keep their own count, so a
// DB-backed limit (a table or a counter row) is needed before more than one instance runs.
import { createHash } from 'node:crypto';

/** Above this many keys, a new failure first sweeps out the keys whose tries are all past the window. */
export const MAX_TRACKED_KEYS = 10_000;

export function attemptKey(kind: 'ref' | 'phone', value: string): string {
  return `${kind}:${createHash('sha256').update(value, 'utf8').digest('hex')}`;
}

export class AttemptLimiter {
  private readonly failures = new Map<string, number[]>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  /** True when any of the keys has reached the limit inside the window. */
  isLocked(keys: string[]): boolean {
    return keys.some((key) => this.recent(key).length >= this.max);
  }

  recordFailure(keys: string[]): void {
    const at = this.now();
    // A public page takes any reference, so keys would pile up without limit. Past the cap, drop every key whose
    // newest try is outside the window: those keys are no longer locked, so nothing a caller can see changes.
    if (this.failures.size > MAX_TRACKED_KEYS) this.sweep(at);
    for (const key of keys) this.failures.set(key, [...this.recent(key), at]);
  }

  /** How many keys are held in memory. For tests and for watching memory. */
  get trackedKeys(): number {
    return this.failures.size;
  }

  private sweep(at: number): void {
    const cutoff = at - this.windowMs;
    for (const [key, list] of this.failures) {
      if (!list.some((t) => t > cutoff)) this.failures.delete(key);
    }
  }

  /** Gives back the most recent try for each key (a check that succeeded). */
  undo(keys: string[]): void {
    for (const key of keys) {
      const list = this.failures.get(key);
      if (!list || list.length === 0) continue;
      list.pop();
      if (list.length === 0) this.failures.delete(key);
    }
  }

  private recent(key: string): number[] {
    const cutoff = this.now() - this.windowMs;
    const kept = (this.failures.get(key) ?? []).filter((at) => at > cutoff);
    if (kept.length === 0) this.failures.delete(key);
    else this.failures.set(key, kept);
    return kept;
  }
}
