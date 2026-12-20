import React, { useMemo, useState } from 'react';
import type { AccountSnapshot, SharedHubStats, StoredBestPull } from '../shared/types';
import type { JournalItem } from '../../../src/types/journal';
import { classifyActivityHighlight, type ActivityHighlight } from './activity-highlights';
import type { InspectableCard } from './CardSheet';
import { buildEconomyReport, type EconomyReport } from './economy-analytics';
import { Amount, CardTile, chakra, clock, earned, num, pct, plural, Seg, toInspectable } from './ui';

export type ActivityView = 'journal' | 'cards';
type JournalFilter = 'ALL' | 'drop' | 'sale';
type RarityFilter = 'ALL' | 'M' | 'L' | 'E';

interface ActivityPanelProps {
  accounts: AccountSnapshot[];
  sharedHub?: SharedHubStats;
  view: ActivityView;
  onChangeView: (view: ActivityView) => void;
  onInspectCard: (card: InspectableCard) => void;
}

const RARITY_RANK: Record<string, number> = { M: 6, L: 5, E: 4, R: 3, U: 2, C: 1 };
const RARITY_WORDS = /([Mm]ythiques?|[Ll]égendaires?|[ÉéE]piques?|\b[CUREML]×\d+)/;

/** Colours only the rarity words of a journal line; the rest stays neutral. */
export const Message: React.FC<{ text: string }> = ({ text }) => (
  <>
    {text.split(RARITY_WORDS).map((part, i) =>
      i % 2 === 0 ? part : (
        <span key={i} className="rarity" data-rarity={part[0].toUpperCase().replace('É', 'E')}>{part}</span>
      )
    )}
  </>
);

const Journal: React.FC<{ accounts: AccountSnapshot[]; accountId: string; filter: JournalFilter }> = ({ accounts, accountId, filter }) => {
  const isMulti = accounts.length >= 2;
  const rows = useMemo(() => {
    const out: Array<JournalItem & { accountName: string; highlight: ActivityHighlight }> = [];
    for (const snap of accounts) {
      if (accountId !== 'ALL' && snap.account.id !== accountId) continue;
      for (const entry of snap.journal || []) {
        const highlight = classifyActivityHighlight(entry);
        if (filter === 'ALL' || highlight.kind === filter) out.push({ ...entry, accountName: snap.account.name, highlight });
      }
    }
    return out.sort((a, b) => Number(b.ts || 0) - Number(a.ts || 0)).slice(0, 70);
  }, [accounts, accountId, filter]);

  if (rows.length === 0) return <p className="sub">Rien à afficher pour le moment.</p>;
  return (
    <div role="log" aria-live="polite" aria-relevant="additions">
      {rows.map((entry, idx) => (
        <div key={`${entry.ts}-${idx}`} className={`log ${isMulti ? '' : 'log--single'}`}>
          <span className="mut">{entry.ts ? clock(entry.ts) : ''}</span>
          {isMulti && <span className="mut cut">{entry.accountName}</span>}
          <span className={entry.highlight.kind === 'err' ? 'warn' : undefined}><Message text={String(entry.message || '')} /></span>
          <span className="log__end ok">{entry.highlight.chakraGain !== null && `+${chakra(entry.highlight.chakraGain)}`}</span>
        </div>
      ))}
    </div>
  );
};

export const PulledCards: React.FC<{
  accounts: AccountSnapshot[];
  accountId: string;
  rarity: RarityFilter;
  onInspectCard: (card: InspectableCard) => void;
}> = ({ accounts, accountId, rarity, onInspectCard }) => {
  const isMulti = accounts.length >= 2;
  const pulls = useMemo(() => {
    const out: Array<StoredBestPull & { accountName: string }> = [];
    for (const snap of accounts) {
      if (accountId !== 'ALL' && snap.account.id !== accountId) continue;
      for (const p of snap.bestPulls.length ? snap.bestPulls : snap.dashboard?.bestPulls || []) {
        if (rarity === 'ALL' || p.rarity === rarity) out.push({ ...p, accountName: snap.account.name });
      }
    }
    return out
      .sort((a, b) => (RARITY_RANK[b.rarity ?? ''] || 0) - (RARITY_RANK[a.rarity ?? ''] || 0) || Number(b.pulledAt || 0) - Number(a.pulledAt || 0))
      .slice(0, 40);
  }, [accounts, accountId, rarity]);

  if (pulls.length === 0) return <p className="sub">Aucune carte rare tirée pour le moment.</p>;
  return (
    <div className="cards">
      {pulls.map((p, idx) => {
        const card = toInspectable(p, isMulti ? p.accountName : null);
        const price = p.medianPrice ? chakra(p.medianPrice) : 'Prix inconnu';
        return (
          <CardTile
            key={`${p.characterId}-${p.pulledAt}-${idx}`}
            name={String(p.name || 'Carte')}
            rarity={p.rarity ?? 'C'}
            image={p.image}
            sub={isMulti ? `${price}, ${p.accountName}` : price}
            title={[p.name, p.packName || 'Booster', price].join(', ')}
            onClick={card ? () => onInspectCard(card) : undefined}
          />
        );
      })}
    </div>
  );
};

