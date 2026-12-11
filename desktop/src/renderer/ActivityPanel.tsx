import React, { useMemo, useState } from 'react';
import { History, Sparkles } from 'lucide-react';
import type { AccountSnapshot, StoredBestPull } from '../shared/types';
import type { JournalItem } from '../../../src/types/journal';
import { classifyActivityHighlight, type ActivityHighlight, type ActivityHighlightTier } from './activity-highlights';
import type { InspectableCard } from './CardFoilModal';
import { useFoilTilt } from './useGameFeel';

interface ActivityPanelProps {
  accounts: AccountSnapshot[];
  onInspectCard?: (card: InspectableCard) => void;
}

type RarityFilter = 'ALL' | 'M' | 'L' | 'E';
type LogFilter = 'ALL' | 'IMPORTANT';

const RAR_RANK: Record<string, number> = { M: 6, L: 5, E: 4, R: 3, U: 2, C: 1 };
const RAR_FILTERS: Array<{ id: RarityFilter; label: string }> = [
  { id: 'ALL', label: 'Toutes' },
  { id: 'M', label: 'Mythique' },
  { id: 'L', label: 'Légendaire' },
  { id: 'E', label: 'Épique' }
];

const TIER_ROW_CLASS: Record<ActivityHighlightTier, string> = {
  none: '',
  mythic: 'journal-row--mythic',
  legendary: 'journal-row--legendary',
  'big-chakra': 'journal-row--chakra',
  'mega-chakra': 'journal-row--chakra-mega'
};

const TIER_PILL_CLASS: Record<ActivityHighlightTier, string> = {
  none: '',
  mythic: 'shiny-pill--mythic',
  legendary: 'shiny-pill--legendary',
  'big-chakra': 'shiny-pill--chakra',
  'mega-chakra': 'shiny-pill--mega-chakra'
};

const PullCardItem: React.FC<{
  pull: StoredBestPull & { accountName: string };
  idx: number;
  isMulti: boolean;
  onInspectCard?: (card: InspectableCard) => void;
}> = ({ pull: p, idx, isMulti, onInspectCard }) => {
  const rareRarity = p.rarity === 'M' || p.rarity === 'L' ? p.rarity : null;
  const isRare = rareRarity !== null;
  const tilt = useFoilTilt<HTMLDivElement>({ maxDeg: 5, enabled: isRare });
  const pullMod = p.rarity === 'M' ? 'pull-card--mythic km-foil-card' : p.rarity === 'L' ? 'pull-card--legendary km-foil-card km-foil-card--legendary' : '';
  const pullStyle = p.rarity === 'M' ? ({ '--shiny-delay': `${(idx % 5) * 1.15}s` } as React.CSSProperties) : undefined;

  return (
    <div
      ref={tilt.ref}
      className={`pull-card ${pullMod}`}
      style={pullStyle}
      role={isRare && onInspectCard ? 'button' : undefined}
      tabIndex={isRare && onInspectCard ? 0 : undefined}
      onPointerMove={tilt.onPointerMove}
      onPointerLeave={tilt.onPointerLeave}
      onClick={() => {
        if (rareRarity && onInspectCard) {
          onInspectCard({
            name: String(p.name || 'Carte'),
            rarity: rareRarity,
            image: p.image || null,
            medianPrice: typeof p.medianPrice === 'number' ? p.medianPrice : null,
            packName: p.packName || null,
            accountName: isMulti ? p.accountName : null
          });
        }
      }}
      onKeyDown={(e) => {
        if (rareRarity && onInspectCard && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onInspectCard({
            name: String(p.name || 'Carte'),
            rarity: rareRarity,
            image: p.image || null,
            medianPrice: typeof p.medianPrice === 'number' ? p.medianPrice : null,
            packName: p.packName || null,
            accountName: isMulti ? p.accountName : null
          });
        }
      }}
    >
      {p.image ? (
        <img src={p.image} alt={p.name} width={38} height={52} loading="lazy" decoding="async" />
      ) : (
        <div className="collection-card-tile__placeholder">{p.rarity}</div>
      )}
      <div className="pull-card__info">
        <div className="pull-card__name">
          <span className={`rarity-dot rarity-dot--${p.rarity}`} aria-hidden="true" />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.name}</span>
          {p.rarity === 'M' && <span className="shiny-tag shiny-tag--mythic">Mythique</span>}
        </div>
        <div className="pull-card__sub">
          {p.medianPrice ? `${p.medianPrice} ◆` : 'Prix N/A'} · {p.packName || 'Booster'}
          {isMulti ? ` · ${p.accountName}` : ''}
        </div>
      </div>
    </div>
  );
};

