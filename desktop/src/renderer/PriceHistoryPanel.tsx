import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';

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
    <section className="price" aria-label={`Historique des prix de ${name}`}>
      <div className="trade__main">
        <h2 className="grow cut">Prix de {name} sur 30 jours</h2>
        <button type="button" className="icon" onClick={onClose} aria-label="Fermer l'historique des prix">
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      {!data ? (
        <p className="sub">Chargement…</p>
      ) : !data.available ? (
        <p className="sub">Historique indisponible sur cette installation.</p>
      ) : points.length === 0 ? (
        <p className="sub">Pas encore de relevé : les prix sont enregistrés à chaque passage du pilote.</p>
      ) : (
        <>
          <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" role="img" aria-label="Courbe de la médiane sur 7 jours et de l'offre la plus basse">
            <polyline fill="none" stroke="var(--ink)" strokeWidth="2" vectorEffect="non-scaling-stroke" points={linePath(points, (p) => p.median7d, t0, t1, max)} />
            <polyline fill="none" stroke="var(--ink-3)" strokeWidth="1.5" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" points={linePath(points, (p) => p.lowestFixed, t0, t1, max)} />
          </svg>
          <p className="sub">
            Trait plein : médiane sur 7 jours ({last?.median7d ?? '?'} ◆). Pointillés : offre la plus basse ({last?.lowestFixed ?? '?'} ◆).
          </p>
        </>
      )}
      <div className="price__alert">
        <span>M'avertir sous</span>
        <input className="input input--num" type="number" min={1} value={below} onChange={(e) => setBelow(e.target.value)} aria-label="Seuil bas en chakra" />
        <span>ou au-dessus de</span>
        <input className="input input--num" type="number" min={1} value={above} onChange={(e) => setAbove(e.target.value)} aria-label="Seuil haut en chakra" />
        <button type="button" className="btn" onClick={() => void save()}>Enregistrer</button>
        {status && <span role="status" className="sub">{status}</span>}
      </div>
    </section>
  );
};
