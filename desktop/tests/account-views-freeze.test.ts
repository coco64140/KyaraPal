import { describe, expect, it, vi } from 'vitest';
import { BG_FREEZE_CSS, buildMainWorldFreezeScript } from '../src/main/account-views';

describe('background freeze helpers for hidden AccountViews', () => {
  it('defines CSS disabling animations, transitions, and backdrop-filters', () => {
    expect(BG_FREEZE_CSS).toContain('animation: none !important');
    expect(BG_FREEZE_CSS).toContain('animation-play-state: paused !important');
    expect(BG_FREEZE_CSS).toContain('transition: none !important');
    expect(BG_FREEZE_CSS).toContain('backdrop-filter: none !important');
  });

  it('generates valid JS that toggles style injection and throttles requestAnimationFrame when frozen', () => {
    const freezeCode = buildMainWorldFreezeScript(true, true);
    const unfreezeCode = buildMainWorldFreezeScript(false, true);

    expect(() => new Function(freezeCode)).not.toThrow();
    expect(() => new Function(unfreezeCode)).not.toThrow();

    type FakeEl = { id: string; parentNode?: { removeChild: (node: FakeEl) => void } };
    const appended: FakeEl[] = [];
    const removed: FakeEl[] = [];
    const elements = new Map<string, FakeEl>();
    const origRaf = vi.fn((cb: FrameRequestCallback) => {
      cb(16);
      return 42;
    });
    const origCancel = vi.fn();
    const fakeDoc = {
      head: {
        appendChild: (el: FakeEl) => {
          appended.push(el);
          elements.set(el.id, el);
          el.parentNode = {
            removeChild: (node: FakeEl) => {
              removed.push(node);
              elements.delete(node.id);
            }
          };
        }
      },
      documentElement: null,
      getElementById: (id: string) => elements.get(id) ?? null,
      createElement: (tag: string) => ({ tagName: tag.toUpperCase(), id: '', textContent: '' }),
      querySelectorAll: () => []
    };
    // The script under test replaces requestAnimationFrame and sets __kmBgFrozen on this object.
    const fakeWin: {
      requestAnimationFrame: (cb: FrameRequestCallback) => number;
      cancelAnimationFrame: (id: number) => void;
      setTimeout: ReturnType<typeof vi.fn>;
      clearTimeout: ReturnType<typeof vi.fn>;
      __kmBgFrozen?: boolean;
    } = {
      requestAnimationFrame: origRaf,
      cancelAnimationFrame: origCancel,
      setTimeout: vi.fn((_fn: unknown, delay: number) => 777 + delay),
      clearTimeout: vi.fn()
    };

    const run = (src: string) => new Function('window', 'document', src)(fakeWin, fakeDoc);

    run(freezeCode);
    expect(fakeWin.__kmBgFrozen).toBe(true);
    expect(appended).toHaveLength(1);
    expect(elements.has('km-desktop-bg-freeze')).toBe(true);

    const rafCb = vi.fn();
    const throttledId = fakeWin.requestAnimationFrame(rafCb);
    expect(fakeWin.setTimeout).toHaveBeenCalledWith(expect.any(Function), 1000);
    expect(origRaf).not.toHaveBeenCalled();
    fakeWin.cancelAnimationFrame(throttledId);
    expect(fakeWin.clearTimeout).toHaveBeenCalledWith(1777);

    run(unfreezeCode);
    expect(fakeWin.__kmBgFrozen).toBe(false);
    expect(removed).toHaveLength(1);
    expect(elements.has('km-desktop-bg-freeze')).toBe(false);

    const liveCb = vi.fn();
    const liveId = fakeWin.requestAnimationFrame(liveCb);
    expect(origRaf).toHaveBeenCalledTimes(1);
    expect(liveCb).toHaveBeenCalledWith(16);
    expect(liveId).toBe(42);
  });
});
