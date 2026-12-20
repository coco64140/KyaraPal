import React, { useEffect, useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { CatalogCard } from '../../shared/types';
import { AutoTradeBar } from '../AutoTradeBar';
import { ownersLabel } from '../CollectionDetailPane';
import { buildMultiAccountCollections, type AggregatedCollection } from '../collections-aggregator';
import { goalLabel } from '../goals-report';
import { CardTile, Dialog, num, plural, Seg } from '../ui';
import { AccountSelect, PageHead, type NextApp } from './parts';

type Shown = 'all' | 'missing';
type Sort = 'near' | 'pct' | 'name';

const SERIES_STEP = 10;
const CARDS_STEP = 12;

/** Kept between visits so the screen paints at once while the catalog refreshes. */
let lastCatalog: CatalogCard[] = [];

const GoalDialog: React.FC<{ app: NextApp; series: string; onClose: () => void }> = ({ app, series, onClose }) => {
  const accounts = app.data.accounts.filter((a) => !a.needsLogin);
  const [accountId, setAccountId] = useState((accounts.find((a) => a.account.id === app.selected.account.id) ?? accounts[0])?.account.id ?? '');
  const snap = accounts.find((a) => a.account.id === accountId);
  const old = snap?.settings.goal;
  return (
    <Dialog title={`Finir ${series}`} onClose={onClose}>
      <p>Le pilote achètera les cartes manquantes, à 10 % au plus au-dessus de leur prix habituel, et mettra les autres achats en pause.</p>
      {accounts.length > 1 && <AccountSelect accounts={accounts} value={accountId} label="Compte qui prend cet objectif" onChange={setAccountId} />}
      {old && <p className="warn">Cet objectif remplacera celui en cours : {goalLabel(old)}.</p>}
      <div className="modal__foot">
        <button type="button" className="btn" onClick={onClose}>Annuler</button>
        <button
          type="button" className="btn btn--primary" disabled={!snap}
          onClick={() => {
            app.patch(accountId, { goal: { kind: 'series', series } });
            app.refresh(accountId);
            app.openAccount(accountId);
          }}
        >
          En faire mon objectif
        </button>
      </div>
    </Dialog>
  );
};

const Series: React.FC<{
  app: NextApp; collection: AggregatedCollection; query: string; shown: Shown; isMulti: boolean; onFinish: () => void;
}> = ({ app, collection, query, shown, isMulti, onFinish }) => {
  const [isOpen, setIsOpen] = useState(false);
  // A search on the name of the series shows all of it, a search on a card shows that card.
  const isSeriesMatch = collection.series.toLowerCase().includes(query);
  const cards = collection.cards.filter((c) => (shown === 'all' || !c.isOwnedCombined) && (isSeriesMatch || c.name.toLowerCase().includes(query)));
  const visible = isOpen ? cards : cards.slice(0, CARDS_STEP);
  return (
    <section className="nx-panel nx-series">
      <div className="nx-title">
        <div className="nx-series__name">
          <h2 className="cut">{collection.series}</h2>
          <span className="sub">{num(collection.combinedOwned)} sur {num(collection.total)}</span>
          <span className="prog prog--big" aria-hidden="true"><i className="is-done" style={{ width: `${collection.completionPct}%` }} /></span>
        </div>
        {collection.isComplete ? <span className="ok">Complète</span> : (
          <button type="button" className="nx-link" aria-label={`Finir la série ${collection.series}`} onClick={onFinish}>Finir la série<ChevronRight size={16} aria-hidden="true" /></button>
        )}
      </div>
      <div className="cards">
        {visible.map((c) => (
          <CardTile
            key={c.id} name={c.name} rarity={c.rarity} image={c.image} sub={ownersLabel(c, isMulti)} missing={!c.isOwnedCombined}
            onClick={() => app.inspect({ characterId: c.id, name: c.name, rarity: c.rarity, image: c.image, series: collection.series })}
          />
        ))}
      </div>
      {cards.length > visible.length && <button type="button" className="btn" onClick={() => setIsOpen(true)}>Voir les {num(cards.length)} cartes</button>}
    </section>
  );
};

/** Every series on one page, the closest to the end first. */
export const CollectionScreen: React.FC<{ app: NextApp }> = ({ app }) => {
  const { accounts, config, autoTradeStatus } = app.data;
  const [catalog, setCatalog] = useState(lastCatalog);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState<Shown>('all');
  const [sort, setSort] = useState<Sort>('near');
  const [accountId, setAccountId] = useState('ALL');
  const [limit, setLimit] = useState(SERIES_STEP);
  const [finishing, setFinishing] = useState<string | null>(null);

  const load = async () => {
    setIsLoading(true);
    try {
      lastCatalog = (await app.loadCatalog())?.items ?? [];
      setCatalog(lastCatalog);
    } finally {
      setIsLoading(false);
    }
  };
  const syncKey = accounts.map((a) => `${a.account.id}:${a.ownedIds?.length ?? 0}`).join(',');
  useEffect(() => {
    void load();
    // The catalog only changes when an account has been read again.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [syncKey]);

  const included = useMemo(() => accounts.filter((a) => accountId === 'ALL' || a.account.id === accountId), [accounts, accountId]);
  const report = useMemo(
    () => buildMultiAccountCollections(catalog, accounts, included.map((a) => a.account.id), included[0]?.account.id),
    [catalog, accounts, included]
  );
  const query = search.trim().toLowerCase();
  const series = useMemo(() => report.collections
    .filter((c) => shown === 'all' || !c.isComplete)
    .filter((c) => c.series.toLowerCase().includes(query) || c.cards.some((card) => (shown === 'all' || !card.isOwnedCombined) && card.name.toLowerCase().includes(query)))
    .sort((a, b) => {
      if (sort === 'name') return a.series.localeCompare(b.series, 'fr');
      if (a.isComplete !== b.isComplete) return (sort === 'near') === a.isComplete ? 1 : -1;
      return b.completionPct - a.completionPct || (sort === 'near' ? a.total - b.total : b.total - a.total);
    }), [report, shown, sort, query]);
  const { summary } = report;

  return (
    <>
      <PageHead
        title="Collection"
        intro={catalog.length > 0
          ? `${num(summary.combinedUniqueCards)} cartes sur ${num(summary.totalCards)}, ${plural(summary.completedSeriesCount, 'série complète', 'séries complètes')}. Clique sur une carte pour voir son prix, la vendre ou l'acheter.`
          : 'Toutes les cartes de Kyara, série par série.'}
      />
      {catalog.length === 0 ? (
        <section className="nx-panel nx-calm">
          {isLoading ? 'Chargement du catalogue Kyara…' : (
            <>Le catalogue apparaîtra ici après la première synchronisation d'un compte.<button type="button" className="btn" onClick={() => void load()}>Réessayer</button></>
          )}
        </section>
      ) : (
        <>
          <div className="nx-tools">
            <input
              className="input" type="search" placeholder="Série ou carte" aria-label="Rechercher une série ou une carte" value={search}
              onChange={(e) => { setSearch(e.target.value); setLimit(SERIES_STEP); }}
            />
            <Seg label="Cartes affichées" value={shown} options={[['all', 'Toutes'], ['missing', 'Manquantes']]} onChange={setShown} />
            <select className="select" aria-label="Trier les séries" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
              <option value="near">Bientôt finies</option>
              <option value="pct">Plus avancées</option>
              <option value="name">Par nom</option>
            </select>
            {accounts.length > 1 && <AccountSelect accounts={accounts} value={accountId} label="Comptes affichés" hasAll onChange={setAccountId} />}
          </div>
          {series.length === 0 && <section className="nx-panel nx-calm"><b>Aucune carte trouvée</b>Essaie un autre nom.</section>}
          {series.slice(0, limit).map((c) => (
            <Series key={c.series} app={app} collection={c} query={query} shown={shown} isMulti={included.length > 1} onFinish={() => setFinishing(c.series)} />
          ))}
          {series.length > limit && (
            <button type="button" className="btn nx-more" onClick={() => setLimit((n) => n + SERIES_STEP)}>Voir plus de séries ({num(series.length - limit)})</button>
          )}
        </>
      )}
      {accounts.length > 1 && (
        <section className="nx-panel">
          <AutoTradeBar
            accounts={accounts} config={config.autoTrade} status={autoTradeStatus} onRunNow={app.runAutoTrades}
            onUpdateConfig={(patch) => app.updateConfig({ autoTrade: { ...config.autoTrade, ...patch } })}
          />
        </section>
      )}
      {finishing && <GoalDialog app={app} series={finishing} onClose={() => setFinishing(null)} />}
    </>
  );
};
