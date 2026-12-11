/**
 * One queue for the periodic work of every account (cycles, market watch, games). The main
 * process sleeps until the earliest deadline and starts at most one task per gap, so N accounts
 * never fire their API bursts at the same moment.
 */
export interface ScheduledTask {
  key: string;
  dueAt: number;
}

export const MIN_DISPATCH_GAP_MS = 1_000;
/** Upper bound on a sleep, so accounts or settings that change without a wake-up are seen soon. */
export const MAX_SCHEDULER_SLEEP_MS = 15_000;

/** Picks the task to start now, if any, and how long to sleep before planning again. */
export function planNextDispatch(
  tasks: readonly ScheduledTask[],
  now: number,
  lastDispatchAt: number,
  gapMs = MIN_DISPATCH_GAP_MS
): { run: string | null; wakeInMs: number } {
  let earliest: ScheduledTask | null = null;
  for (const t of tasks) {
    if (!earliest || t.dueAt < earliest.dueAt || (t.dueAt === earliest.dueAt && t.key < earliest.key)) earliest = t;
  }
  if (!earliest) return { run: null, wakeInMs: MAX_SCHEDULER_SLEEP_MS };
  const gapReadyAt = lastDispatchAt + gapMs;
  if (earliest.dueAt <= now && gapReadyAt <= now) return { run: earliest.key, wakeInMs: gapMs };
  const wakeAt = Math.max(earliest.dueAt, gapReadyAt);
  return { run: null, wakeInMs: Math.min(MAX_SCHEDULER_SLEEP_MS, Math.max(0, wakeAt - now)) };
}
