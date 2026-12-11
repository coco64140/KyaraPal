import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, LogIn, RefreshCw } from 'lucide-react';
import type { AccountMode, AccountSnapshot, ViewportBounds } from '../shared/types';
import { extractAccountMetrics } from './dashboard-metrics';

interface Props {
  snapshot: AccountSnapshot;
  modalOpen: boolean;
  onChangeMode: (id: string, mode: AccountMode) => void;
  onPatchSettings: (id: string, patch: Record<string, unknown>) => void;
  onReload: (id: string) => void;
  onRefresh: (id: string) => void;
  onBounds: (bounds: ViewportBounds | null) => void;
}

/** Live embedded Kyara webview bar with guided login progression and return to Arrière-plan mode. */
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
  const [loginBannerAccountId, setLoginBannerAccountId] = useState<string | null>(
    snapshot.needsLogin ? account.id : null
  );
  const metrics = extractAccountMetrics(snapshot);

  useEffect(() => {
    if (snapshot.needsLogin) setLoginBannerAccountId(account.id);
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

  return (
    <>
      <div className="hybrid-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button type="button" className="btn btn--sm" onClick={() => onChangeMode(account.id, 'silent')}>
            <ArrowLeft size={12} aria-hidden="true" /> Retour au tableau de bord
          </button>
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => onReload(account.id)}
            title="Recharger la page"
            aria-label="Recharger la page Kyara"
          >
            <RefreshCw size={12} aria-hidden="true" />
          </button>
          <b>{account.name}</b>
          <span className={`tag tag--${account.mode}`}>
            {account.mode === 'hybrid' ? 'Avec outils' : 'Jeu libre (bot en pause)'}
          </span>
          {account.mode === 'hybrid' && settings.autoBoosterEnabled === false && (
            <span className="tag" style={{ color: '#ffd699' }}>Boosters manuels activés</span>
          )}
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            aria-pressed={account.mode === 'hybrid'}
            className={`btn btn--sm ${account.mode === 'hybrid' ? 'btn--primary' : ''}`}
            onClick={() => onChangeMode(account.id, 'hybrid')}
          >
            Avec outils
          </button>
          <button
            type="button"
            aria-pressed={account.mode === 'manual'}
            className={`btn btn--sm ${account.mode === 'manual' ? 'btn--primary' : ''}`}
            onClick={() => onChangeMode(account.id, 'manual')}
          >
            Jeu libre
          </button>
        </div>
      </div>

      {snapshot.needsLogin ? (
        <div className="login-helper-bar">
          <span>
            <LogIn size={13} aria-hidden="true" style={{ verticalAlign: 'middle', marginRight: 6 }} />
            {snapshot.isGuest ? (
              <>
                <b>Session invité détectée</b> — Connecte-toi à ton vrai compte Kyara (Discord) ci-dessous. Le pilote reste en pause tant que tu es en invité.
              </>
            ) : (
              <>
                <b>Étape 1/2 — Connecte-toi à ton compte Kyara (Discord) ci-dessous.</b> Le pilote reste en pause jusqu'à la connexion.
              </>
            )}
          </span>
          <button type="button" className="btn btn--sm" onClick={() => onRefresh(account.id)}>
            <RefreshCw size={11} aria-hidden="true" /> Vérifier la connexion
          </button>
        </div>
      ) : loginBannerAccountId === account.id && metrics.synced ? (
        <div className="login-helper-bar login-helper-bar--ok">
          <span>
            <CheckCircle2 size={13} aria-hidden="true" style={{ verticalAlign: 'middle', marginRight: 6 }} />
            <b>Connecté en tant que {metrics.pseudo || account.name} !</b> Ton compte est synchronisé et prêt.
          </span>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {!settings.masterEnabled ? (
              <>
                <button
                  type="button"
                  className="btn btn--sm btn--primary"
                  onClick={() => {
                    setLoginBannerAccountId(null);
                    onPatchSettings(account.id, { masterEnabled: true });
                    onChangeMode(account.id, 'silent');
                  }}
                >
                  Activer le pilote &amp; passer en Arrière-plan
                </button>
                <button
                  type="button"
                  className="btn btn--sm"
                  onClick={() => {
                    setLoginBannerAccountId(null);
                    onChangeMode(account.id, 'silent');
                  }}
                >
                  Passer en pause
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn btn--sm btn--primary"
                onClick={() => {
                  setLoginBannerAccountId(null);
                  onChangeMode(account.id, 'silent');
                }}
              >
                Passer en Arrière-plan
              </button>
            )}
          </div>
        </div>
      ) : null}

      <div ref={hostRef} className="viewport-host">
        {modalOpen && (
          <div style={{ padding: 24, color: 'var(--mut)' }}>
            Vue Kyara temporairement masquée pendant la boîte de dialogue…
          </div>
        )}
      </div>
    </>
  );
};
