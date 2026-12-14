import React, { useMemo, useState } from 'react';
import type { AccountSnapshot } from '../shared/types';
import { buildDealsReport, tradingDay, type DealRow, type DealStatus } from './deals-report';
import type { InspectableCard } from './CardSheet';
import { DAILY_FLOOR, DAILY_GOAL } from '../../../src/lib/analytics/trading';
import { DAILY_MAX_LABEL, NumberField, RATE_LABEL, RISKY_HINT, RISKY_LABEL, STAKE_LABEL, TRADING_HINT, TRADING_LABEL } from './AccountSettings';
import { normalizeSettings, type KyaraSettings } from '../../../src/types/settings';
import { Amount, CardCell, chakra, num, plural, RARITY_NAMES, Seg, Switch } from './ui';

type DealFilter = 'ALL' | 'open' | 'sold';

const STATUS: Record<DealStatus, string> = { waiting: 'À vendre', listed: 'En vente', sold: 'Vendue', dropped: 'Plus suivie' };
const day = (ts: number) => new Date(ts).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
const signed = (n: number) => `${n > 0 ? '+' : ''}${chakra(n)}`;
const tone = (n: number) => (n < 0 ? 'err' : n > 0 ? 'ok' : undefined);

const Gain: React.FC<{ row: DealRow }> = ({ row }) => {
  if (row.isLone) return row.status === 'sold' ? <>{chakra(row.gain)}<span className="sub">reçu, carte cédée</span></> : <span className="mut">Aucun rachat</span>;
  if (row.status === 'dropped') return <span className="mut">Inconnu</span>;
  if (row.status === 'sold') return <strong className={tone(row.gain)}>{signed(row.gain)}</strong>;
  return <>{signed(row.gain)}<span className="sub">prévu</span></>;
};

