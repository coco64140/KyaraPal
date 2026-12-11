type LockCallback<T> = (lock: { name: string } | null) => Promise<T> | T;

/**
 * Minimal Web Locks (navigator.locks.request) for hosts without it: exclusive locks per name,
 * queued in order, with `ifAvailable` handing `null` to the callback when the lock is held.
 */
export function installLocksPolyfill(g: { navigator?: { locks?: { request?: unknown } } }): void {
  if (g.navigator?.locks?.request) return;
  const tails = new Map<string, Promise<void>>();
  const held = new Set<string>();
  const request = async <T>(name: string, optsOrCb: { ifAvailable?: boolean } | LockCallback<T>, maybeCb?: LockCallback<T>): Promise<T> => {
    const opts = typeof optsOrCb === 'function' ? {} : optsOrCb || {};
    const cb = (typeof optsOrCb === 'function' ? optsOrCb : maybeCb) as LockCallback<T>;
    if (opts.ifAvailable && held.has(name)) return cb(null);
    const prev = tails.get(name) ?? Promise.resolve();
    let release!: () => void;
    const mine = new Promise<void>((r) => { release = r; });
    const tail = prev.then(() => mine);
    tails.set(name, tail);
    await prev;
    held.add(name);
    try {
      return await cb({ name });
    } finally {
      held.delete(name);
      release();
      if (tails.get(name) === tail) tails.delete(name);
    }
  };
  g.navigator = { ...(g.navigator || {}), locks: { request } };
}
