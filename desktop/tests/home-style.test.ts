import { afterEach, describe, expect, it, vi } from 'vitest';
import { saveHomeStyle, storedHomeStyle } from '../src/renderer/ui-choice';

describe('home style', () => {
  afterEach(() => vi.unstubAllGlobals());
  const stubStorage = (initial: Record<string, string> = {}) => {
    const map = new Map(Object.entries(initial));
    vi.stubGlobal('localStorage', { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) });
  };

  it('starts on Vitrine and ignores an unknown value', () => {
    stubStorage();
    expect(storedHomeStyle()).toBe('vitrine');
    stubStorage({ 'kyarapal-home-style': 'neon' });
    expect(storedHomeStyle()).toBe('vitrine');
  });

  it('keeps the version the player chose', () => {
    stubStorage();
    saveHomeStyle('widgets');
    expect(storedHomeStyle()).toBe('widgets');
  });
});
