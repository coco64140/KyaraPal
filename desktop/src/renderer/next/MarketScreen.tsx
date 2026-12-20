import React, { useMemo, useState } from 'react';
import { day, Gain, STATUS } from '../DealsPanel';
import { buildDealsReport, tradingDay, type DealRow } from '../deals-report';
import { Amount, CardCell, chakra, num, plural } from '../ui';
import { AccountSelect, PageHead, type NextApp } from './parts';

const Deals: React.FC<{ app: NextApp; title: string; rows: DealRow[]; isMulti: boolean }> = ({ app, title, rows, isMulti }) => (
  <section>
    <div className="nx-title"><h2>{title}</h2></div>
    <div className="nx-panel">
      <table className="deals">
        <thead><tr><th scope="col">Carte</th><th scope="col">Achetée</th><th scope="col">Vente</th><th scope="col">Gain</th></tr></thead>
        <tbody>
          {rows.slice(0, 100).map((row) => (
            <tr key={`${row.accountName}-${row.id}`}>
              <th scope="row">
                <CardCell card={{ characterId: row.characterId, name: row.name, rarity: row.rarity ?? 'C' }} onInspectCard={app.inspect}>
                  <span className={`sub ${row.blocked ? 'warn' : ''}`}>
                    {row.blocked ?? `${STATUS[row.status]}${row.soldAt ? ` le ${day(row.soldAt)}` : ''}`}
                    {row.isRisky && ', trade risqué'}{row.isInvest && ', choisie sur Telegram'}{isMulti && `, ${row.accountName}`}
                  </span>
                </CardCell>
              </th>
              <td>{row.isLone ? <span className="mut">Non</span> : chakra(row.paid)}</td>
              <td>{chakra(row.price)}{(row.status === 'waiting' || row.status === 'dropped') && <span className="sub">visé</span>}</td>
              <td><Gain row={row} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </section>
);

/** What the pilot buys to sell for more, until what it really earned. */
export const MarketScreen: React.FC<{ app: NextApp }> = ({ app }) => {
  const { accounts } = app.data;
  const [accountId, setAccountId] = useState('ALL');
  const shown = useMemo(() => accounts.filter((a) => accountId === 'ALL' || a.account.id === accountId), [accounts, accountId]);
  const report = useMemo(() => buildDealsReport(shown), [shown]);
  const isMulti = shown.length > 1;
  const open = report.rows.filter((r) => r.status === 'listed' || r.status === 'waiting');
  const over = report.rows.filter((r) => r.status === 'sold' || r.status === 'dropped');
  const expected = open.reduce((sum, r) => sum + (r.isLone ? 0 : r.gain), 0);
  const traders = shown.filter((a) => a.settings.tradingEnabled || a.settings.autoMarketEnabled);
  const losses = report.losses > 0 ? `, dont ${num(report.losses)} à perte` : '';

  return (
    <>
      <PageHead title="Marché" intro="Ce que le pilote achète pour le revendre plus cher.">
        {accounts.length > 1 && <AccountSelect accounts={accounts} value={accountId} label="Filtrer par compte" hasAll onChange={setAccountId} />}
        <button type="button" className="btn" onClick={app.openLot}>Estimer un lot</button>
      </PageHead>
      <dl className="nx-panel nx-stats nx-stats--big">
        <div><dt>{report.sold > 0 ? `gagnés sur ${plural(report.sold, 'vente')}${losses}` : 'gagnés'}</dt><dd className={report.gain < 0 ? 'err' : report.gain > 0 ? 'ok' : undefined}><Amount value={report.gain} isSigned /></dd></div>
        <div><dt>dans {plural(report.open, 'carte')} à vendre</dt><dd><Amount value={report.tied} /></dd></div>
        <div><dt>attendus</dt><dd className={expected > 0 ? 'ok' : undefined}><Amount value={expected} isSigned /></dd></div>
      </dl>

      {traders.length > 0 && (
        <section className="nx-panel nx-lines">
          {traders.map((a) => {
            const today = tradingDay(a);
            return (
              <div key={a.account.id} className="opt">
                <div className="opt__text">
                  <b>{a.account.name}</b>
                  <p className={`sub ${today.warning ? 'warn' : ''}`}>{today.warning ?? today.status.replace(/^./, (c) => c.toUpperCase())}</p>
                </div>
                <span className="nx-today">{today.gain > 0 && '+'}{chakra(today.gain)}<span className="sub">prévus aujourd'hui</span></span>
                <button type="button" className="btn" aria-label={`Régler le trading de ${a.account.name}`} onClick={() => app.openAccount(a.account.id, 'buy')}>Régler</button>
              </div>
            );
          })}
        </section>
      )}

      {report.rows.length === 0 && (
        <section className="nx-panel nx-calm">
          <b>Aucun trade pour le moment</b>
          Allume le trading dans les achats d'un compte : chaque carte vendue puis rachetée moins cher apparaîtra ici.
          <button type="button" className="btn" onClick={() => app.openAccount(app.selected.account.id, 'buy')}>Ouvrir les achats</button>
        </section>
      )}
      {open.length > 0 && <Deals app={app} title="En cours" rows={open} isMulti={isMulti} />}
      {over.length > 0 && <Deals app={app} title="Terminés" rows={over} isMulti={isMulti} />}
    </>
  );
};