/** Clean drops gallery and readable recent player activity list. */
export const ActivityPanel: React.FC<ActivityPanelProps> = ({ accounts, onInspectCard }) => {
  const [rarityFilter, setRarityFilter] = useState<RarityFilter>('ALL');
  const [journalAccountId, setJournalAccountId] = useState<string>('ALL');
  const [logFilter, setLogFilter] = useState<LogFilter>('ALL');
  const isMulti = accounts.length >= 2;

  const bestPulls = useMemo(() => {
    const merged: Array<StoredBestPull & { accountName: string }> = [];
    for (const s of accounts) {
      const pulls = s.bestPulls.length ? s.bestPulls : s.dashboard?.bestPulls || [];
      for (const p of pulls) merged.push({ ...p, accountName: s.account.name });
    }
    return merged
      .filter((p) => rarityFilter === 'ALL' || p.rarity === rarityFilter)
      .sort((a, b) => (RAR_RANK[b.rarity ?? ''] || 0) - (RAR_RANK[a.rarity ?? ''] || 0) || Number(b.pulledAt || 0) - Number(a.pulledAt || 0))
      .slice(0, 40);
  }, [accounts, rarityFilter]);

  const journal = useMemo(() => {
    const rows: Array<JournalItem & { accountName: string; highlight: ActivityHighlight }> = [];
    for (const s of accounts) {
      if (journalAccountId !== 'ALL' && s.account.id !== journalAccountId) continue;
      for (const entry of s.journal || []) {
        const highlight = classifyActivityHighlight(entry);
        if (logFilter === 'IMPORTANT' && highlight.kind !== 'drop' && highlight.kind !== 'sale' && highlight.tier === 'none') {
          continue;
        }
        rows.push({ ...entry, accountName: s.account.name, highlight });
      }
    }
    return rows.sort((a, b) => Number(b.ts || 0) - Number(a.ts || 0)).slice(0, 70);
  }, [accounts, journalAccountId, logFilter]);

  return (
    <div className="split-2">
      <section className="panel activity-panel-col">
        <div className="panel__head">
          <h2 className="panel__title"><Sparkles size={14} color="var(--gold)" aria-hidden="true" /> Meilleurs Drops</h2>
          <div className="segmented-control">
            {RAR_FILTERS.map((r) => (
              <button
                key={r.id}
                type="button"
                aria-pressed={rarityFilter === r.id}
                className={`seg-btn ${rarityFilter === r.id ? 'is-active' : ''}`}
                onClick={() => setRarityFilter(r.id)}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
        {bestPulls.length === 0 ? (
          <div style={{ color: 'var(--mut)', padding: '14px 0', fontSize: 12.5 }}>
            Aucun drop rare enregistré pour l'instant.
          </div>
        ) : (
          <div className="pulls-grid">
            {bestPulls.map((p, idx) => (
              <PullCardItem
                key={`${p.characterId}-${p.pulledAt}-${idx}`}
                pull={p}
                idx={idx}
                isMulti={isMulti}
                onInspectCard={onInspectCard}
              />
            ))}
          </div>
        )}
      </section>

      <section className="panel activity-panel-col">
        <div className="panel__head">
          <h2 className="panel__title"><History size={14} color="var(--cyan)" aria-hidden="true" /> Activité récente</h2>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <div className="segmented-control">
              <button type="button" aria-pressed={logFilter === 'ALL'} className={`seg-btn ${logFilter === 'ALL' ? 'is-active' : ''}`} onClick={() => setLogFilter('ALL')}>
                Tout
              </button>
              <button type="button" aria-pressed={logFilter === 'IMPORTANT'} className={`seg-btn ${logFilter === 'IMPORTANT' ? 'is-active' : ''}`} onClick={() => setLogFilter('IMPORTANT')}>
                Ventes &amp; Drops
              </button>
            </div>
            {isMulti && (
              <select
                className="cockpit-drawer__select"
                value={journalAccountId}
                onChange={(e) => setJournalAccountId(e.target.value)}
                aria-label="Filtrer l'activité par compte"
              >
                <option value="ALL">Tous les comptes</option>
                {accounts.map((a) => (
                  <option key={a.account.id} value={a.account.id}>{a.account.name}</option>
                ))}
              </select>
            )}
          </div>
        </div>
        {journal.length === 0 ? (
          <div style={{ color: 'var(--mut)', padding: '14px 0', fontSize: 12.5 }}>En attente d'événements…</div>
        ) : (
          <div className="journal-list" role="log" aria-live="polite" aria-relevant="additions">
            {journal.map((entry, idx) => {
              const { highlight } = entry;
              const rowClass = TIER_ROW_CLASS[highlight.tier];
              const pillClass = TIER_PILL_CLASS[highlight.tier];
              const rowStyle =
                highlight.tier === 'mythic' || highlight.tier === 'mega-chakra'
                  ? ({ '--shiny-delay': `${(idx % 4) * 1.35}s` } as React.CSSProperties)
                  : undefined;

              return (
                <div key={`${entry.ts}-${idx}`} className={`journal-row ${rowClass}`} style={rowStyle}>
                  <span className="journal-row__msg">
                    <span className={`journal-dot journal-dot--${highlight.kind}`} aria-hidden="true" />
                    <span>
                      {isMulti && <b style={{ color: 'var(--fg)', marginRight: 5 }}>[{entry.accountName}]</b>}
                      {entry.message}
                    </span>
                  </span>
                  <span className="journal-row__right">
                    {highlight.badge && pillClass && <span className={`shiny-pill ${pillClass}`}>{highlight.badge}</span>}
                    <span className="journal-row__time">
                      {entry.ts ? new Date(entry.ts).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : ''}
                    </span>
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
