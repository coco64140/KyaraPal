import React, { useEffect, useMemo, useState } from 'react';
import type { AccountSnapshot, AutoTradeConfig, AutoTradeStatus, CatalogCard, CatalogPayload } from '../shared/types';
import { AutoTradeBar } from './AutoTradeBar';
import type { InspectableCard } from './CardFoilModal';
import { CollectionDetailPane, type CardFilter } from './CollectionDetailPane';
import { buildMultiAccountCollections } from './collections-aggregator';
import { num } from './ui';

interface CollectionsPanelProps {
  accounts: AccountSnapshot[];
  selectedAccountId: string | null;
  autoTradeConfig?: AutoTradeConfig;
  autoTradeStatus?: AutoTradeStatus;
  onLoadCatalog: () => Promise<CatalogPayload>;
  onUpdateAutoTrade: (patch: Partial<AutoTradeConfig>) => void;
  onRunAutoTrades: () => void;
  onInspectCard: (card: InspectableCard) => void;
}

type StatusFilter = 'all' | 'complete' | 'near' | 'incomplete';
type SortMode = 'pct' | 'near' | 'name';

/** Kept between tab switches so the screen paints at once while the catalog refreshes. */
let lastCatalog: CatalogCard[] = [];

/** Series on the left, the selected album on the right, cross-account trades at the bottom. */
export const CollectionsPanel: React.FC<CollectionsPanelProps> = ({
  accounts,
  selectedAccountId,
  autoTradeConfig,
  autoTradeStatus,
  onLoadCatalog,
  onUpdateAutoTrade,
  onRunAutoTrades,
  onInspectCard
}) => {
  const [catalog, setCatalog] = useState<CatalogCard[]>(lastCatalog);
  const [loading, setLoading] = useState(true);
  const [excludedIds, setExcludedIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('near');
  const [selectedSeries, setSelectedSeries] = useState<string | null>(null);
  const [cardFilter, setCardFilter] = useState<CardFilter>('all');
  const [showLimit, setShowLimit] = useState(80);

  const syncedAccountsKey = accounts.map((a) => `${a.account.id}:${a.ownedIds?.length ?? 0}`).join(',');

  const loadCatalog = async () => {
    setLoading(true);
    try {
      const payload = await onLoadCatalog();
      lastCatalog = Array.isArray(payload?.items) ? payload.items : [];
      setCatalog(lastCatalog);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadCatalog();
  }, [syncedAccountsKey]);

  const primaryAccountId = selectedAccountId || accounts[0]?.account.id || null;
  const isMulti = accounts.length >= 2;

  const report = useMemo(() => {
    const included = accounts.map((a) => a.account.id).filter((id) => !excludedIds.includes(id));
    return buildMultiAccountCollections(catalog, accounts, included, primaryAccountId);
  }, [catalog, accounts, excludedIds, primaryAccountId]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = report.collections.filter((col) => {
      if (statusFilter === 'complete' && !col.isComplete) return false;
      if (statusFilter === 'near' && (col.isComplete || col.completionPct < 80)) return false;
      if (statusFilter === 'incomplete' && col.isComplete) return false;
      return !q || col.series.toLowerCase().includes(q) || col.cards.some((c) => c.name.toLowerCase().includes(q));
    });
    return list.sort((a, b) => {
      if (sortMode === 'name') return a.series.localeCompare(b.series, 'fr');
      if (a.isComplete !== b.isComplete) return (sortMode === 'near') === a.isComplete ? 1 : -1;
      const byPct = b.completionPct - a.completionPct;
      if (sortMode === 'near') return byPct || (a.total - a.combinedOwned) - (b.total - b.combinedOwned);
      return byPct || b.total - a.total;
    });
  }, [report.collections, search, statusFilter, sortMode]);

  const active = visible.find((c) => c.series === selectedSeries) || visible[0] || null;

  const toggleAccount = (id: string) => {
    setExcludedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      const stillIncluded = accounts.some((a) => a.account.id !== id && !prev.includes(a.account.id));
      return stillIncluded ? [...prev, id] : prev;
    });
  };

  if (catalog.length === 0) {
    return (
      <div className="pane">
        {loading ? (
          <p className="sub">Chargement du catalogue Kyara…</p>
        ) : (
          <div className="stack">
            <p>Le catalogue apparaîtra ici après la première synchronisation d'un compte.</p>
            <button type="button" className="btn" onClick={() => void loadCatalog()}>Réessayer</button>
          </div>
        )}
      </div>
    );
  }

  const { summary } = report;

  return (
    <div className="view view--collection">
      <div className="series">
        <div className="series__tools">
          <input
            className="input"
            type="search"
            placeholder="Série ou carte"
            aria-label="Rechercher une série ou une carte"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setShowLimit(80); }}
          />
          <div className="series__filters">
            <select className="select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as StatusFilter)} aria-label="Filtrer les séries">
              <option value="all">Toutes ({summary.totalSeries})</option>
              <option value="near">Presque finies ({summary.nearCompleteSeriesCount})</option>
              <option value="incomplete">En cours ({summary.totalSeries - summary.completedSeriesCount})</option>
              <option value="complete">Complètes ({summary.completedSeriesCount})</option>
            </select>
            <select className="select" value={sortMode} onChange={(e) => setSortMode(e.target.value as SortMode)} aria-label="Trier les séries">
              <option value="near">Bientôt finies</option>
              <option value="pct">Plus avancées</option>
              <option value="name">Par nom</option>
            </select>
          </div>
        </div>

        <div className="series__list scroll">
          {visible.length === 0 && <p className="sub pref">Aucune série trouvée.</p>}
          {visible.slice(0, showLimit).map((col) => (
            <button
              key={col.series}
              type="button"
              className="serie"
              aria-current={col.series === active?.series}
              onClick={() => setSelectedSeries(col.series)}
            >
              <span className="serie__top">
                <span className="cut" title={col.series}>{col.series}</span>
                <span className={col.isComplete ? 'ok num' : 'mut num'}>{col.combinedOwned} sur {col.total}</span>
              </span>
              <span className="prog">
                <i className={col.isComplete ? 'is-done' : undefined} style={{ width: `${(col.primaryOwned / Math.max(1, col.total)) * 100}%` }} />
                <i className={`is-other ${col.isComplete ? 'is-done' : ''}`} style={{ width: `${(col.addedByOtherAccounts / Math.max(1, col.total)) * 100}%` }} />
              </span>
            </button>
          ))}
          {visible.length > showLimit && (
            <button type="button" className="btn" onClick={() => setShowLimit((n) => n + 80)}>
              Voir plus ({visible.length - showLimit})
            </button>
          )}
        </div>

        <div className="series__foot">
          {isMulti && accounts.map((snap) => (
            <label key={snap.account.id} className="check">
              <input type="checkbox" checked={!excludedIds.includes(snap.account.id)} onChange={() => toggleAccount(snap.account.id)} />
              <span className="grow cut">{snap.account.name}</span>
              <span className="mut">{num(snap.ownedIds?.length ?? 0)}</span>
            </label>
          ))}
          <div className="check sub">
            <span className="grow">{num(summary.combinedUniqueCards)} sur {num(summary.totalCards)} cartes</span>
            <button type="button" className="link" disabled={loading} onClick={() => void loadCatalog()}>Actualiser</button>
          </div>
        </div>
      </div>

      <div className="album">
        {active ? (
          <CollectionDetailPane
            key={active.series}
            collection={active}
            isMulti={isMulti}
            cardFilter={cardFilter}
            onChangeCardFilter={setCardFilter}
            onInspectCard={onInspectCard}
          />
        ) : (
          <div className="album__scroll" />
        )}
        {isMulti && (
          <AutoTradeBar
            accounts={accounts}
            config={autoTradeConfig}
            status={autoTradeStatus}
            onUpdateConfig={onUpdateAutoTrade}
            onRunNow={onRunAutoTrades}
          />
        )}
      </div>
    </div>
  );
};
