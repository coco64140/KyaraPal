import React, { useMemo } from 'react';
import { BarChart3, Flame, Gem, Layers, Sparkles, TrendingUp } from 'lucide-react';
import type { AccountSnapshot } from '../shared/types';
import type { InspectableCard } from './CardFoilModal';
import { buildEconomyReport } from './economy-analytics';
import { useFoilTilt } from './useGameFeel';

interface EconomyPanelProps {
  accounts: AccountSnapshot[];
  onInspectCard?: (card: InspectableCard) => void;
}

const HallCard: React.FC<{ item: InspectableCard; idx: number; onInspectCard?: (c: InspectableCard) => void }> = ({
  item,
  idx,
  onInspectCard
}) => {
  const isMythic = item.rarity === 'M';
  const tilt = useFoilTilt<HTMLButtonElement>({ maxDeg: 5 });

  return (
    <button
      ref={tilt.ref}
      type="button"
      className={`pull-card km-foil-card ${isMythic ? 'pull-card--mythic' : 'pull-card--legendary km-foil-card--legendary'}`}
      style={{
        textAlign: 'left',
        color: 'var(--fg)',
        ...(isMythic ? { '--shiny-delay': `${(idx % 4) * 1.1}s` } : {})
      } as React.CSSProperties}
      onPointerMove={tilt.onPointerMove}
      onPointerLeave={tilt.onPointerLeave}
      onClick={() => onInspectCard?.(item)}
    >
      {item.image ? (
        <img src={item.image} alt={item.name} width={38} height={52} loading="lazy" />
      ) : (
        <div className="collection-card-tile__placeholder">{item.rarity}</div>
      )}
      <div className="pull-card__info">
        <div className="pull-card__name">
          <span className={`rarity-dot rarity-dot--${item.rarity}`} aria-hidden="true" />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.name}</span>
        </div>
        <div className="pull-card__sub">
          {item.medianPrice ? `${item.medianPrice.toLocaleString('fr-FR')} ◆` : 'Rare'}
          {item.accountName ? ` · ${item.accountName}` : ''}
        </div>
      </div>
    </button>
  );
};

