import type { JournalItem } from '../../../../src/types/journal';
import { classifyActivityHighlight, type ActivityHighlight } from '../activity-highlights';
import type { AccountSnapshot } from '../../shared/types';

export interface JournalLine {
  ts: number;
  message: string;
  /** Every account that did it, without repeats. */
  accounts: string[];
  /** How many journal entries this line stands for. */
  count: number;
  gain: number;
  kind: ActivityHighlight['kind'];
}

const MERGE_MS = 10 * 60_000;

/** Newest first. The same message repeated within ten minutes, on one or several accounts, is one line. */
export function journalLines(accounts: AccountSnapshot[], limit: number): JournalLine[] {
  const entries = accounts
    .flatMap((snap) => (snap.journal || []).map((entry: JournalItem) => ({ entry, name: snap.account.name })))
    .sort((a, b) => Number(b.entry.ts || 0) - Number(a.entry.ts || 0));
  const lines: JournalLine[] = [];
  for (const { entry, name } of entries) {
    const ts = Number(entry.ts || 0);
    const message = String(entry.message || '');
    const { kind, chakraGain } = classifyActivityHighlight(entry);
    const same = lines.find((l) => l.message === message && l.ts - ts <= MERGE_MS);
    if (same) {
      same.count += 1;
      same.gain += chakraGain ?? 0;
      if (!same.accounts.includes(name)) same.accounts.push(name);
    } else if (lines.length < limit) {
      lines.push({ ts, message, accounts: [name], count: 1, gain: chakraGain ?? 0, kind });
    } else if (lines[limit - 1].ts - ts > MERGE_MS) {
      break;
    }
  }
  return lines;
}
