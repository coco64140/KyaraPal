import { useEffect, useMemo, useState } from 'react';
import { isAndroid } from './android-host';
import { notesSince, type ReleaseNote } from './release-notes';
import { VISIT_KEY } from './useAwayReport';

const KEY = 'kyarapal-news-seen';

/** Last version whose notes were closed. Empty for a player who comes from a version without notes, null for a new one. */
function readSeen(): string | null {
  try {
    return localStorage.getItem(KEY) ?? (localStorage.getItem(VISIT_KEY) ? '' : null);
  } catch {
    return null;
  }
}

/** What changed since the player last looked: shown once after an update, never on a first install. */
export function useReleaseNotes(version: string | undefined): { notes: ReleaseNote[]; open: () => void; close: () => void } {
  const [seen, setSeen] = useState(readSeen);
  const [isReopened, setIsReopened] = useState(false);
  const notes = useMemo(
    () => (version ? notesSince(version, isReopened ? '' : seen ?? version) : [])
      .map((n) => ({ ...n, added: n.added.filter((a) => !a.onlyOnPhone || isAndroid()) })),
    [version, seen, isReopened]
  );
  const close = () => {
    setIsReopened(false);
    if (!version) return;
    try {
      localStorage.setItem(KEY, version);
    } catch { /* shown again next time */ }
    setSeen(version);
  };
  const isNewPlayer = Boolean(version) && seen === null;
  useEffect(() => {
    if (isNewPlayer) close();
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [isNewPlayer]);
  return { notes, open: () => setIsReopened(true), close };
}
