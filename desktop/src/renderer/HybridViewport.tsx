import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import type { AccountMode, AccountSnapshot, CockpitDrawerBounds, ViewportBounds } from '../shared/types';
import { isAndroid } from './android-host';
import { extractAccountMetrics } from './dashboard-metrics';
import { Switch } from './ui';

const TOOLS_KEY = 'kyarapal_tools_open';

interface Props {
  accounts: AccountSnapshot[];
  snapshot: AccountSnapshot;
  modalOpen: boolean;
  onChangeMode: (id: string, mode: AccountMode) => void;
  onSwitchAccount: (id: string) => void;
  onPatchSettings: (id: string, patch: Record<string, unknown>) => void;
  onReload: (id: string) => void;
  onRefresh: (id: string) => void;
  onBounds: (bounds: ViewportBounds | null) => void;
  onToolsBounds: (tools: CockpitDrawerBounds | null) => void;
}

/** Keeps a native view exactly over a host element. Pushes null while hidden, since native views paint above dialogs. */
function useNativeBounds(hostRef: React.RefObject<HTMLDivElement | null>, visible: boolean, push: (b: ViewportBounds | null) => void): void {
  useEffect(() => {
    const el = hostRef.current;
    if (!el || !visible) {
      push(null);
      return;
    }
    const sync = () => {
      const r = el.getBoundingClientRect();
      push(r.width > 0 && r.height > 0 ? { x: r.left, y: r.top, width: r.width, height: r.height } : null);
    };
    sync();
    const obs = new ResizeObserver(sync);
    obs.observe(el);
    window.addEventListener('resize', sync);
    return () => {
      obs.disconnect();
      window.removeEventListener('resize', sync);
      push(null);
    };
  }, [hostRef, visible, push]);
}

/** The embedded Kyara site, full width, with the tools beside it on demand. Both hosts are covered by native views. */
export const HybridViewport: React.FC<Props> = ({
  accounts,
  snapshot,
  modalOpen,
  onChangeMode,
  onSwitchAccount,
  onPatchSettings,
  onReload,
  onRefresh,
  onBounds,
  onToolsBounds
}) => {
  const siteRef = useRef<HTMLDivElement>(null);
  const toolsRef = useRef<HTMLDivElement>(null);
  const { account, settings } = snapshot;
  const [toolsWanted, setToolsWanted] = useState(() => !isAndroid() && localStorage.getItem(TOOLS_KEY) === '1');
  const [justLoggedInId, setJustLoggedInId] = useState<string | null>(snapshot.needsLogin ? account.id : null);
  const metrics = extractAccountMetrics(snapshot);
  const toolsOpen = toolsWanted && !snapshot.needsLogin;
  const pilotOn = Boolean(settings.masterEnabled) && account.mode !== 'manual';

  const pushTools = useCallback(
    (bounds: ViewportBounds | null) => onToolsBounds(bounds && { accountId: account.id, bounds }),
    [account.id, onToolsBounds]
  );
  useNativeBounds(siteRef, !modalOpen, onBounds);
  useNativeBounds(toolsRef, toolsOpen && !modalOpen, pushTools);

  const toggleTools = () => {
    localStorage.setItem(TOOLS_KEY, toolsWanted ? '0' : '1');
    setToolsWanted(!toolsWanted);
  };

  const togglePilot = (next: boolean) => {
    // Profiles saved before this screen may still be in "manual", which keeps the pilot paused.
    if (account.mode === 'manual') onChangeMode(account.id, 'hybrid');
    onPatchSettings(account.id, { masterEnabled: next });
  };

  useEffect(() => {
    if (snapshot.needsLogin) setJustLoggedInId(account.id);
  }, [account.id, snapshot.needsLogin]);

  const backToAccounts = () => {
    setJustLoggedInId(null);
    onChangeMode(account.id, 'silent');
  };

  return (
    <>
      <div className="site">
        <button type="button" className="icon" onClick={backToAccounts} aria-label="Retour aux comptes" title="Retour aux comptes">
          <ArrowLeft size={18} aria-hidden="true" />
        </button>
        <button type="button" className="icon" onClick={() => onReload(account.id)} aria-label="Recharger la page Kyara" title="Recharger la page">
          <RefreshCw size={16} aria-hidden="true" />
        </button>
        {accounts.length > 1 ? (
          <select className="select" aria-label="Compte affiché" value={account.id} onChange={(e) => onSwitchAccount(e.target.value)}>
            {accounts.map((a) => <option key={a.account.id} value={a.account.id}>{a.account.name}</option>)}
          </select>
        ) : (
          <b className="cut">{account.name}</b>
        )}
        <span className="grow" />
        {!snapshot.needsLogin && (
          <>
            <span className={`site__pilot ${pilotOn ? 'is-on' : ''}`}>
              {pilotOn ? 'Le pilote joue' : 'Pilote en pause'}
              <Switch on={pilotOn} label={`Pilote de ${account.name}`} onToggle={togglePilot} />
            </span>
            <button type="button" className={`btn ${toolsOpen ? 'is-on' : ''}`} aria-pressed={toolsOpen} onClick={toggleTools}>
              Outils
            </button>
          </>
        )}
      </div>

      {snapshot.needsLogin ? (
        <div className="site__help is-todo">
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

      <div className="site__body">
        <div ref={siteRef} className="site__host" />
        {toolsOpen && <div ref={toolsRef} className="site__tools" />}
      </div>
    </>
  );
};
