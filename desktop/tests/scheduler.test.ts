import { describe, expect, it } from 'vitest';
import { MAX_SCHEDULER_SLEEP_MS, planNextDispatch } from '../src/main/scheduler';

describe('planNextDispatch', () => {
  it('sleeps the maximum when there is nothing to do', () => {
    expect(planNextDispatch([], 1_000, 0)).toEqual({ run: null, wakeInMs: MAX_SCHEDULER_SLEEP_MS });
  });

  it('runs the most overdue task first, then waits the gap', () => {
    const tasks = [
      { key: 'b|cycle', dueAt: 900 },
      { key: 'a|market', dueAt: 500 },
      { key: 'c|cycle', dueAt: 5_000 }
    ];
    expect(planNextDispatch(tasks, 1_000, 0, 1_000)).toEqual({ run: 'a|market', wakeInMs: 1_000 });
  });

  it('never starts two tasks inside one gap, even when both are overdue', () => {
    const tasks = [{ key: 'a|cycle', dueAt: 0 }, { key: 'b|cycle', dueAt: 0 }];
    expect(planNextDispatch(tasks, 1_500, 1_000, 1_000)).toEqual({ run: null, wakeInMs: 500 });
    expect(planNextDispatch(tasks, 2_000, 1_000, 1_000).run).toBe('a|cycle');
  });

  it('sleeps until the next deadline, capped to the maximum sleep', () => {
    expect(planNextDispatch([{ key: 'a|cycle', dueAt: 4_000 }], 1_000, 0, 1_000)).toEqual({ run: null, wakeInMs: 3_000 });
    expect(planNextDispatch([{ key: 'a|games', dueAt: 600_000 }], 1_000, 0).wakeInMs).toBe(MAX_SCHEDULER_SLEEP_MS);
  });
});
