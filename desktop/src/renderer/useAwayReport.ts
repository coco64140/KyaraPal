import { useEffect, useMemo, useRef, useState } from 'react';
import type { AccountSnapshot } from '../shared/types';
import { buildAwayReport, takeVisit, type AwayReport, type Visit } from './away-report';

export const VISIT_KEY = 'kyarapal-last-visit';
const AWAY_MS = 60 * 60_000;
const SAVE_MS = 30_000;
/** Sales made while the app was closed are only found once each account has been read again. */
const SETTLE_MS = 10 * 60_000;

function readVisit(): Visit | null {
  try {
    const visit = JSON.parse(localStorage.getItem(VISIT_KEY) || 'null') as Visit | null;
    return visit && Number(visit.at) > 0 && visit.accounts ? visit : null;
  } catch {
    return null;
  }
}

/**
 * The player is there when they touch the window. After an hour without it, what happened since is kept
 * on screen until closed, and until then the last visit does not move.
 */
export function useAwayReport(accounts: AccountSnapshot[] | undefined): { report: AwayReport | null; close: () => void } {
  const [visit, setVisit] = useState<Visit | null>(null);
  const report = useMemo(() => (visit && accounts ? buildAwayReport(accounts, visit) : null), [visit, accounts]);
  const isReady = Boolean(accounts);
  const latest = useRef({ accounts, visit, isEmpty: true, backAt: 0, savedAt: 0 });
  Object.assign(latest.current, { accounts, visit, isEmpty: report?.isEmpty ?? true });

  const close = () => {
    localStorage.setItem(VISIT_KEY, JSON.stringify(takeVisit(latest.current.accounts || [])));
    latest.current.savedAt = Date.now();
    setVisit(null);
  };
  const closeRef = useRef(close);
  closeRef.current = close;

  useEffect(() => {
    if (!isReady) return;
    const onPresence = () => {
      const cur = latest.current;
      const now = Date.now();
      if (cur.visit) {
        if (cur.isEmpty && now - cur.backAt > SETTLE_MS) closeRef.current();
        return;
      }
      if (now - cur.savedAt < SAVE_MS) return;
      const last = readVisit();
      if (last && now - last.at >= AWAY_MS) {
        cur.backAt = now;
        setVisit(last);
      } else {
        closeRef.current();
      }
    };
    if (document.hasFocus()) onPresence();
    const events = ['focus', 'pointermove', 'pointerdown', 'keydown'] as const;
    for (const name of events) window.addEventListener(name, onPresence);
    return () => { for (const name of events) window.removeEventListener(name, onPresence); };
  }, [isReady]);

  return { report: report && !report.isEmpty ? report : null, close };
}
