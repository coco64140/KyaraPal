import React, { useMemo } from 'react';
import { Maximize2, Pause, Play, Sparkles } from 'lucide-react';
import type { AccountSnapshot, StoredBestPull } from '../shared/types';
import { extractAccountMetrics, MYTHIC_PITY_CAP } from './dashboard-metrics';
import { useAnimatedNumber, useLiveCountdown } from './useGameFeel';

interface MiniCompanionViewProps {
  accounts: AccountSnapshot[];
  activeCount: number;
  onExpand: () => void;
  onPauseAll: () => void;
  onResumeAll: () => void;
  onToggleAccountMaster: (id: string, next: boolean) => void;
}

const MiniAccountRow: React.FC<{
  snap: AccountSnapshot;
  onToggleMaster: (id: string, next: boolean) => void;
}> = ({ snap, onToggleMaster }) => {
  const m = extractAccountMetrics(snap);
  const isOn = Boolean(snap.settings?.masterEnabled);
  const chakraAnim = useAnimatedNumber(m.chakra);
  const countdown = useLiveCountdown(m.nextFreeAt) || m.nextFreeLabel;

  return (
    <div className="mini-card">
      <div className="mini-card__head">
        <span className="mini-card__title">
          <span className={`status-dot ${snap.needsLogin ? 'login' : isOn ? 'on' : ''}`} />
          <span className="mini-card__name">{snap.account.name}</span>
          {m.renaissanceCount > 0 && <span className="acc-rebirth-pill">✦ R{m.renaissanceCount}</span>}
        </span>

        {snap.needsLogin ? (
          <span className="pill pill--warn" style={{ padding: '2px 7px', fontSize: 10 }}>Connexion</span>
        ) : (
          <button
            type="button"
            className={`pill ${isOn ? 'pill--ok' : ''}`}
            style={{ padding: '2px 8px', fontSize: 10.5 }}
            onClick={() => onToggleMaster(snap.account.id, !isOn)}
          >
            {isOn ? 'Actif' : 'Pause'}
          </button>
        )}
      </div>

      <div className="mini-card__stats">
        <div className="mini-stat">
          <span className="mini-stat__lbl">Chakra</span>
          <b className="mini-stat__val" style={{ color: 'var(--gold)' }}>
            {m.synced ? `${chakraAnim.display.toLocaleString('fr-FR')} ◆` : '—'}
          </b>
        </div>
        <div className="mini-stat">
          <span className="mini-stat__lbl">Boosters</span>
          <b className="mini-stat__val" style={m.freePacks > 0 ? { color: 'var(--ok)' } : undefined}>
            {m.synced ? `${m.freePacks}/${m.freePacksMax}${m.bonusPacks > 0 ? ` +${m.bonusPacks}` : ''}` : '—'}
          </b>
          {m.synced && (countdown || m.isGoldenReady) && (
            <span style={{ fontSize: 9.5, color: m.isGoldenReady ? 'var(--gold)' : 'var(--mut)' }}>
              {m.isGoldenReady ? 'Pack Doré prêt' : countdown}
            </span>
          )}
        </div>
        <div className="mini-stat">
          <span className="mini-stat__lbl">Pitié</span>
          <b className="mini-stat__val" style={{ color: m.isPityNear ? 'var(--gold)' : 'var(--fg)' }}>
            {m.synced ? `${m.pity}/${MYTHIC_PITY_CAP}` : '—'}
          </b>
        </div>
      </div>

      <div className="pity-bar" aria-hidden="true">
        <div
          className={`pity-bar__fill is-${m.pityHeat}`}
          style={{ '--pity-scale': m.synced ? m.pityPct / 100 : 0 } as React.CSSProperties}
        />
      </div>
    </div>
  );
};

/** Compact always-on-top obsidian companion widget for second-screen monitoring. */
export const MiniCompanionView: React.FC<MiniCompanionViewProps> = ({
  accounts,
  activeCount,
  onExpand,
  onPauseAll,
  onResumeAll,
  onToggleAccountMaster
}) => {
  const latestTrophy = useMemo(() => {
    const pulls: Array<StoredBestPull & { accountName: string }> = [];
    for (const snap of accounts) {
      const list = snap.bestPulls.length ? snap.bestPulls : snap.dashboard?.bestPulls || [];
      for (const p of list) {
        if (p?.rarity === 'M' || p?.rarity === 'L') pulls.push({ ...p, accountName: snap.account.name });
      }
    }
    pulls.sort((a, b) => Number(b.pulledAt || 0) - Number(a.pulledAt || 0));
    return pulls[0] || null;
  }, [accounts]);

  return (
    <div className="mini-shell">
      <header className="mini-topbar">
        <span className="mini-topbar__brand">
          <span className="mini-seal" aria-hidden="true">キ</span>
          <span>Kyara Mini</span>
        </span>

        <div style={{ display: 'flex', gap: 5 }}>
          <button
            type="button"
            className="btn btn--sm btn--ghost"
            onClick={activeCount > 0 ? onPauseAll : onResumeAll}
            title={activeCount > 0 ? 'Tout pauser' : 'Tout activer'}
          >
            {activeCount > 0 ? <Pause size={12} aria-hidden="true" /> : <Play size={12} aria-hidden="true" />}
          </button>
          <button type="button" className="btn btn--sm btn--primary" onClick={onExpand} title="Revenir en vue complète">
            <Maximize2 size={11} aria-hidden="true" /> Agrandir
          </button>
        </div>
      </header>

      <div className="mini-list">
        {accounts.map((snap) => (
          <MiniAccountRow key={snap.account.id} snap={snap} onToggleMaster={onToggleAccountMaster} />
        ))}
      </div>

      {latestTrophy && (
        <button
          type="button"
          className={`mini-drop-foot ${latestTrophy.rarity === 'M' ? 'pull-card--mythic' : 'pull-card--legendary'}`}
          onClick={onExpand}
          title="Cliquer pour agrandir et inspecter le drop"
        >
          {latestTrophy.image ? (
            <img src={latestTrophy.image} alt={latestTrophy.name} />
          ) : (
            <div className="mini-drop-foot__placeholder">{latestTrophy.rarity}</div>
          )}
          <div className="mini-drop-foot__body">
            <span className="mini-drop-foot__title">
              <Sparkles size={10} color="var(--gold)" style={{ verticalAlign: 'middle', marginRight: 4 }} aria-hidden="true" />
              {latestTrophy.name}
            </span>
            <span className="mini-drop-foot__sub">
              {latestTrophy.medianPrice ? `${latestTrophy.medianPrice.toLocaleString('fr-FR')} ◆` : latestTrophy.rarity}
              {accounts.length >= 2 && latestTrophy.accountName ? ` · ${latestTrophy.accountName}` : ''}
            </span>
          </div>
        </button>
      )}
    </div>
  );
};
