import React, { useMemo, useState } from 'react';
import type { AccountSnapshot } from '../shared/types';
import { buildDealsReport, type DealRow, type DealStatus } from './deals-report';
import type { InspectableCard } from './CardSheet';
import { CardLink, chakra, num, plural, RARITY_NAMES, Seg } from './ui';

type DealFilter = 'ALL' | 'open' | 'sold';

const STATUS: Record<DealStatus, string> = { waiting: 'À vendre', listed: 'En vente', sold: 'Vendue', dropped: 'Plus suivie' };
const day = (ts: number) => new Date(ts).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
const signed = (n: number) => `${n > 0 ? '+' : ''}${chakra(n)}`;
const tone = (n: number) => (n < 0 ? 'err' : n > 0 ? 'ok' : undefined);

const Gain: React.FC<{ row: DealRow }> = ({ row }) => {
  if (row.status === 'dropped') return <span className="mut">Inconnu</span>;
  if (row.status === 'sold') return <strong className={tone(row.gain)}>{signed(row.gain)}</strong>;
  return <>{signed(row.gain)}<span className="sub">prévu</span></>;
};

/** Every card bought for resale, from its purchase to what it really earned. */
export const DealsPanel: React.FC<{
  accounts: AccountSnapshot[];
  onInspectCard: (card: InspectableCard) => void;
  onOpenLot: () => void;
}> = ({ accounts, onInspectCard, onOpenLot }) => {
  const [filter, setFilter] = useState<DealFilter>('ALL');
  const [accountId, setAccountId] = useState('ALL');
  const isMulti = accounts.length >= 2;
  const report = useMemo(
    () => buildDealsReport(accounts.filter((a) => accountId === 'ALL' || a.account.id === accountId)),
    [accounts, accountId]
  );
  const rows = report.rows.filter((r) =>
    filter === 'ALL' || (filter === 'sold' ? r.status === 'sold' : r.status === 'listed' || r.status === 'waiting')
  );

  return (
    <div className="view view--side">
      <div className="pane scroll">
        <div className="sechead">
          <Seg label="Affaires affichées" value={filter} options={[['ALL', 'Toutes'], ['open', 'En cours'], ['sold', 'Vendues']]} onChange={setFilter} />
          <div className="tools">
            {isMulti && (
              <select className="select" value={accountId} onChange={(e) => setAccountId(e.target.value)} aria-label="Filtrer par compte">
                <option value="ALL">Tous les comptes</option>
                {accounts.map((a) => <option key={a.account.id} value={a.account.id}>{a.account.name}</option>)}
              </select>
            )}
            <button type="button" className="btn" onClick={onOpenLot}>Estimer un lot</button>
          </div>
        </div>
        {rows.length === 0 ? (
          <p className="sub">
            {report.rows.length > 0
              ? 'Aucune affaire dans cette vue.'
              : "Aucune affaire pour le moment. Quand une bonne affaire est achetée sur une carte que tu as déjà, elle apparaît ici jusqu'à sa vente."}
          </p>
        ) : (
          <table className="deals">
            <thead>
              <tr><th scope="col">Carte</th><th scope="col">État</th><th scope="col">Payée</th><th scope="col">Prix de vente</th><th scope="col">Gain</th></tr>
            </thead>
            <tbody>
              {rows.slice(0, 200).map((row) => (
                <tr key={`${row.accountName}-${row.id}`}>
                  <th scope="row">
                    <CardLink card={{ characterId: row.characterId, name: row.name, rarity: row.rarity ?? 'C' }} onInspectCard={onInspectCard} />
                    <span className="sub">Achetée le {day(row.at)}{isMulti && `, ${row.accountName}`}</span>
                  </th>
                  <td>
                    {STATUS[row.status]}
                    {row.blocked && <span className="sub warn">{row.blocked}</span>}
                    {row.soldAt && <span className="sub">le {day(row.soldAt)}</span>}
                  </td>
                  <td>{chakra(row.paid)}</td>
                  <td>{chakra(row.price)}{(row.status === 'waiting' || row.status === 'dropped') && <span className="sub">visé</span>}</td>
                  <td><Gain row={row} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <aside className="detail scroll" aria-label="Bilan des affaires">
        <section>
          <h2>Gain réel</h2>
          <p className={`total ${tone(report.gain) ?? ''}`}>{signed(report.gain)}</p>
          <p>{report.sold > 0 ? `Sur ${plural(report.sold, 'carte revendue', 'cartes revendues')}, frais de vente déduits` : 'Aucune carte revendue pour le moment'}</p>
        </section>
        <section>
          <h2>Bilan</h2>
          <dl className="facts">
            <dt>Chakra immobilisé</dt><dd>{chakra(report.tied)}</dd>
            <dt>Cartes à vendre</dt><dd>{num(report.open)}</dd>
            <dt>Affaires perdantes</dt><dd className={report.losses > 0 ? 'err' : undefined}>{num(report.losses)}</dd>
          </dl>
        </section>
        {report.byRarity.length > 0 && (
          <section>
            <h2>Gain par rareté</h2>
            <dl className="facts">
              {report.byRarity.map(({ rarity, gain, sold }) => (
                <React.Fragment key={rarity}>
                  <dt><span className="rarity" data-rarity={rarity}>{RARITY_NAMES.find(([id]) => id === rarity)?.[1]}</span>, {plural(sold, 'vente')}</dt>
                  <dd className={tone(gain)}>{signed(gain)}</dd>
                </React.Fragment>
              ))}
            </dl>
          </section>
        )}
      </aside>
    </div>
  );
};
