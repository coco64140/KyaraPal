import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { DashboardState, MarketDeal, ProfitableTrade, Rarity, SeriesProgress } from '../../../types/kyara';
import type { CommandResponse } from '../../../types/messages';
import { DEFAULT_SETTINGS, type KyaraSettings } from '../../../types/settings';
import { RarityPill } from '../common/RarityPill';
import { RenaissancePanel } from '../market/RenaissancePanel';
import { BatchBuyPanel } from '../market/BatchBuyPanel';
import { SeriesSniperPanel } from '../market/SeriesSniperPanel';
import { BuyOrdersPanel } from '../market/BuyOrdersPanel';
import { t } from '../../../lib/i18n';
import { isDesktopApp } from '../../../lib/platform';
import { sendCommand } from '../../hooks/useDashboard';

export interface MarketTabProps {
  deals: MarketDeal[];
  trades: ProfitableTrade[];
  dashboard?: DashboardState | null;
  settings?: KyaraSettings;
  onUpdateSettings?: (partial: Partial<KyaraSettings>) => void;
  onToast: (msg: string) => void;
  onRefresh: () => void;
  onScanDeals?: () => Promise<CommandResponse | undefined>;
}

type MarketSubTab = 'deals' | 'batch' | 'series' | 'orders' | 'trades' | 'renaissance';
type DealCategory = 'ALL' | 'RENAISSANCE' | 'MISSING' | 'FLIP' | 'WISHLIST';
type DealSort = 'profit' | 'price_asc' | 'discount' | 'missing';

const RARITY_OPTIONS: Array<['ALL' | Rarity, string]> = [
  ['ALL', 'Toutes raretés'], ['C', 'Communes'], ['U', 'Peu communes'], ['R', 'Rares'], ['E', 'Épiques'], ['L', 'Légendaires'], ['M', 'Mythiques']
];
const CATEGORY_OPTIONS: Array<{ key: DealCategory; label: string }> = [
  { key: 'ALL', label: 'Toutes les annonces' },
  { key: 'RENAISSANCE', label: 'Utiles à la renaissance' },
  { key: 'MISSING', label: 'Absentes de mon album' },
  { key: 'FLIP', label: 'Rentables à la revente' },
  { key: 'WISHLIST', label: 'Dans mes envies' }
];

const SwapArrow: React.FC = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <line x1="5" y1="12" x2="19" y2="12" /><polyline points="12 5 19 12 12 19" />
  </svg>
);

const ScanIcon: React.FC = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="23 4 23 10 17 10" /><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
  </svg>
);

const ExternalIcon: React.FC = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
    <polyline points="15 3 21 3 21 9" /><line x1="10" y1="14" x2="21" y2="3" />
  </svg>
);

const formatChakra = (val: number | null | undefined, signed = false): string => {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const prefix = signed && val > 0 ? '+' : '';
  return `${prefix}${val} ◆`;
};