/** Trading switches, then every copy bought to replace one put on sale, until what it really earned. */
export const DealsPanel: React.FC<{
  accounts: AccountSnapshot[];
  snap: AccountSnapshot;
  onSelect: (id: string) => void;
  onPatch: (id: string, patch: Partial<KyaraSettings>) => void;
  onInspectCard: (card: InspectableCard) => void;
  onOpenLot: () => void;
}> = ({ accounts, snap, onSelect, onPatch, onInspectCard, onOpenLot }) => {
  const [filter, setFilter] = useState<DealFilter>('ALL');
  const [accountId, setAccountId] = useState('ALL');
  const isMulti = accounts.length >= 2;
  const s = normalizeSettings(snap.settings);
  const today = tradingDay(snap);
  const onDay = (n: number) => Math.max(0, Math.min(100, (n / s.tradingDailyMax!) * 100));
  const isGoalFirst = Boolean(s.goal && s.goal.kind !== 'chakra');
  const toggle = (key: 'autoMarketEnabled' | 'tradingEnabled', label: string, hint: string) => (
    <section>
      <div className="opt">
        <h2>{label}</h2>
        <Switch on={Boolean(s[key])} label={label} onToggle={(next) => onPatch(snap.account.id, { [key]: next })} />
      </div>
      <p className="sub">{hint}</p>
    </section>
  );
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
        <dl className="figures">
          <div><dt>{report.sold > 0 ? `Gain réel sur ${plural(report.sold, 'carte revendue', 'cartes revendues')}` : 'Gain réel'}</dt><dd className={tone(report.gain)}><Amount value={report.gain} isSigned /></dd></div>
          <div><dt>Chakra immobilisé</dt><dd><Amount value={report.tied} /></dd></div>
          <div><dt>Cartes à vendre</dt><dd>{num(report.open)}</dd></div>
          <div><dt>Trades perdants</dt><dd className={report.losses > 0 ? 'err' : undefined}>{num(report.losses)}</dd></div>
        </dl>
        <div className="sechead">
          <Seg label="Trades affichés" value={filter} options={[['ALL', 'Tous'], ['open', 'En cours'], ['sold', 'Vendus']]} onChange={setFilter} />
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
              ? 'Aucun trade dans cette vue.'
              : "Aucun trade pour le moment. Allume le trading à droite : chaque carte vendue puis rachetée moins cher apparaîtra ici."}
          </p>
        ) : (
          <table className="deals">
            <thead>
              <tr><th scope="col">Carte</th><th scope="col">État</th><th scope="col">Rachat</th><th scope="col">Prix de vente</th><th scope="col">Gain</th></tr>
            </thead>
            <tbody>
              {rows.slice(0, 200).map((row) => (
                <tr key={`${row.accountName}-${row.id}`}>
                  <th scope="row">
                    <CardCell card={{ characterId: row.characterId, name: row.name, rarity: row.rarity ?? 'C' }} onInspectCard={onInspectCard}>
                      <span className="sub">{row.isLone ? 'Mise en vente' : row.isInvest ? 'Achetée' : 'Rachetée'} le {day(row.at)}{row.isRisky && ', trade risqué'}{row.isInvest && ', choisie sur Telegram'}{isMulti && `, ${row.accountName}`}</span>
                    </CardCell>
                  </th>
                  <td>
                    {STATUS[row.status]}
                    {row.blocked && <span className="sub warn">{row.blocked}</span>}
                    {row.soldAt && <span className="sub">le {day(row.soldAt)}</span>}
                  </td>
                  <td>{row.isLone ? <span className="mut">Pas rachetée</span> : chakra(row.paid)}</td>
                  <td>{chakra(row.price)}{(row.status === 'waiting' || row.status === 'dropped') && <span className="sub">visé</span>}</td>
                  <td><Gain row={row} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <aside className="detail scroll" aria-label="Trading">
        {isMulti && (
          <select className="select" aria-label="Compte à régler" value={snap.account.id} onChange={(e) => onSelect(e.target.value)}>
            {accounts.map((a) => <option key={a.account.id} value={a.account.id}>{a.account.name}</option>)}
          </select>
        )}
        {isGoalFirst && <p className="warn">Le trading reprendra à la fin de ton objectif en cours.</p>}
        {toggle('autoMarketEnabled', TRADING_LABEL, TRADING_HINT)}
        {toggle('tradingEnabled', RISKY_LABEL, RISKY_HINT)}
        {s.tradingEnabled && (
          <>
            <section>
              <div className="opt"><h2>{STAKE_LABEL}</h2>
              <NumberField label={STAKE_LABEL} value={s.tradingMaxStake!} min={1} max={50_000} unit="◆" onSave={(n) => onPatch(snap.account.id, { tradingMaxStake: n })} /></div>
              <div className="opt"><h2>{RATE_LABEL}</h2>
              <NumberField label={RATE_LABEL} value={s.tradingMinRate!} min={1} max={500} unit="%" onSave={(n) => onPatch(snap.account.id, { tradingMinRate: n })} /></div>
              <div className="opt"><h2>{DAILY_MAX_LABEL}</h2>
              <NumberField label={DAILY_MAX_LABEL} value={s.tradingDailyMax!} min={1} max={100_000} unit="◆" onSave={(n) => onPatch(snap.account.id, { tradingDailyMax: n })} /></div>
              {today.warning && <p className="sub warn">{today.warning} Il se change dans À valider.</p>}
              {s.askBeforeBuyAbove! > 0 && s.askBeforeBuyAbove! < s.tradingMaxStake! && <p className="sub">Au-dessus de {chakra(s.askBeforeBuyAbove!)}, le pilote te demande d'abord ton accord.</p>}
            </section>
          </>
        )}
        {(s.tradingEnabled || s.autoMarketEnabled) && (
          <section>
            <h2>Gain prévu aujourd'hui</h2>
            <p className={`total ${tone(today.gain) ?? ''}`}><Amount value={today.gain} isSigned /></p>
            {s.tradingEnabled && (
              <div className="day__bar" aria-hidden="true">
                <span className="prog prog--big"><i style={{ width: `${onDay(today.gain)}%` }} /></span>
                {[DAILY_FLOOR, DAILY_GOAL].filter((n) => n < s.tradingDailyMax!).map((n) => <b key={n} style={{ left: `${onDay(n)}%` }} />)}
              </div>
            )}
            <p>{today.status[0].toUpperCase() + today.status.slice(1)}</p>
          </section>
        )}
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
