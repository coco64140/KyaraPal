import React, { useEffect, useState } from 'react';

export interface PricePointView {
  at: number;
  median7d: number | null;
  lowestFixed: number | null;
  sales7d: number | null;
}

export interface PriceAlertInput {
  characterId: number;
  name: string;
  below?: number | null;
  above?: number | null;
}

export interface PriceHistoryResult {
  available: boolean;
  points: PricePointView[];
  alert: PriceAlertInput | null;
}

const W = 320;
const H = 90;

/** SVG polyline for one series; gaps (null values) are skipped. */
function linePath(points: PricePointView[], pick: (p: PricePointView) => number | null, t0: number, t1: number, max: number): string {
  const span = Math.max(1, t1 - t0);
  return points
    .filter((p) => pick(p) !== null)
    .map((p) => `${((p.at - t0) / span) * W},${H - (pick(p)! / max) * (H - 6) - 3}`)
    .join(' ');
}

/** 30-day price chart of one card, with buy-below / sell-above alert thresholds. */
export const PriceHistoryPanel: React.FC<{ characterId: number; name: string; onClose: () => void }> = ({ characterId, name, onClose }) => {
  const [data, setData] = useState<PriceHistoryResult | null>(null);
  const [below, setBelow] = useState('');
  const [above, setAbove] = useState('');
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setData(null);
    setStatus(null);
    void window.kyaraDesktop.getPriceHistory(characterId, 30).then((res) => {
      if (!alive) return;
      setData(res);
      setBelow(res.alert?.below ? String(res.alert.below) : '');
      setAbove(res.alert?.above ? String(res.alert.above) : '');
    });
    return () => { alive = false; };
  }, [characterId]);

  const save = async () => {
    try {
      const saved = await window.kyaraDesktop.setPriceAlert({
        characterId,
        name,
        below: below.trim() ? Number(below) : null,
        above: above.trim() ? Number(above) : null
      });
      setStatus(saved ? 'Alerte enregistrée.' : 'Alerte supprimée.');
    } catch {
      setStatus('Seuil invalide.');
    }
  };

  const points = data?.points || [];
  const values = points.flatMap((p) => [p.median7d, p.lowestFixed]).filter((v): v is number => v !== null);
  const max = Math.max(1, ...values) * 1.1;
  const t1 = Date.now();
  const t0 = t1 - 30 * 86_400_000;
  const last = points[points.length - 1];

  return (
    <div className="card card--compact" aria-label={`Historique des prix de ${name}`}>
      <div className="panel__head">
        <b>Prix de {name} (30 j)</b>
        <button type="button" className="btn btn--sm" onClick={onClose} aria-label="Fermer l'historique des prix">×</button>
      </div>
      {!data ? (
        <span style={{ fontSize: 11.5, color: 'var(--mut)' }}>Chargement…</span>
      ) : !data.available ? (
        <span style={{ fontSize: 11.5, color: 'var(--mut)' }}>Historique indisponible sur cette installation.</span>
      ) : points.length === 0 ? (
        <span style={{ fontSize: 11.5, color: 'var(--mut)' }}>Pas encore de relevé : les prix sont enregistrés à chaque cycle du pilote.</span>
      ) : (
        <>
          <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label="Courbe de la médiane 7 j et de l'offre la plus basse">
            <polyline fill="none" stroke="var(--gold)" strokeWidth="2" points={linePath(points, (p) => p.median7d, t0, t1, max)} />
            <polyline fill="none" stroke="var(--mut)" strokeWidth="1.5" strokeDasharray="4 3" points={linePath(points, (p) => p.lowestFixed, t0, t1, max)} />
          </svg>
          <span style={{ fontSize: 11, color: 'var(--mut)' }}>
            Trait plein : médiane 7 j ({last?.median7d ?? '?'} ◆). Pointillés : offre la plus basse ({last?.lowestFixed ?? '?'} ◆). {points.length} relevé(s).
          </span>
        </>
      )}
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginTop: 6 }}>
        <label style={{ fontSize: 11.5 }}>
          Alerte si ≤{' '}
          <input className="input input--num" type="number" min={1} value={below} onChange={(e) => setBelow(e.target.value)} aria-label="Seuil bas en chakra" style={{ width: 80 }} />
        </label>
        <label style={{ fontSize: 11.5 }}>
          ou ≥{' '}
          <input className="input input--num" type="number" min={1} value={above} onChange={(e) => setAbove(e.target.value)} aria-label="Seuil haut en chakra" style={{ width: 80 }} />
        </label>
        <button type="button" className="btn btn--sm btn--primary" onClick={() => void save()}>Enregistrer</button>
        {status && <span role="status" style={{ fontSize: 11 }}>{status}</span>}
      </div>
    </div>
  );
};
