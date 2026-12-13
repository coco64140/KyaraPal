import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import type { AccountMode, AccountSnapshot, ViewportBounds } from '../shared/types';
import { extractAccountMetrics } from './dashboard-metrics';
import { Seg } from './ui';

interface Props {
  snapshot: AccountSnapshot;
  modalOpen: boolean;
  onChangeMode: (id: string, mode: AccountMode) => void;
  onPatchSettings: (id: string, patch: Record<string, unknown>) => void;
  onReload: (id: string) => void;
  onRefresh: (id: string) => void;
  onBounds: (bounds: ViewportBounds | null) => void;
}

/** Toolbar above the embedded Kyara site, with the guided login steps. The host area is covered by a native view. */
export const HybridViewport: React.FC<Props> = ({
  snapshot,
  modalOpen,
  onChangeMode,
  onPatchSettings,
  onReload,
  onRefresh,
  onBounds
}) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const { account, settings } = snapshot;
  const [justLoggedInId, setJustLoggedInId] = useState<string | null>(snapshot.needsLogin ? account.id : null);
  const metrics = extractAccountMetrics(snapshot);

  useEffect(() => {
    if (snapshot.needsLogin) setJustLoggedInId(account.id);
  }, [account.id, snapshot.needsLogin]);

  useEffect(() => {
    const el = hostRef.current;
    if (!el || modalOpen) {
      onBounds(null);
      return;
    }
    const pushBounds = () => {
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) {
        onBounds(null);
        return;
      }
      onBounds({ x: r.left, y: r.top, width: r.width, height: r.height });
    };
    pushBounds();
    const obs = new ResizeObserver(pushBounds);
    obs.observe(el);
    window.addEventListener('resize', pushBounds);
    return () => {
      obs.disconnect();
      window.removeEventListener('resize', pushBounds);
      onBounds(null);
    };
  }, [account.id, account.mode, modalOpen, onBounds]);

  const backToAccounts = () => {
    setJustLoggedInId(null);
    onChangeMode(account.id, 'silent');
  };

  return (
    <>
      <div className="site">
        <button type="button" className="icon" onClick={() => onChangeMode(account.id, 'silent')} aria-label="Retour aux comptes" title="Retour aux comptes">
          <ArrowLeft size={18} aria-hidden="true" />
        </button>
        <button type="button" className="icon" onClick={() => onReload(account.id)} aria-label="Recharger la page Kyara" title="Recharger la page">
          <RefreshCw size={16} aria-hidden="true" />
        </button>
        <b className="cut">{account.name}</b>
        <span className="sub grow cut">
          {account.mode === 'manual'
            ? 'Le pilote est en pause pendant que tu joues'
            : settings.autoBoosterEnabled === false && 'Tu ouvres les boosters toi-même'}
        </span>
        <Seg
          label="Façon de jouer"
          value={account.mode}
          options={[['hybrid', 'Avec les outils'], ['manual', 'Jeu libre']]}
          onChange={(mode) => onChangeMode(account.id, mode)}
        />
      </div>

      {snapshot.needsLogin ? (
        <div className="site__help">
          <span className="grow">
            {snapshot.isGuest
              ? 'Tu es en session invité. Connecte-toi à ton vrai compte Kyara ci-dessous, le pilote attend.'
              : 'Connecte-toi à ton compte Kyara ci-dessous. Le pilote attend que ce soit fait.'}
          </span>
          <button type="button" className="btn" onClick={() => onRefresh(account.id)}>Vérifier la connexion</button>
        </div>
      ) : justLoggedInId === account.id && metrics.synced ? (
        <div className="site__help">
          <span className="grow">
            <span className="ok">Connecté</span> en tant que {metrics.pseudo || account.name}.
          </span>
          {settings.masterEnabled ? (
            <button type="button" className="btn btn--primary" onClick={backToAccounts}>Retour aux comptes</button>
          ) : (
            <>
              <button type="button" className="btn" onClick={backToAccounts}>Laisser en pause</button>
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => {
                  onPatchSettings(account.id, { masterEnabled: true });
                  backToAccounts();
                }}
              >
                Lancer le pilote
              </button>
            </>
          )}
        </div>
      ) : null}

      <div ref={hostRef} className="site__host" />
    </>
  );
};
