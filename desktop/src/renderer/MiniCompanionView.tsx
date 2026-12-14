import React, { useMemo } from 'react';
import { Maximize2 } from 'lucide-react';
import type { AccountSnapshot } from '../shared/types';
import { extractAccountMetrics, MYTHIC_PITY_CAP } from './dashboard-metrics';
import { Brand, CardThumb, chakra, plural, Switch } from './ui';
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
  const { display } = useAnimatedNumber(m.chakra);
  const countdown = useLiveCountdown(m.nextFreeAt) || m.nextFreeLabel;

  return (
    <div className="mini__row">
      <div className="mini__head">
        <b className="cut">{snap.account.name}</b>
        {snap.needsLogin ? (
          <span className="warn">Connexion à faire</span>
        ) : (
          <Switch
            on={Boolean(snap.settings?.masterEnabled)}
            label={`Pilote de ${snap.account.name}`}
            onToggle={(next) => onToggleMaster(snap.account.id, next)}
          />
        )}
      </div>
      {m.synced && (
        <>
          <div>
            <span>{chakra(display)}</span>
            <span>
              {m.freePacks} sur {m.freePacksMax} boosters
              {m.bonusPacks > 0 && `, ${m.bonusPacks} bonus`}
            </span>
          </div>
          <div className="sub">
            <span className={m.isPityNear ? 'warn' : undefined}>
              {m.isPityNear ? `Mythique dans ${plural(m.pityRemaining, 'pack')}` : `Pitié ${m.pity} sur ${MYTHIC_PITY_CAP}`}
            </span>
            {m.isGoldenReady ? <span className="ok">Pack doré prêt</span> : countdown && <span>Prochain booster : {countdown}</span>}
          </div>
          <span className="prog"><i className={m.isPityNear ? 'is-near' : undefined} style={{ width: `${m.pityPct}%` }} /></span>
        </>
      )}
    </div>
  );
};

/** Compact always-on-top window for keeping an eye on the pilots while playing. */
export const MiniCompanionView: React.FC<MiniCompanionViewProps> = ({
  accounts,
  activeCount,
  onExpand,
  onPauseAll,
  onResumeAll,
  onToggleAccountMaster
}) => {
  const latest = useMemo(
    () =>
      accounts
        .flatMap((snap) => (snap.bestPulls.length ? snap.bestPulls : snap.dashboard?.bestPulls || []).map((p) => ({ ...p, accountName: snap.account.name })))
        .filter((p) => p.rarity === 'M' || p.rarity === 'L')
        .sort((a, b) => Number(b.pulledAt || 0) - Number(a.pulledAt || 0))[0] || null,
    [accounts]
  );

  return (
    <div className="mini">
      <header className="mini__bar">
        <Brand size={20} />
        <b className="grow">KyaraPal</b>
        <button type="button" className="btn" onClick={activeCount > 0 ? onPauseAll : onResumeAll}>
          {activeCount > 0 ? 'Tout mettre en pause' : 'Tout relancer'}
        </button>
        <button type="button" className="icon" onClick={onExpand} aria-label="Revenir à la fenêtre complète" title="Revenir à la fenêtre complète">
          <Maximize2 size={16} aria-hidden="true" />
        </button>
      </header>

      <div className="mini__list scroll">
        {accounts.map((snap) => (
          <MiniAccountRow key={snap.account.id} snap={snap} onToggleMaster={onToggleAccountMaster} />
        ))}
      </div>

      {latest && (
        <button type="button" className="mini__drop" data-rarity={latest.rarity} onClick={onExpand}>
          <CardThumb rarity={latest.rarity ?? 'M'} image={latest.image} />
          <span className="grow">
            <span className="row__name cut">{latest.name}</span>
            <span className="sub">
              <span className="rarity">{latest.rarity === 'M' ? 'Mythique' : 'Légendaire'}</span>
              {latest.medianPrice ? `, ${chakra(latest.medianPrice)}` : ''}
              {accounts.length >= 2 ? `, ${latest.accountName}` : ''}
            </span>
          </span>
        </button>
      )}
    </div>
  );
};
