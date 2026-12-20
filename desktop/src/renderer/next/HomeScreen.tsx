import React, { useContext, useMemo, useState } from 'react';
import { ChevronRight, CircleAlert, CircleCheck, Gift, Pause, Play, Plus } from 'lucide-react';
import { AttentionButton } from '../AccountsView';
import { ApprovalsPanel, type Decision } from '../ApprovalsPanel';
import { listApprovals, requestLabel, type ApprovalRow } from '../approvals-report';
import { attentionItems } from '../attention';
import { listAgenda } from '../agenda-report';
import { AwaySummary } from '../AwaySummary';
import type { InspectableCard } from '../CardSheet';
import { aggregateMetrics, extractAccountMetrics } from '../dashboard-metrics';
import { buildEconomyReport } from '../economy-analytics';
import type { AccountSnapshot } from '../../shared/types';
import { Amount, CardImages, CardThumb, CardTile, chakra, clock, Dialog, Switch, toInspectable } from '../ui';
import { AccountAvatar, accountState, type NextApp } from './parts';

/** Alerts, requests waiting for an answer and bonuses to pick: all that needs the player. */
export function listTodo(accounts: AccountSnapshot[]) {
  const approvals = listApprovals(accounts);
  const alerts = attentionItems(accounts);
  const bonuses = listAgenda(accounts).filter((e) => e.needsPlayer);
  return { ...approvals, alerts, bonuses, count: approvals.pending.length + alerts.length + bonuses.length };
}

const SHOWN_REQUESTS = 4;