export const MarketTab: React.FC<MarketTabProps> = ({
  deals, trades, dashboard, settings, onUpdateSettings, onToast, onRefresh, onScanDeals
}) => {
  const [subTab, setSubTab] = useState<MarketSubTab>('deals');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<DealSort>('profit');
  const [rarityFilter, setRarityFilter] = useState<'ALL' | Rarity>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<DealCategory>('ALL');
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [buyingId, setBuyingId] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [batchSeed, setBatchSeed] = useState<{ rarity?: Rarity | 'RENAISSANCE'; qty?: number }>({});
  const [seriesContext, setSeriesContext] = useState<{ series: string; characterIds: number[] } | null>(null);

  const effectiveSettings = settings || DEFAULT_SETTINGS;
  const seriesProgress = dashboard?.seriesProgress || [];
  const autoScannedRef = useRef(false);

  const runDealsScan = async () => {
    setScanning(true);
    onToast('Recherche sur le marché…');
    try {
      if (onScanDeals) {
        const res = await onScanDeals();
        onToast(`${(res?.dashboard?.deals || []).length} annonce(s) intéressante(s)`);
      } else {
        onRefresh();
      }
    } finally {
      setScanning(false);
    }
  };

  useEffect(() => {
    if (!autoScannedRef.current && deals.length === 0 && onScanDeals) {
      autoScannedRef.current = true;
      void onScanDeals();
    }
  }, [deals.length, onScanDeals]);

  const handleUpdateSettings = (partial: Partial<KyaraSettings>) => {
    if (onUpdateSettings) {
      onUpdateSettings(partial);
    } else {
      void sendCommand({ type: 'km:save-settings', settings: partial });
    }
  };

  const handleQuickBatchForRarity = (rarity: Rarity, missingCount: number) => {
    setSeriesContext(null);
    setBatchSeed({ rarity, qty: Math.max(1, Math.min(50, missingCount)) });
    setSubTab('batch');
  };

  const handleCompleteSeries = (s: SeriesProgress) => {
    const characterIds = s.missingCards.map((c) => c.characterId);
    setSeriesContext({ series: s.series, characterIds });
    setBatchSeed({ qty: Math.max(1, Math.min(150, characterIds.length || s.missingCount)) });
    setSubTab('batch');
  };

  const handleAddSeriesToWishlist = async (s: SeriesProgress) => {
    if (s.missingCards.length === 0) return;
    let added = 0;
    for (const card of s.missingCards) {
      const res = await sendCommand({
        type: 'km:cmd:wishlist-add',
        characterId: card.characterId,
        name: card.name,
        series: s.series,
        rarity: card.rarity,
        budgetChakra: Math.max(2, Math.round(card.estimatedPrice || 10))
      });
      if (res?.ok) added += 1;
    }
    onToast(`${added} carte(s) de ${s.series} ajoutée(s) aux envies`);
    onRefresh();
  };

  const filteredDeals = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = deals.filter((d) => {
      if (rarityFilter !== 'ALL' && d.rarity !== rarityFilter) return false;
      if (categoryFilter === 'RENAISSANCE' && !d.isRenaissanceNeed) return false;
      if (categoryFilter === 'MISSING' && !d.isMissing) return false;
      if (categoryFilter === 'FLIP' && !d.isGoodFlip) return false;
      if (categoryFilter === 'WISHLIST' && !d.isWishlistMatch) return false;
      if (q && !d.name.toLowerCase().includes(q) && !(d.series || '').toLowerCase().includes(q)) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'price_asc') return a.buyPrice - b.buyPrice;
      if (sortBy === 'discount') return (b.discountPct ?? 0) - (a.discountPct ?? 0);
      if (sortBy === 'missing') {
        const scoreA = (a.isRenaissanceNeed ? 2 : 0) + (a.isMissing ? 1 : 0);
        const scoreB = (b.isRenaissanceNeed ? 2 : 0) + (b.isMissing ? 1 : 0);
        return scoreB - scoreA || a.buyPrice - b.buyPrice;
      }
      return (b.flipProfit ?? -999999) - (a.flipProfit ?? -999999);
    });
  }, [deals, rarityFilter, categoryFilter, searchQuery, sortBy]);

  const handleBuy = async (deal: MarketDeal) => {
    setBuyingId(deal.listingId);
    onToast(`Achat de ${deal.name} en cours…`);
    const res = await sendCommand({
      type: 'km:cmd:buy-listing', listingId: deal.listingId, price: deal.buyPrice, name: deal.name
    });
    setBuyingId(null);
    if (res?.ok) {
      onToast(`Acheté avec succès : ${deal.name} (${deal.buyPrice} ◆)`);
      onRefresh();
    } else {
      onToast(res?.error || 'Erreur lors de l’achat');
    }
  };

  return (
    <section className="tab-panel is-active market-pro-container">
      <div className="market-cockpit-layout">
        <div className="market-cockpit-main">
          <div className="market-subtabs" role="tablist" aria-label="Vues du marché">
        {([
          ['deals', 'Annonces'],
          ['batch', 'Achat groupé'],
          ['series', 'Finir une série'],
          ['orders', "Offres d'achat"],
          ['trades', 'Échanges'],
          ['renaissance', 'Renaissance']
        ] as Array<[MarketSubTab, string]>).filter(([key]) => !isDesktopApp() || (key !== 'series' && key !== 'renaissance')).map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={subTab === key} className={`market-subtab ${subTab === key ? 'is-active' : ''}`} onClick={() => setSubTab(key)}>
            {label}
          </button>
        ))}
      </div>

      {subTab === 'deals' && (
        <>
              <div className="card card--compact">
            <div className="card__header">
              <div className="tile-head tile-head--sm">
                <div>
                  <h2 className="card__title">Bonnes affaires</h2>
                  <p className="card__desc">Annonces sous leur prix habituel et cartes qui te manquent.</p>
                </div>
              </div>
              <button
                type="button" disabled={scanning} className="btn btn--primary btn--sm"
                onClick={() => void runDealsScan()}
              >
                <ScanIcon />
                <span>{scanning ? 'Recherche…' : 'Chercher'}</span>
              </button>
            </div>

            <div className="market-filter-bar">
              <input
                type="search" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher carte ou série…" className="input input--search" aria-label="Rechercher dans les opportunités"
              />
              <select value={sortBy} onChange={(e) => setSortBy(e.target.value as DealSort)} className="select market-sort-select" aria-label="Trier les opportunités">
                <option value="profit">Meilleur gain</option>
                <option value="price_asc">Prix croissant</option>
                <option value="discount">Plus forte remise</option>
                <option value="missing">Manquantes d'abord</option>
              </select>
              <div className="view-toggle">
                <button type="button" className={`view-toggle__btn ${viewMode === 'cards' ? 'is-active' : ''}`} onClick={() => setViewMode('cards')}>Fiches</button>
                <button type="button" className={`view-toggle__btn ${viewMode === 'table' ? 'is-active' : ''}`} onClick={() => setViewMode('table')}>Table</button>
              </div>
            </div>

            <div className="market-filter-bar">
              <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value as DealCategory)} className="select market-filter-select" aria-label="Type d'annonce">
                {CATEGORY_OPTIONS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
              </select>
              <select value={rarityFilter} onChange={(e) => setRarityFilter(e.target.value as 'ALL' | Rarity)} className="select market-filter-select" aria-label="Rareté">
                {RARITY_OPTIONS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </div>
          </div>

          {filteredDeals.length === 0 ? (
            <div className="empty-state-box">
              <strong className="empty-state-box__title">Aucune annonce intéressante</strong>
              <p className="empty-state-box__text">{t('noDeals')}</p>
              <button type="button" disabled={scanning} onClick={() => void runDealsScan()} className="btn btn--ghost btn--sm" style={{ marginTop: '8px' }}>
                {scanning ? 'Recherche en cours…' : 'Chercher maintenant'}
              </button>
            </div>
          ) : viewMode === 'cards' ? (
            <div className="deal-card-list">
              {filteredDeals.map((d) => (
                <div key={d.listingId} className={`deal-card rarity-${d.rarity.toLowerCase()}`}>
                  <div className="deal-card__header">
                    <div className="deal-card__identity">
                      <RarityPill rarity={d.rarity} />
                      <div className="deal-card__names">
                        <strong className="deal-card__name">{d.name}</strong>
                        <span className="deal-card__series">{d.series || 'Kyara'}</span>
                      </div>
                    </div>
                    <div className="deal-card__badge-stack">
                      {d.discountPct > 0 && <span className="discount-pill">-{d.discountPct}%</span>}
                      {d.isRenaissanceNeed && <span className="renaissance-badge">Renaissance</span>}
                      {d.isMissing && !d.isRenaissanceNeed && <span className="missing-badge">Manquante</span>}
                    </div>
                  </div>

                  <div className="deal-card__metrics">
                    <div className="metric-cell">
                      <span className="metric-cell__label">Prix</span>
                      <strong className="metric-cell__val metric-cell__val--buy">{d.buyPrice} ◆</strong>
                    </div>
                    <div className="metric-cell">
                      <span className="metric-cell__label">Revente</span>
                      <strong className="metric-cell__val">{formatChakra(d.targetResalePrice)}</strong>
                    </div>
                    <div className="metric-cell">
                      <span className="metric-cell__label">Gain</span>
                      <strong className={`metric-cell__val ${d.flipProfit != null && d.flipProfit > 0 ? 'metric-cell__val--gain' : ''}`}>
                        {formatChakra(d.flipProfit, true)}
                      </strong>
                    </div>
                  </div>

                  <div className="deal-card__footer">
                    <span className="deal-card__roi">
                      {d.sales7d} ventes en 7 jours{d.roiPct != null && `, +${d.roiPct} % à la revente`}
                    </span>
                    <button type="button" onClick={() => handleBuy(d)} disabled={buyingId === d.listingId} className="btn btn--primary btn--xs">
                      {buyingId === d.listingId ? 'Achat…' : `Acheter (${d.buyPrice} ◆)`}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="table-wrapper">
              <table className="data-table data-table--market">
                <thead>
                  <tr>
                    <th>{t('thCard')}</th>
                    <th className="num">{t('thBuy')}</th>
                    <th className="num">{t('thMedian7d')}</th>
                    <th className="num">{t('thResale')}</th>
                    <th className="num">{t('thNetMargin')}</th>
                    <th>{t('thAction')}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredDeals.map((d) => (
                    <tr key={d.listingId}>
                      <td data-label={t('thCard')}>
                        <RarityPill rarity={d.rarity} />
                        <strong>{d.name}</strong>
                        {d.isRenaissanceNeed && <span className="renaissance-badge" style={{ marginLeft: '4px' }}>Ren.</span>}
                        {d.isMissing && !d.isRenaissanceNeed && <span className="missing-badge" style={{ marginLeft: '4px' }}>Manq.</span>}
                      </td>
                      <td data-label={t('thBuy')} className="num font-mono">{d.buyPrice} ◆</td>
                      <td data-label={t('thMedian7d')} className="num font-mono">{formatChakra(d.refMedian)}</td>
                      <td data-label={t('thResale')} className="num font-mono">{formatChakra(d.targetResalePrice)}</td>
                      <td data-label={t('thNetMargin')} className={`num font-mono ${d.flipProfit != null && d.flipProfit > 0 ? 'text-gain' : ''}`}>
                        {d.flipProfit != null ? `${formatChakra(d.flipProfit, true)}${d.roiPct != null ? ` (+${d.roiPct}%)` : ''}` : '—'}
                      </td>
                      <td data-label={t('thAction')}>
                        <button type="button" onClick={() => handleBuy(d)} disabled={buyingId === d.listingId} className="btn btn--primary btn--xs">
                          {buyingId === d.listingId ? '…' : t('btnBuy')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {subTab === 'trades' && (
            <div className="card card--compact">
              <div className="card__header">
                <div className="tile-head tile-head--sm">
                  <div>
                    <h3 className="card__title">Échanges avantageux</h3>
                    <p className="card__desc">Propositions du marché où la carte reçue vaut plus que la tienne.</p>
                  </div>
                </div>
                <span className="badge font-mono">{trades.length}</span>
              </div>
              {trades.length === 0 ? (
                <div className="empty-state-box">
                  <p className="empty-state-box__text">Aucun échange avantageux disponible sur le marché pour l&apos;instant.</p>
                </div>
              ) : (
                <div className="trades-list">
                  {trades.map((tr) => (
                    <div key={tr.listingId} className="trade-item trade-item--pro">
                      <div className="trade-item__row">
                        <div className="trade-item__col">
                          <span className="trade-item__label">
                            Tu reçois {tr.offered.isMissing && <span className="missing-badge" style={{ marginLeft: '4px' }}>Manquante</span>}
                          </span>
                          <strong><RarityPill rarity={tr.offered.rarity} />{tr.offered.name}</strong>
                          <span className="trade-item__val font-mono">{tr.offered.median7d} ◆</span>
                        </div>
                        <div className="trade-item__arrow"><SwapArrow /></div>
                        <div className="trade-item__col">
                          <span className="trade-item__label">Tu donnes</span>
                          <strong><RarityPill rarity={tr.wanted.rarity} />{tr.wanted.name}</strong>
                          <span className="trade-item__val font-mono">{tr.wanted.median7d} ◆</span>
                        </div>
                        <div className="trade-item__gain text-gain font-mono">+{tr.profit} ◆</div>
                      </div>
                      <div className="trade-item__actions">
                        <button type="button" className="btn btn--ghost btn--xs" onClick={() => void chrome.tabs?.create({ url: 'https://kyara.games/marche?onglet=echanges' })}>
                          <ExternalIcon />
                          <span>Voir sur Kyara</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
      )}

      {subTab === 'renaissance' && (
        <RenaissancePanel
          renaissance={dashboard?.renaissance}
          settings={effectiveSettings}
          onUpdateSettings={handleUpdateSettings}
          onQuickBatchForRarity={handleQuickBatchForRarity}
          onToast={onToast}
          onRefresh={onRefresh}
        />
      )}

      {subTab === 'batch' && (
        <BatchBuyPanel
          userChakra={dashboard?.me?.chakra ?? 0} settings={effectiveSettings}
          initialRarity={batchSeed.rarity} initialQty={batchSeed.qty}
          seriesContext={seriesContext} onClearSeriesContext={() => setSeriesContext(null)}
          onToast={onToast} onRefresh={onRefresh}
        />
      )}

      {subTab === 'series' && (
        <SeriesSniperPanel seriesProgress={seriesProgress} onCompleteSeries={handleCompleteSeries} onAddSeriesToWishlist={handleAddSeriesToWishlist} />
      )}

      {subTab === 'orders' && (
        <BuyOrdersPanel userChakra={dashboard?.me?.chakra ?? 0} settings={effectiveSettings} onUpdateSettings={handleUpdateSettings} onToast={onToast} onRefresh={onRefresh} />
      )}
        </div>
      </div>
    </section>
  );
};
