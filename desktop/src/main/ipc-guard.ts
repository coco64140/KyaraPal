/**
 * IPC trust boundary helpers. Every renderer message is untrusted input: kyara.games is a
 * third-party site, so the main process derives identity from the sender, never from the payload.
 */

export type ViewRole = 'kyara' | 'games' | 'cockpit';

export interface SenderFrameInfo {
  url: string;
  isTopFrame: boolean;
  /** Security origin computed by Chromium; differs from the URL for data: documents with a base URL. */
  origin?: string;
}

export function isKyaraHttpsUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && (u.hostname === 'kyara.games' || u.hostname.endsWith('.kyara.games'));
  } catch {
    return false;
  }
}

export function isExtensionBundleUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'km-ext:' && u.hostname === 'bundle';
  } catch {
    return false;
  }
}

/**
 * A top-level kyara.games document: either a real https page, or the lightweight background host
 * (a data: document the main process loads with a kyara.games base URL, see account-views.ts).
 * Pages cannot reach the latter themselves: top-level data: navigations are blocked.
 */
export function isKyaraTopDocument(frame: SenderFrameInfo): boolean {
  if (!frame.isTopFrame) return false;
  if (isKyaraHttpsUrl(frame.url)) return true;
  return frame.url.startsWith('data:') && typeof frame.origin === 'string' && isKyaraHttpsUrl(`${frame.origin}/`);
}

/**
 * Mirrors the preload policy: the chrome shim is only handed to top-level kyara.games documents
 * and to km-ext://bundle frames, so only those frames may speak for an account.
 */
export function isTrustedViewFrame(role: ViewRole, frame: SenderFrameInfo | null | undefined): boolean {
  if (!frame) return false;
  if (isExtensionBundleUrl(frame.url)) return true;
  if (role === 'cockpit') return false;
  return isKyaraTopDocument(frame);
}

/** The desktop shell is our own file:// renderer, loaded in the main window top frame only. */
export function isTrustedShellFrame(frame: SenderFrameInfo | null | undefined, rendererUrl: string): boolean {
  if (!frame || !frame.isTopFrame) return false;
  const strip = (u: string) => u.split(/[?#]/)[0];
  return strip(frame.url) === strip(rendererUrl);
}

export function asString(value: unknown, maxLen = 2048): string {
  if (typeof value !== 'string') throw new TypeError('expected string');
  if (value.length > maxLen) throw new RangeError('string too long');
  return value;
}

export function asOptionalString(value: unknown, maxLen = 2048): string | undefined {
  return value === undefined || value === null ? undefined : asString(value, maxLen);
}

export function asRecord(value: unknown): Record<string, unknown> {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) throw new TypeError('expected object');
  return value as Record<string, unknown>;
}

export function asStorageArea(value: unknown): 'local' | 'session' {
  if (value === 'local' || value === 'session') return value;
  throw new TypeError('invalid storage area');
}

/** chrome.storage keys: null (all), a key, a key list, or a defaults object. */
export function asStorageKeys(value: unknown): string | string[] | Record<string, unknown> | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'string') return asString(value, 256);
  if (Array.isArray(value)) return value.map((k) => asString(k, 256));
  return asRecord(value);
}

export function asFiniteNumber(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new TypeError('expected finite number');
  return value;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function asRect(value: unknown): Rect {
  const r = asRecord(value);
  return {
    x: asFiniteNumber(r.x),
    y: asFiniteNumber(r.y),
    width: asFiniteNumber(r.width),
    height: asFiniteNumber(r.height)
  };
}