const Todo: React.FC<{ app: NextApp }> = ({ app }) => {
  const { accounts, telegram } = app.data;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const { pending, decided, alerts, bonuses, count } = listTodo(accounts);
  const isMulti = accounts.length >= 2;
  const answer = async (row: ApprovalRow, decision: Decision) => {
    setBusy(true);
    const failure = await app.decide(row, decision);
    setError(failure && `${row.name} : ${failure}`);
    setBusy(false);
  };

  return (
    <section className="nx-home__todo">
      <div className="nx-title">
        <h2>À faire</h2>
        {pending.length + decided.length > 0 && (
          <button type="button" className="nx-link" onClick={() => setIsOpen(true)}>
            {pending.length > SHOWN_REQUESTS ? `Les ${pending.length} demandes` : 'Mes réponses'}<ChevronRight size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      {error && <p className="warn" role="alert">{error}</p>}
      {count === 0 ? (
        <div className="nx-panel nx-calm"><CircleCheck size={30} aria-hidden="true" /><b>Tout est en ordre</b>Le pilote s'occupe du reste.</div>
      ) : (
        <ul className="nx-panel nx-todo">
          {pending.slice(0, SHOWN_REQUESTS).map((row) => (
            <li key={`${row.accountId}-${row.kind}-${row.characterId}`}>
              <CardThumb characterId={row.characterId} rarity={row.rarity} />
              <span className="grow"><b>{row.name}</b><span className="sub">{requestLabel(row)}{isMulti && `, ${row.accountName}`}</span></span>
              <span className="nx-todo__acts">
                <button type="button" className="btn btn--primary" disabled={busy} aria-label={`Accepter : ${row.name}`} onClick={() => void answer(row, 'accept')}>Accepter</button>
                <button type="button" className="btn" disabled={busy} aria-label={`Refuser : ${row.name}`} onClick={() => void answer(row, 'refuse')}>Refuser</button>
              </span>
            </li>
          ))}
          {alerts.map((a) => (
            <li key={`${a.accountId}-${a.action}`}>
              <span className="nx-todo__icon"><CircleAlert size={20} aria-hidden="true" /></span>
              <span className="grow"><b>{a.title}</b><span className="sub">{a.detail}</span></span>
              <span className="nx-todo__acts">
                <AttentionButton
                  item={a} onConnect={app.connect} onRun={app.run} onPatchSettings={app.patch}
                  onOpenJournal={() => app.goTo('journal')} onOpenGoals={(id) => app.openAccount(id)}
                />
              </span>
            </li>
          ))}
          {bonuses.map((e) => (
            <li key={e.key}>
              <span className="nx-todo__icon"><Gift size={20} aria-hidden="true" /></span>
              <span className="grow"><b>{e.title}</b><span className="sub">{e.detail}{isMulti && `, ${e.accountName}`}</span></span>
              <span className="nx-todo__acts">
                <button type="button" className="btn" aria-label={`Choisir le bonus de l'Avent sur ${e.accountName}`} onClick={() => app.openAdvent(e.accountId)}>Choisir</button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {isOpen && (
        <Dialog title="Demandes du pilote" size="xl" onClose={() => setIsOpen(false)}>
          <div className="modal__body scroll">
            <ApprovalsPanel
              accounts={accounts} snap={app.selected} telegram={telegram} onSelect={app.select} onPatch={app.patch} onDecide={app.decide}
              onOpenTelegram={() => { setIsOpen(false); app.openTelegram(); }}
              onInspectCard={(card) => { setIsOpen(false); app.inspect(card); }}
            />
          </div>
        </Dialog>
      )}
    </section>
  );
};

const AccountCard: React.FC<{ app: NextApp; snap: AccountSnapshot }> = ({ app, snap }) => {
  const { id, name } = snap.account;
  const m = extractAccountMetrics(snap);
  const state = accountState(snap);
  const isFull = m.freePacks >= m.freePacksMax;
  return (
    <div className="nx-panel nx-account">
      <button type="button" className="nx-cover" aria-label={`Ouvrir ${name}`} onClick={() => app.openAccount(id)} />
      <div className="nx-account__top">
        <AccountAvatar snap={snap} isBig />
        <span className="grow"><b className="cut">{name}</b><span className={`sub cut ${state.tone}`}>{state.text}{m.isGoldenReady && ', pack doré prêt'}</span></span>
        {!snap.needsLogin && <Switch on={Boolean(snap.settings.masterEnabled)} label={`Pilote de ${name}`} onToggle={(next) => app.patch(id, { masterEnabled: next })} />}
      </div>
      {snap.needsLogin ? (
        <>
          <p className="sub">Connecte-le pour que le pilote puisse jouer.</p>
          <div><button type="button" className="btn" onClick={() => app.connect(id)}>Se connecter</button></div>
        </>
      ) : (
        <>
          <div className="nx-account__chakra"><Amount value={m.chakra} /></div>
          <div>
            <div className="nx-account__packs"><span>Boosters</span><span className={isFull ? 'warn' : undefined}>{isFull ? 'Réserve pleine' : `${m.freePacks} sur ${m.freePacksMax}`}</span></div>
            <div className={`nx-pips ${isFull ? 'is-full' : ''}`} aria-hidden="true">
              {Array.from({ length: m.freePacksMax }, (_, i) => <i key={i} className={i < m.freePacks ? 'is-lit' : undefined} />)}
            </div>
          </div>
        </>
      )}
    </div>
  );
};

/** Mythic and legendary pulls of every account, newest first, one per card. */
function useBestPulls(accounts: AccountSnapshot[]): InspectableCard[] {
  const images = useContext(CardImages);
  return useMemo(() => {
    const seen = new Set<number>();
    return accounts
      .flatMap((snap) => (snap.bestPulls.length ? snap.bestPulls : snap.dashboard?.bestPulls || []).map((pull) => ({ pull, name: accounts.length > 1 ? snap.account.name : null })))
      .filter(({ pull }) => pull.rarity === 'M' || pull.rarity === 'L')
      .sort((a, b) => Number(b.pull.pulledAt || 0) - Number(a.pull.pulledAt || 0))
      .flatMap(({ pull, name }) => {
        const card = toInspectable(pull, name);
        if (!card || seen.has(card.characterId)) return [];
        seen.add(card.characterId);
        return [{ ...card, image: card.image || images.get(card.characterId) || null }];
      })
      .slice(0, 6);
  }, [accounts, images]);
}

export const HomeScreen: React.FC<{ app: NextApp }> = ({ app }) => {
  const { accounts } = app.data;
  const pulls = useBestPulls(accounts);
  const totals = useMemo(() => aggregateMetrics(accounts), [accounts]);
  const day = useMemo(() => buildEconomyReport(accounts), [accounts]);
  const active = accounts.filter((a) => a.settings?.masterEnabled && a.account.mode !== 'manual').length;
  const next = Math.min(...accounts.filter((a) => !a.needsLogin).map((a) => extractAccountMetrics(a).nextFreeAt ?? Infinity));
  const nextBooster = Number.isFinite(next) && next > Date.now() ? ` Prochain booster gratuit à ${clock(next)}.` : '';
  // The newest of the three is drawn last, on top of the others.
  const fan = pulls.slice(0, 3).reverse();

  return (
    <>
      <section className={`nx-hero ${fan.length === 3 ? 'has-fan' : ''}`}>
        {fan.length === 3 && (
          <>
            {fan[2].image && <img className="nx-hero__back" src={fan[2].image} alt="" />}
            <div className="nx-fan">{fan.map((c) => <CardTile key={c.characterId} name={c.name} rarity={c.rarity} image={c.image} sub="" title={c.name} onClick={() => app.inspect(c)} />)}</div>
          </>
        )}
        <div className="nx-hero__text">
          <h1>{active > 0 ? 'Le pilote joue pour toi' : 'Le pilote est en pause'}</h1>
          <p>{active > 0 ? `${active} compte${active > 1 ? 's' : ''} sur ${accounts.length} en marche.${nextBooster}` : 'Relance-le pour ouvrir tes boosters gratuits.'}</p>
          <dl className="nx-figures">
            <div title={`Net, après les achats de cartes : ${chakra(day.last24hTotal - day.last24hSpent)}`}><dt>gagnés en 24 h</dt><dd className={day.last24hTotal > 0 ? 'ok' : undefined}><Amount value={day.last24hTotal} isSigned /></dd></div>
            <div><dt>disponibles</dt><dd><Amount value={totals.totalChakra} /></dd></div>
            {totals.totalChakraHeld > 0 && <div><dt>en vente</dt><dd><Amount value={totals.totalChakraHeld} /></dd></div>}
          </dl>
          <button type="button" className={`btn ${active > 0 ? '' : 'btn--primary'}`} onClick={app.toggleAll}>
            {active > 0 ? <Pause size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}
            {active > 0 ? 'Tout mettre en pause' : 'Lancer le pilote'}
          </button>
        </div>
      </section>

      {app.away && (
        <AwaySummary report={app.away} isMulti={accounts.length > 1} onClose={app.closeAway} onInspectCard={app.inspect} onOpenActivity={() => app.goTo('journal')} />
      )}

      <div className="nx-home">
        <section>
          <div className="nx-title">
            <h2>Mes comptes</h2>
            <button type="button" className="nx-link" onClick={app.addAccount}><Plus size={16} aria-hidden="true" />Ajouter</button>
          </div>
          <div className="nx-accounts">{accounts.map((snap) => <AccountCard key={snap.account.id} app={app} snap={snap} />)}</div>
        </section>
        <Todo app={app} />
        {pulls.length > 0 && (
          <section>
            <div className="nx-title">
              <h2>Derniers beaux tirages</h2>
              <button type="button" className="nx-link" onClick={() => app.goTo('collection')}>Ma collection<ChevronRight size={16} aria-hidden="true" /></button>
            </div>
            <div className="cards nx-strip">
              {pulls.map((c) => (
                <CardTile key={c.characterId} name={c.name} rarity={c.rarity} image={c.image} sub={c.medianPrice ? chakra(c.medianPrice) : c.packName || 'Booster'} onClick={() => app.inspect(c)} />
              ))}
            </div>
          </section>
        )}
      </div>
    </>
  );
};
