import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import type { AccountSnapshot, CockpitDrawerBounds } from '../shared/types';

interface CockpitDrawerProps {
  account: AccountSnapshot;
  modalOpen: boolean;
  onClose: () => void;
  onDrawerBounds: (drawer: CockpitDrawerBounds | null) => void;
}

/** Full account settings. The host area is covered by a native view positioned by the main process. */
export const CockpitDrawer: React.FC<CockpitDrawerProps> = ({ account, modalOpen, onClose, onDrawerBounds }) => {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !modalOpen) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen, onClose]);

  useEffect(() => {
    const el = hostRef.current;
    if (!el || modalOpen) {
      onDrawerBounds(null);
      return;
    }
    const pushBounds = () => {
      const r = el.getBoundingClientRect();
      if (r.width <= 120 || r.height <= 120) {
        onDrawerBounds(null);
        return;
      }
      onDrawerBounds({
        accountId: account.account.id,
        tab: 'settings',
        bounds: { x: r.left, y: r.top, width: r.width, height: r.height }
      });
    };
    pushBounds();
    const obs = new ResizeObserver(pushBounds);
    obs.observe(el);
    window.addEventListener('resize', pushBounds);
    return () => {
      obs.disconnect();
      window.removeEventListener('resize', pushBounds);
      onDrawerBounds(null);
    };
  }, [account.account.id, modalOpen, onDrawerBounds]);

  return (
    <aside className="settings" aria-label={`Réglages de ${account.account.name}`}>
      <div className="settings__head">
        <h2 className="grow cut">Réglages de {account.account.name}</h2>
        <button type="button" className="icon" onClick={onClose} aria-label="Fermer les réglages" title="Fermer (Échap)">
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div ref={hostRef} className="settings__host" />
    </aside>
  );
};
