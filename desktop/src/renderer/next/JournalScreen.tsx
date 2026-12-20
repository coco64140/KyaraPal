import React, { useEffect, useMemo, useState } from 'react';
import { ChevronRight, CircleAlert, Gamepad2, Gift, Info, Package, Tag, type LucideIcon } from 'lucide-react';
import { LifetimeFacts, Message, PulledCards } from '../ActivityPanel';
import type { ActivityKind } from '../activity-highlights';
import { listAgenda, type AgendaKind } from '../agenda-report';
import { buildEconomyReport } from '../economy-analytics';
import { Amount, CardLink, chakra, clock, num } from '../ui';
import { journalLines } from './journal-lines';
import { AccountSelect, PageHead, type NextApp } from './parts';

const NEXT_ICONS: Record<AgendaKind, LucideIcon> = { booster: Package, listing: Tag, tickets: Gamepad2, advent: Gift };
const DONE_ICONS: Record<ActivityKind, LucideIcon> = { drop: Package, sale: Tag, sim: Info, err: CircleAlert, info: Info };
const STEP = 10;
const TICK_MS = 20_000;
const DAY_MS = 86_400_000;

const when = (at: number, now: number) =>
  at <= now ? 'Maintenant' : at - now < DAY_MS ? clock(at) : new Date(at).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' });

/** The last day's earnings, what comes next and what has been done. */
export const JournalScreen: React.FC<{ app: NextApp }> = ({ app }) => {
  const { accounts, sharedHub } = app.data;
  const [accountId, setAccountId] = useState('ALL');
  const [limits, setLimits] = useState({ next: STEP, done: STEP });
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, []);
  const shown = useMemo(() => accounts.filter((a) => accountId === 'ALL' || a.account.id === accountId), [accounts, accountId]);
  const isMulti = shown.length > 1;
  const report = useMemo(() => buildEconomyReport(shown), [shown]);
  const events = useMemo(() => listAgenda(shown, now), [shown, now]);
  const lines = useMemo(() => journalLines(shown, limits.done + 1), [shown, limits.done]);
  const buckets = report.hourlyBuckets;

  return (
    <>
      <PageHead title="Journal" intro="Ce que le pilote a fait, et ce qui arrive.">
        {accounts.length > 1 && <AccountSelect accounts={accounts} value={accountId} label="Filtrer par compte" hasAll onChange={setAccountId} />}
      </PageHead>

      <section className="nx-panel nx-chart">
        <h2><Amount value={report.last24hTotal} isSigned /> en 24 heures</h2>
        <p className="sub">{chakra(report.last24hTotal - report.last24hSpent)} après les achats de cartes{report.chakraPerHour > 0 && `, ${chakra(report.chakraPerHour)} par heure active`}</p>
        <div className="chart" role="img" aria-label={`Gains par heure, au plus ${num(report.maxHourlyTotal)} chakra`}>
          {buckets.map((b) => (
            <div key={b.hourTs} title={`${b.label} : ${chakra(b.totalChakra)} (ventes ${num(b.salesChakra)}, recyclage ${num(b.recycleChakra)})`}>
              <i
                className={b.totalChakra > 0 && b.totalChakra === report.maxHourlyTotal ? 'is-max' : undefined}
                style={{ height: `${(Math.max(0, b.totalChakra) / Math.max(1, report.maxHourlyTotal)) * 100}%` }}
              />
            </div>
          ))}
        </div>
        <div className="chart__axis sub"><span>{buckets[0].label}</span><span>{buckets[12].label}</span><span>maintenant</span></div>
      </section>

      <div className="nx-two">
        <section className="nx-panel nx-events">
          <h2>Ça arrive</h2>
          {events.length === 0 && <p className="sub">Rien de prévu pour le moment.</p>}
          <ul>
            {events.slice(0, limits.next).map((e) => {
              const Icon = NEXT_ICONS[e.kind];
              return (
                <li key={e.key}>
                  <Icon size={20} aria-hidden="true" />
                  <time className={e.at <= now ? 'warn' : undefined}>{when(e.at, now)}</time>
                  <span className="grow">
                    {e.title}{e.card && <> : <CardLink card={e.card} onInspectCard={app.inspect} /></>}
                    <span className="sub">{isMulti && `${e.accountName}. `}{e.detail}</span>
                  </span>
                  {e.needsPlayer && <button type="button" className="btn" aria-label={`Choisir le bonus de l'Avent sur ${e.accountName}`} onClick={() => app.openAdvent(e.accountId)}>Choisir</button>}
                </li>
              );
            })}
          </ul>
          {events.length > limits.next && <button type="button" className="nx-link" onClick={() => setLimits((l) => ({ ...l, next: l.next + STEP }))}>Voir la suite</button>}
        </section>

        <section className="nx-panel nx-events">
          <h2>C'est fait</h2>
          {lines.length === 0 && <p className="sub">Rien à afficher pour le moment.</p>}
          <ul role="log" aria-live="polite" aria-relevant="additions">
            {lines.slice(0, limits.done).map((l) => {
              const Icon = DONE_ICONS[l.kind];
              const who = l.accounts.length > 1 ? `${l.accounts.length} comptes` : isMulti ? l.accounts[0] : '';
              const times = l.count > l.accounts.length ? `${l.count} fois` : '';
              return (
                <li key={`${l.ts}-${l.message}`}>
                  <Icon size={20} aria-hidden="true" className={l.kind === 'err' ? 'warn' : undefined} />
                  <time title={l.ts ? new Date(l.ts).toLocaleString('fr-FR') : undefined}>{l.ts ? clock(l.ts) : ''}</time>
                  <span className="grow"><Message text={l.message} /><span className="sub" title={l.accounts.join(', ')}>{[who, times].filter(Boolean).join(', ')}</span></span>
                  {l.gain > 0 && <b className="ok">+{chakra(l.gain)}</b>}
                </li>
              );
            })}
          </ul>
          {lines.length > limits.done && <button type="button" className="nx-link" onClick={() => setLimits((l) => ({ ...l, done: l.done + STEP }))}>Voir la suite</button>}
        </section>
      </div>

      <details className="nx-panel more">
        <summary><ChevronRight size={16} aria-hidden="true" /> Toutes les cartes rares tirées</summary>
        <PulledCards accounts={shown} accountId="ALL" rarity="ALL" onInspectCard={app.inspect} />
      </details>
      <details className="nx-panel more nx-lifetime">
        <summary><ChevronRight size={16} aria-hidden="true" /> Statistiques depuis le début</summary>
        <div><LifetimeFacts accounts={shown} report={report} sharedHub={sharedHub} /></div>
      </details>
    </>
  );
};
