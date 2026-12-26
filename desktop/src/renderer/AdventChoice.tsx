import React from 'react';
import type { KyaraSettings } from '../../../src/types/settings';
import type { AccountSnapshot } from '../shared/types';
import { isAdventSeason } from './AccountDetail';

const LABEL = "Ouvrir automatiquement les cases de l'Avent";

/** Home screen choice, off until the player ticks it. One box per account, shown in December only. */
export const AdventChoice: React.FC<{
  accounts: AccountSnapshot[];
  onPatch: (id: string, patch: Partial<KyaraSettings>) => void;
}> = ({ accounts, onPatch }) => {
  if (!isAdventSeason()) return null;
  const isMulti = accounts.length > 1;
  return (
    <section className="advent" aria-label="Calendrier de l'Avent">
      {isMulti && <b>{LABEL}</b>}
      <div className="advent__boxes">
        {accounts.map(({ account, settings }) => (
          <label key={account.id} className="check">
            <input
              type="checkbox" checked={settings.autoOpenAdventEnabled === true} aria-label={isMulti ? `${LABEL} sur ${account.name}` : undefined}
              onChange={(e) => onPatch(account.id, { autoOpenAdventEnabled: e.target.checked })}
            />
            <span>{isMulti ? account.name : LABEL}</span>
          </label>
        ))}
      </div>
      <span className="sub">Quand le pilote tourne. Si un bonus est à choisir, c'est toi qui ouvres la case.</span>
    </section>
  );
};
