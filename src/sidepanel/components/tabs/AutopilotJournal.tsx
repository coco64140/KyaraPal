import React, { useState, useMemo } from 'react';
import type { BuyHistoryItem, JournalItem, JournalType } from '../../../types/journal';
import { t } from '../../../lib/i18n';

export interface AutopilotJournalProps {
  journal: JournalItem[];
  buyHistory?: BuyHistoryItem[];
  onClear: () => void;
  onClearBuys?: () => void;
}

type JournalFilterKey = 'all' | 'buy' | 'sell' | 'recycle' | 'booster' | 'market';

function formatJournalTimestamp(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }) + ' ' +
    d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

function escapeCsvCell(val: unknown): string {
  const s = (val !== null && typeof val === 'object' ? JSON.stringify(val) : String(val ?? '')).replace(/"/g, '""');
  return `"${s}"`;
}

function downloadCsvFile(filename: string, rows: Array<JournalItem | BuyHistoryItem>): void {
  const header = ['Date', 'Type', 'Message', 'Carte', 'Rarete', 'Prix'].map(escapeCsvCell).join(';');
  const lines = rows.map((item) => {
    const type = 'type' in item ? item.type : 'buy';
    const d = (('details' in item && item.details) || item) as { name?: unknown; rarity?: unknown; price?: unknown };
    return [
      new Date(item.ts).toISOString(),
      type,
      item.message,
      d?.name || '',
      d?.rarity || '',
      d?.price ?? ''
    ].map(escapeCsvCell).join(';');
  });
  const blob = new Blob([`\uFEFF${header}\n${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

const JournalIcon: React.FC<{ type: JournalType }> = ({ type }) => {
  switch (type) {
    case 'sell':
      return (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <line x1="12" y1="1" x2="12" y2="23" />
          <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
        </svg>
      );
    case 'recycle':
      return (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <polyline points="23 4 23 10 17 10" />
          <polyline points="1 20 1 14 7 14" />
          <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
        </svg>
      );
    case 'booster':
      return (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <polyline points="21 8 21 21 3 21 3 8" />
          <rect x="1" y="3" width="22" height="5" />
          <line x1="10" y1="12" x2="14" y2="12" />
        </svg>
      );
    case 'market':
      return (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="9" cy="21" r="1" />
          <circle cx="20" cy="21" r="1" />
          <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
        </svg>
      );
    case 'mission':
      return (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M9 11l3 3L22 4" />
          <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
        </svg>
      );
    case 'afk':
      return (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
        </svg>
      );
    case 'error':
      return (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="10" />
          <line x1="12" y1="8" x2="12" y2="12" />
          <line x1="12" y1="16" x2="12.01" y2="16" />
        </svg>
      );
    default:
      return (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="10" />
          <line x1="12" y1="16" x2="12" y2="12" />
          <line x1="12" y1="8" x2="12.01" y2="8" />
        </svg>
      );
  }
};

const normalizeCategory = (type: JournalType): JournalType => {
  if (type === 'sold') return 'sell';
  if (type === 'open') return 'booster';
  if (type === 'buy') return 'market';
  if (type === 'claim') return 'mission';
  return type;
};

const badgeLabelMap: Record<JournalType, string> = {
  sell: 'VENTE',
  sold: 'VENDU',
  recycle: 'RECYCL.',
  booster: 'PACK',
  open: 'PACK',
  market: 'MARCHÉ',
  buy: 'ACHAT',
  mission: 'MISSION',
  claim: 'MISSION',
  afk: 'AFK',
  error: 'ERREUR',
  warn: 'AVIS',
  info: 'INFO',
  success: 'SUCCÈS'
};

export const AutopilotJournal: React.FC<AutopilotJournalProps> = ({ journal, buyHistory = [], onClear, onClearBuys }) => {
  const [filter, setFilter] = useState<JournalFilterKey>('all');

  const buyItemsAsJournal = useMemo<JournalItem[]>(() => {
    if (buyHistory.length > 0) {
      return buyHistory.map((b) => ({
        id: b.id,
        ts: b.ts,
        type: 'buy' as JournalType,
        message: b.message,
        details: b
      }));
    }
    return journal.filter((j) => j.type === 'buy');
  }, [buyHistory, journal]);

  const counts = useMemo(() => {
    return {
      all: journal.length,
      buy: buyItemsAsJournal.length,
      sell: journal.filter((j) => normalizeCategory(j.type) === 'sell').length,
      recycle: journal.filter((j) => normalizeCategory(j.type) === 'recycle').length,
      booster: journal.filter((j) => normalizeCategory(j.type) === 'booster').length,
      market: journal.filter((j) => normalizeCategory(j.type) === 'market').length
    };
  }, [journal, buyItemsAsJournal]);

  const totalSpent = useMemo(
    () => buyHistory.reduce((acc, b) => acc + (Number.isFinite(Number(b.price)) ? Number(b.price) : 0), 0),
    [buyHistory]
  );

  const filteredJournal = useMemo(() => {
    if (filter === 'buy') return buyItemsAsJournal;
    if (filter === 'all') return journal;
    return journal.filter((item) => normalizeCategory(item.type) === filter);
  }, [journal, buyItemsAsJournal, filter]);

  const filterButtons: Array<{ key: JournalFilterKey; label: string }> = [
    { key: 'all', label: 'Tout' },
    { key: 'buy', label: 'Achats' },
    { key: 'sell', label: 'Ventes' },
    { key: 'recycle', label: 'Recyclage' },
    { key: 'booster', label: 'Boosters' },
    { key: 'market', label: 'Marché' }
  ];

  const hasAnyRows = journal.length > 0 || buyItemsAsJournal.length > 0;

  return (
    <div className="card card--journal card--compact">
      <div className="card__header">
        <div className="journal-title-wrap">
          <span className="kanji-box kanji-box--sm kanji-box--acc" aria-hidden="true">誌</span>
          <h3 className="card__title">
            {t('journalTitle')}
            {journal.length > 0 && <span className="counter-pill">{journal.length}</span>}
          </h3>
        </div>
        {hasAnyRows && (
          <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
            {filteredJournal.length > 0 && (
              <button
                type="button"
                onClick={() => downloadCsvFile(`kyara-${filter === 'buy' ? 'achats' : 'journal'}.csv`, filteredJournal)}
                className="btn btn--ghost btn--xs"
                title="Exporter l'historique affiché en CSV"
              >
                CSV
              </button>
            )}
            <button
              type="button"
              onClick={filter === 'buy' && onClearBuys ? onClearBuys : onClear}
              className="btn btn--ghost btn--xs"
            >
              {t('clear')}
            </button>
          </div>
        )}
      </div>

      {hasAnyRows && (
        <div className="journal-filters" role="group" aria-label="Filtrer le journal d'activité">
          {filterButtons.map(({ key, label }) => {
            const count = counts[key];
            const isActive = filter === key;
            return (
              <button
                key={key}
                type="button"
                className={`journal-filter-pill ${isActive ? 'is-active' : ''}`}
                onClick={() => setFilter(key)}
              >
                {label} ({count})
              </button>
            );
          })}
        </div>
      )}

      {filter === 'buy' && buyHistory.length > 0 && (
        <div className="mono-stat" style={{ fontSize: '10.5px', color: 'var(--mut)', padding: '0 2px 6px' }}>
          Historique persistant : {buyHistory.length} achat(s) · Total : {totalSpent} ◆
        </div>
      )}

      <ul className="journal-list">
        {filteredJournal.length === 0 ? (
          <li className="journal-empty">
            {!hasAnyRows ? t('journalEmpty') : 'Aucune entrée dans cette catégorie.'}
          </li>
        ) : (
          filteredJournal.slice(0, 200).map((item, idx) => {
            const cat = normalizeCategory(item.type);
            const badgeLabel = badgeLabelMap[item.type] || badgeLabelMap[cat] || 'INFO';
            return (
              <li key={`${item.id || item.ts}-${idx}`} className={`journal-item journal-item--${cat}`}>
                <div className="journal-item__lead">
                  <span className={`journal-badge journal-badge--${cat}`}>
                    <JournalIcon type={cat} />
                    <span className="journal-badge__text">{badgeLabel}</span>
                  </span>
                  <span className="journal-item__msg">{item.message}</span>
                </div>
                <time className="journal-time" title={new Date(item.ts).toLocaleString('fr-FR')}>
                  {formatJournalTimestamp(item.ts)}
                </time>
              </li>
            );
          })
        )}
      </ul>
    </div>
  );
};