/** Economy & 24h Chakra Analytics dashboard exclusively for KyaraPal. */
export const EconomyPanel: React.FC<EconomyPanelProps> = ({ accounts, onInspectCard }) => {
  const report = useMemo(() => buildEconomyReport(accounts), [accounts]);
  const maxVal = Math.max(10, report.maxHourlyTotal);
  const chartW = 720;
  const chartH = 148;
  const barSlot = chartW / report.hourlyBuckets.length;
  const barW = Math.max(10, barSlot - 7);

  return (
    <div className="economy-page">
      <div className="economy-kpis">
        <div className="economy-kpi">
          <span className="economy-kpi__lbl"><Gem size={12} color="var(--gold)" aria-hidden="true" /> Chakra généré cumulé</span>
          <b className="economy-kpi__val" style={{ color: 'var(--gold)' }}>+{report.totalGenerated.toLocaleString('fr-FR')} ◆</b>
          <span className="economy-kpi__sub">
            {report.totalCardsSold} ventes ({report.totalSalesChakra.toLocaleString('fr-FR')} ◆) · {report.totalCardsRecycled} recyclées
          </span>
        </div>

        <div className="economy-kpi">
          <span className="economy-kpi__lbl"><TrendingUp size={12} color="var(--ok)" aria-hidden="true" /> Rythme 24 dernières heures</span>
          <b className="economy-kpi__val" style={{ color: 'var(--ok)' }}>+{report.last24hTotal.toLocaleString('fr-FR')} ◆</b>
          <span className="economy-kpi__sub">
            {report.chakraPerHour > 0 ? `Moy. ${report.chakraPerHour.toLocaleString('fr-FR')} ◆ / heure active` : 'En attente de données 24h'}
          </span>
        </div>

        <div className="economy-kpi">
          <span className="economy-kpi__lbl"><Layers size={12} color="var(--cyan)" aria-hidden="true" /> Album &amp; Renaissance</span>
          <b className="economy-kpi__val">{report.avgAlbumPct}%</b>
          <span className="economy-kpi__sub">Meilleure Renaissance : {report.bestRenaissancePct}%</span>
        </div>

        <div className="economy-kpi">
          <span className="economy-kpi__lbl"><Flame size={12} color="var(--acc)" aria-hidden="true" /> Tirages rares cumulés</span>
          <b className="economy-kpi__val">{report.totalMythics} M · {report.totalLegendaries} L</b>
          <span className="economy-kpi__sub">{report.totalBoostersOpened.toLocaleString('fr-FR')} boosters ouverts</span>
        </div>
      </div>

      <section className="economy-chart-panel" aria-label="Courbe Chakra des dernières 24 heures">
        <div className="panel__head">
          <h2 className="panel__title"><BarChart3 size={14} color="var(--gold)" aria-hidden="true" /> Revenus Chakra sur 24h</h2>
          <div className="economy-legend">
            <span><i className="economy-legend__dot" style={{ background: 'var(--gold)' }} />Ventes</span>
            <span><i className="economy-legend__dot" style={{ background: 'var(--cyan)' }} />Recyclage</span>
          </div>
        </div>

        <svg className="economy-svg" viewBox={`0 0 ${chartW} ${chartH + 22}`} role="img" aria-label="Histogramme des gains de Chakra sur 24 heures">
          {[0.25, 0.5, 0.75, 1].map((ratio) => {
            const y = Math.round(chartH - chartH * ratio);
            return <line key={ratio} x1={0} x2={chartW} y1={y} y2={y} stroke="var(--line)" strokeDasharray="3 4" />;
          })}

          {report.hourlyBuckets.map((b, i) => {
            const x = i * barSlot + (barSlot - barW) / 2;
            const totalH = Math.round((b.totalChakra / maxVal) * (chartH - 10));
            const salesH = b.totalChakra > 0 ? Math.round((b.salesChakra / b.totalChakra) * totalH) : 0;
            const recH = Math.max(0, totalH - salesH);
            const salesY = chartH - salesH;
            const recY = salesY - recH;

            return (
              <g key={b.hourTs}>
                <title>{`${b.label} : +${b.totalChakra.toLocaleString('fr-FR')} ◆ (Ventes ${b.salesChakra} ◆ · Recyclage ${b.recycleChakra} ◆)`}</title>
                <rect x={x} y={chartH - 2} width={barW} height={2} rx={1} fill="var(--raise)" />
                {salesH > 0 && <rect x={x} y={salesY} width={barW} height={salesH} rx={2} fill="var(--gold)" />}
                {recH > 0 && <rect x={x} y={recY} width={barW} height={recH} rx={2} fill="var(--cyan)" />}
                {i % 3 === 0 && (
                  <text x={x + barW / 2} y={chartH + 15} textAnchor="middle" fill="var(--mut)" fontSize="10" fontFamily="var(--mono)">
                    {b.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </section>

      <div className="economy-split">
        <section className="panel">
          <div className="panel__head">
            <h2 className="panel__title">Rendement par compte</h2>
          </div>
          <table className="economy-table">
            <thead>
              <tr>
                <th>Compte</th>
                <th className="is-num">Solde</th>
                <th className="is-num">Généré</th>
                <th className="is-num">Ventes</th>
                <th className="is-num">Album</th>
              </tr>
            </thead>
            <tbody>
              {report.perAccount.map((row) => (
                <tr key={row.accountId}>
                  <td>
                    <b style={{ color: 'var(--fg)' }}>{row.accountName}</b>
                    {row.pseudo && <span style={{ color: 'var(--mut)', marginLeft: 5, fontSize: 11 }}>@{row.pseudo}</span>}
                  </td>
                  <td className="is-num" style={{ color: 'var(--gold)' }}>{row.chakra.toLocaleString('fr-FR')} ◆</td>
                  <td className="is-num" style={{ color: 'var(--ok)' }}>+{row.totalGenerated.toLocaleString('fr-FR')} ◆</td>
                  <td className="is-num">{row.cardsSold}</td>
                  <td className="is-num">{row.completionPct}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="panel">
          <div className="panel__head">
            <h2 className="panel__title"><Sparkles size={14} color="var(--gold)" aria-hidden="true" /> Hall of Fame</h2>
          </div>
          {report.hallOfFame.length === 0 ? (
            <div style={{ color: 'var(--mut)', fontSize: 12 }}>Aucun drop Mythique ou Légendaire enregistré.</div>
          ) : (
            <div className="hall-grid">
              {report.hallOfFame.map((item, idx) => (
                <HallCard key={item.key} item={item} idx={idx} onInspectCard={onInspectCard} />
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
