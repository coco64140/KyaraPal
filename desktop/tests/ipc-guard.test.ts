import { describe, expect, it } from 'vitest';
import {
  asRect,
  asStorageArea,
  asStorageKeys,
  asString,
  isKyaraHttpsUrl,
  isTrustedShellFrame,
  isTrustedViewFrame
} from '../src/main/ipc-guard';

describe('ipc-guard', () => {
  it('accepts only https kyara.games origins', () => {
    expect(isKyaraHttpsUrl('https://kyara.games/marche')).toBe(true);
    expect(isKyaraHttpsUrl('https://cdn.kyara.games/x')).toBe(true);
    expect(isKyaraHttpsUrl('http://kyara.games/')).toBe(false);
    expect(isKyaraHttpsUrl('https://kyara.games.evil.com/')).toBe(false);
    expect(isKyaraHttpsUrl('https://evilkyara.games/')).toBe(false);
    expect(isKyaraHttpsUrl('not a url')).toBe(false);
  });

  it('trusts top-level kyara frames and km-ext bundle frames only', () => {
    expect(isTrustedViewFrame('kyara', { url: 'https://kyara.games/', isTopFrame: true })).toBe(true);
    expect(isTrustedViewFrame('kyara', { url: 'https://kyara.games/ad', isTopFrame: false })).toBe(false);
    expect(isTrustedViewFrame('kyara', { url: 'https://ads.example.com/', isTopFrame: false })).toBe(false);
    expect(isTrustedViewFrame('games', { url: 'km-ext://bundle/sidepanel/index.html', isTopFrame: false })).toBe(true);
    expect(isTrustedViewFrame('cockpit', { url: 'km-ext://bundle/sidepanel/index.html', isTopFrame: true })).toBe(true);
    expect(isTrustedViewFrame('cockpit', { url: 'https://kyara.games/', isTopFrame: true })).toBe(false);
    expect(isTrustedViewFrame('kyara', { url: 'km-ext://other/x', isTopFrame: true })).toBe(false);
    expect(isTrustedViewFrame('kyara', null)).toBe(false);
  });

  it('trusts the light background host only as a top-level data: document with the kyara origin', () => {
    const light = 'data:text/html,<body></body>';
    expect(isTrustedViewFrame('kyara', { url: light, isTopFrame: true, origin: 'https://kyara.games' })).toBe(true);
    expect(isTrustedViewFrame('kyara', { url: light, isTopFrame: false, origin: 'https://kyara.games' })).toBe(false);
    expect(isTrustedViewFrame('kyara', { url: light, isTopFrame: true, origin: 'null' })).toBe(false);
    expect(isTrustedViewFrame('kyara', { url: light, isTopFrame: true, origin: 'https://evil.example' })).toBe(false);
    expect(isTrustedViewFrame('kyara', { url: light, isTopFrame: true })).toBe(false);
    expect(isTrustedViewFrame('cockpit', { url: light, isTopFrame: true, origin: 'https://kyara.games' })).toBe(false);
  });

  it('trusts the shell renderer top frame only', () => {
    const renderer = 'file:///C:/app/dist/renderer/index.html';
    expect(isTrustedShellFrame({ url: `${renderer}#/x`, isTopFrame: true }, renderer)).toBe(true);
    expect(isTrustedShellFrame({ url: renderer, isTopFrame: false }, renderer)).toBe(false);
    expect(isTrustedShellFrame({ url: 'https://kyara.games/', isTopFrame: true }, renderer)).toBe(false);
  });

  it('validates payload shapes', () => {
    expect(asStorageArea('local')).toBe('local');
    expect(() => asStorageArea('sync')).toThrow();
    expect(asStorageKeys(undefined)).toBeNull();
    expect(asStorageKeys(['a', 'b'])).toEqual(['a', 'b']);
    expect(() => asStorageKeys([1])).toThrow();
    expect(() => asString(42)).toThrow();
    expect(() => asString('x'.repeat(10), 5)).toThrow();
    expect(asRect({ x: 1, y: 2, width: 3, height: 4 })).toEqual({ x: 1, y: 2, width: 3, height: 4 });
    expect(() => asRect({ x: 1, y: 2, width: Number.NaN, height: 4 })).toThrow();
  });
});
