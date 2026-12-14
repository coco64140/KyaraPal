import React, { useEffect, useMemo, useState } from 'react';
import type { AccountSnapshot } from '../shared/types';
import { groupAgenda, listAgenda, type AgendaKind } from './agenda-report';
import type { InspectableCard } from './CardSheet';
import { formatNextPackCountdown } from './dashboard-metrics';
import { CardLink, CardThumb, clock, Seg } from './ui';

type AgendaFilter = 'ALL' | AgendaKind;

const FILTERS: Array<[AgendaFilter, string]> = [
  ['ALL', 'Tout'], ['booster', 'Boosters'], ['listing', 'Annonces'], ['tickets', 'Tickets'], ['advent', 'Avent']
];
const TICK_MS = 20_000;

/** What comes next on every account, soonest first. */
export const AgendaPanel: React.FC<{
  accounts: AccountSnapshot[];
  onInspectCard: (card: InspectableCard) => void;
  onOpenAdvent: (accountId: string) => void;
}> = ({ accounts, onInspectCard, onOpenAdvent }) => {
  const [filter, setFilter] = useState<AgendaFilter>('ALL');
  const [accountId, setAccountId] = useState('ALL');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, []);

  const isMulti = accounts.length >= 2;
  const events = useMemo(
    () => listAgenda(accounts.filter((a) => accountId === 'ALL' || a.account.id === accountId), now),
    [accounts, accountId, now]
  );
  const hasAdvent = events.some((e) => e.kind === 'advent');
  const groups = groupAgenda(events.filter((e) => filter === 'ALL' || e.kind === filter), now);
  const offline = accounts.filter((a) => a.needsLogin && (accountId === 'ALL' || a.account.id === accountId)).map((a) => a.account.name);

  return (
    <div className="view">
      <div className="pane scroll agenda">
        <div className="sechead">
          <Seg label="Échéances affichées" value={filter} options={FILTERS.filter(([id]) => id !== 'advent' || hasAdvent || filter === 'advent')} onChange={setFilter} />
          {isMulti && (
            <select className="select" value={accountId} onChange={(e) => setAccountId(e.target.value)} aria-label="Filtrer par compte">
              <option value="ALL">Tous les comptes</option>
              {accounts.map((a) => <option key={a.account.id} value={a.account.id}>{a.account.name}</option>)}
            </select>
          )}
        </div>
        {groups.length === 0 && (
          <p className="sub">{events.length > 0 ? 'Rien de prévu dans cette vue.' : 'Rien de prévu pour le moment.'}</p>
        )}
        {groups.map((group) => (
          <section key={group.label}>
            <h2>{group.label}</h2>
            <ul>
              {group.events.map((e) => (
                <li key={e.key} className={`log ${isMulti ? '' : 'log--single'}`}>
                  <span className="mut">{e.at > now ? clock(e.at) : ''}</span>
                  {isMulti && <span className="cut" title={e.accountName}>{e.accountName}</span>}
                  <span className="who">
                    {e.card && <CardThumb characterId={e.card.characterId} rarity={e.card.rarity} />}
                    <span>
                    {e.title}{e.card && <> : <CardLink card={e.card} onInspectCard={onInspectCard} /></>}
                    <span className={`sub agenda__detail ${e.needsPlayer ? 'warn' : ''}`}>{e.detail}</span>
                    </span>
                  </span>
                  {e.needsPlayer
                    ? <button type="button" className="btn btn--primary" aria-label={`Choisir le bonus de l'Avent sur ${e.accountName}`} onClick={() => onOpenAdvent(e.accountId)}>Choisir</button>
                    : <span className="log__end mut">{e.at > now ? `dans ${formatNextPackCountdown(e.at, now)}` : 'Prêt'}</span>}
                </li>
              ))}
            </ul>
          </section>
        ))}
        {offline.length > 0 && <p className="sub">Aucune échéance connue tant que la connexion n'est pas faite : {offline.join(', ')}.</p>}
      </div>
    </div>
  );
};
