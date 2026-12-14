import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { CardThumb } from './ui';
import type { AccountSnapshot, StoredBestPull } from '../shared/types';
import type { InspectableCard } from './CardSheet';
import { playDropChime } from './sound-fx';

export interface LiveRareDrop {
  key: string;
  rarity: 'M' | 'L';
  pulledAt: number;
  accountName: string;
  card: InspectableCard;
}

function buildPullSeenKey(accountId: string, p: StoredBestPull): string {
  const occ = Number(p?.occurrenceIndex ?? 0);
  if (p?.pullId) return `${accountId}:pid:${p.pullId}:${p?.characterId ?? ''}:${occ}`;
  return `${accountId}:${p?.characterId ?? ''}:${p?.pulledAt ?? ''}:${occ}`;
}

/** Extracts newly arrived Mythic or Legendary drops across accounts while marking them seen. */
export function detectNewRareDrops(accounts: AccountSnapshot[], seenKeys: Set<string>): LiveRareDrop[] {
  const out: LiveRareDrop[] = [];
  for (const snap of accounts) {
    const pulls: StoredBestPull[] = snap.bestPulls.length ? snap.bestPulls : snap.dashboard?.bestPulls || [];
    for (const p of pulls) {
      if (p?.rarity !== 'M' && p?.rarity !== 'L') continue;
      const key = buildPullSeenKey(snap.account.id, p);
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      if (p?.isManual) continue;
      out.push({
        key,
        rarity: p.rarity,
        pulledAt: Number(p.pulledAt || Date.now()),
        accountName: snap.account.name,
        card: {
          characterId: Number(p.characterId),
          name: String(p.name || 'Carte rare'),
          rarity: p.rarity,
          image: p.image || null,
          medianPrice: typeof p.medianPrice === 'number' ? p.medianPrice : null,
          packName: p.packName || null,
          series: p.series || null,
          accountName: accounts.length >= 2 ? snap.account.name : null
        }
      });
    }
  }
  return out;
}

interface DropToastHostProps {
  accounts: AccountSnapshot[];
  soundEnabled: boolean;
  onInspectCard: (card: InspectableCard) => void;
}

/** Floating bottom-right live rare drop stack clickable to inspect in 3D. */
export const DropToastHost: React.FC<DropToastHostProps> = ({
  accounts,
  soundEnabled,
  onInspectCard
}) => {
  const seenKeysRef = useRef<Set<string>>(new Set());
  const seededRef = useRef(false);
  const timersRef = useRef<Map<string, number>>(new Map());
  const [toasts, setToasts] = useState<LiveRareDrop[]>([]);

  const dismiss = (key: string) => {
    const t = timersRef.current.get(key);
    if (t) {
      window.clearTimeout(t);
      timersRef.current.delete(key);
    }
    setToasts((prev) => prev.filter((item) => item.key !== key));
  };

  const enqueueToast = (drop: LiveRareDrop, playChime: boolean) => {
    setToasts((prev) => [drop, ...prev.filter((d) => d.key !== drop.key)].slice(0, 3));
    if (playChime && soundEnabled) {
      playDropChime(drop.rarity);
    }
    const existingTimer = timersRef.current.get(drop.key);
    if (existingTimer) window.clearTimeout(existingTimer);
    const ttl = drop.rarity === 'M' ? 8500 : 6000;
    const timer = window.setTimeout(() => dismiss(drop.key), ttl);
    timersRef.current.set(drop.key, timer);
  };

  useEffect(() => {
    if (!seededRef.current) {
      detectNewRareDrops(accounts, seenKeysRef.current);
      seededRef.current = true;
      return;
    }
    const fresh = detectNewRareDrops(accounts, seenKeysRef.current);
    if (fresh.length === 0) return;

    const latest = fresh.slice(0, 3);
    latest.forEach((drop, idx) => enqueueToast(drop, idx === 0));
  }, [accounts, soundEnabled]);

  useEffect(() => {
    const onPreviewToast = (ev: Event) => {
      const detail = (ev as CustomEvent).detail as Partial<LiveRareDrop> | undefined;
      const key = detail?.key || `preview-${Date.now()}`;
      const card: InspectableCard = detail?.card || {
        characterId: 101,
        name: 'Yuuta Okkotsu',
        rarity: 'M',
        medianPrice: 3650,
        packName: 'Shōnen Mix',
        series: 'Jujutsu Kaisen',
        accountName: 'Main Account',
        image: accounts[0]?.bestPulls?.[0]?.image || null
      };
      enqueueToast(
        {
          key,
          rarity: card.rarity === 'L' ? 'L' : 'M',
          pulledAt: Date.now(),
          accountName: detail?.accountName || card.accountName || 'Main Account',
          card
        },
        false
      );
    };
    window.addEventListener('km:preview-drop-toast', onPreviewToast);
    return () => {
      window.removeEventListener('km:preview-drop-toast', onPreviewToast);
      for (const timer of timersRef.current.values()) window.clearTimeout(timer);
      timersRef.current.clear();
    };
  }, [accounts]);

  if (toasts.length === 0) return null;

  return (
    <div className="toasts" role="region" aria-live="polite" aria-label="Nouveaux tirages rares">
      {toasts.map((drop) => (
        <div key={drop.key} className="toast" data-rarity={drop.rarity}>
          <button
            type="button"
            className="toast__main"
            onClick={() => {
              onInspectCard(drop.card);
              dismiss(drop.key);
            }}
          >
            <CardThumb characterId={drop.card.characterId} rarity={drop.rarity} image={drop.card.image} />
            <span className="grow">
              <span className="row__name cut">{drop.card.name}</span>
              <span className="sub">
                <span className="rarity">{drop.rarity === 'M' ? 'Mythique' : 'Légendaire'}</span>
                {drop.card.medianPrice ? `, ${drop.card.medianPrice.toLocaleString('fr-FR')} ◆` : ''}, {drop.accountName}
              </span>
            </span>
          </button>
          <button type="button" className="icon" aria-label="Fermer la notification" onClick={() => dismiss(drop.key)}>
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
};