/** Everything earned and done since the beginning, then account by account. */
export const LifetimeFacts: React.FC<{ accounts: AccountSnapshot[]; report: EconomyReport; sharedHub?: SharedHubStats }> = ({ accounts, report, sharedHub }) => {
  const isMulti = accounts.length >= 2;
  return (
    <>
      <section>
        <h2>Depuis le début</h2>
        <dl className="facts">
          <dt>Gagné</dt><dd>{earned(report.totalGenerated, report.totalSpent)}</dd>
          <dt>Ventes</dt><dd>{chakra(report.totalSalesChakra)}</dd>
          <dt>Recyclage</dt><dd>{chakra(report.totalRecycleChakra)}</dd>
          <dt>Achats de cartes</dt><dd>{chakra(-report.totalSpent)}</dd>
          <dt>Cartes vendues</dt><dd>{num(report.totalCardsSold)}</dd>
          <dt>Cartes recyclées</dt><dd>{num(report.totalCardsRecycled)}</dd>
          <dt>Boosters ouverts</dt><dd>{num(report.totalBoostersOpened)}</dd>
          <dt>Mythiques tirées</dt><dd>{num(report.totalMythics)}</dd>
          <dt>Légendaires tirées</dt><dd>{num(report.totalLegendaries)}</dd>
          <dt>Album{isMulti && ', en moyenne'}</dt><dd>{pct(report.avgAlbumPct)}</dd>
          {report.bestRenaissancePct > 0 && <><dt>Renaissance</dt><dd>{pct(report.bestRenaissancePct)}</dd></>}
        </dl>
      </section>
      {isMulti && (
        <section>
          <h2>Gains par compte</h2>
          <dl className="facts">
            {report.perAccount.map((row) => (
              <React.Fragment key={row.accountId}>
                <dt className="cut">{row.accountName}</dt>
                <dd title={`Ventes ${num(row.salesChakra)}, recyclage ${num(row.recycleChakra)}, ${num(row.boostersOpened)} boosters`}>
                  {earned(row.totalGenerated, row.spent)}
                </dd>
              </React.Fragment>
            ))}
          </dl>
          {sharedHub && (
            <p className="sub shared">
              Entre tes comptes, {plural(sharedHub.hits, 'lecture du marché partagée', 'lectures du marché partagées')} et{' '}
              {plural(sharedHub.selfUndercutPrevented, 'annonce protégée', 'annonces protégées')} de ta propre concurrence.
            </p>
          )}
        </section>
      )}
    </>
  );
};

/** What happened (journal, pulled cards) on the left, what it earned on the right. */
export const ActivityPanel: React.FC<ActivityPanelProps> = ({ accounts, sharedHub, view, onChangeView, onInspectCard }) => {
  const [filter, setFilter] = useState<JournalFilter>('ALL');
  const [rarity, setRarity] = useState<RarityFilter>('ALL');
  const [accountId, setAccountId] = useState('ALL');
  const report = useMemo(() => buildEconomyReport(accounts), [accounts]);
  const isMulti = accounts.length >= 2;
  const buckets = report.hourlyBuckets;

  return (
    <div className="view view--side">
      <div className="pane scroll">
        <div className="sechead">
          <Seg label="Vue" value={view} options={[['journal', 'Journal'], ['cards', 'Cartes tirées']]} onChange={onChangeView} />
          <div className="tools">
            {isMulti && (
              <select className="select" value={accountId} onChange={(e) => setAccountId(e.target.value)} aria-label="Filtrer par compte">
                <option value="ALL">Tous les comptes</option>
                {accounts.map((a) => <option key={a.account.id} value={a.account.id}>{a.account.name}</option>)}
              </select>
            )}
            {view === 'journal' ? (
              <select className="select" value={filter} onChange={(e) => setFilter(e.target.value as JournalFilter)} aria-label="Filtrer le journal">
                <option value="ALL">Tout</option>
                <option value="drop">Tirages</option>
                <option value="sale">Ventes et achats</option>
              </select>
            ) : (
              <select className="select" value={rarity} onChange={(e) => setRarity(e.target.value as RarityFilter)} aria-label="Filtrer par rareté">
                <option value="ALL">Toutes les raretés</option>
                <option value="M">Mythiques</option>
                <option value="L">Légendaires</option>
                <option value="E">Épiques</option>
              </select>
            )}
          </div>
        </div>
        {view === 'journal'
          ? <Journal accounts={accounts} accountId={accountId} filter={filter} />
          : <PulledCards accounts={accounts} accountId={accountId} rarity={rarity} onInspectCard={onInspectCard} />}
      </div>

      <aside className="detail scroll" aria-label="Gains">
        <section>
          <h2>Dernières 24 heures</h2>
          <p className="total"><Amount value={report.last24hTotal} /> <span className="total__net">(net : {chakra(report.last24hTotal - report.last24hSpent)})</span></p>
          <p>{report.chakraPerHour > 0 ? `${chakra(report.chakraPerHour)} par heure active` : 'Aucun gain enregistré'}</p>
          <p className="sub">Net : après les achats de cartes. Les frais de vente sont déjà retirés des deux montants.</p>
        </section>
        <div>
          <div className="chart" role="img" aria-label={`Gains par heure, au plus ${num(report.maxHourlyTotal)} chakra`}>
            {buckets.map((b) => (
              <div key={b.hourTs} title={`${b.label} : ${chakra(b.totalChakra)} (ventes ${num(b.salesChakra)}, recyclage ${num(b.recycleChakra)})`}>
                <i
                  className={b.totalChakra > 0 && b.totalChakra === report.maxHourlyTotal ? 'is-max' : undefined}
                  style={{ height: `${(Math.max(0, b.totalChakra) / Math.max(1, report.maxHourlyTotal)) * 100}%` }}
                />
              </div>
            ))}
          </div>
          <div className="chart__axis sub"><span>{buckets[0].label}</span><span>{buckets[12].label}</span><span>maintenant</span></div>
        </div>
        <LifetimeFacts accounts={accounts} report={report} sharedHub={sharedHub} />
      </aside>
    </div>
  );
};
