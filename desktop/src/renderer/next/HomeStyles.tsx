import React, { useMemo, useRef } from 'react';
import { ChevronRight, Coins, Layers, Package, Pause, Play, Plus, Sparkles, Store, TrendingUp } from 'lucide-react';
import { AdventChoice } from '../AdventChoice';
import { AwaySummary } from '../AwaySummary';
import { aggregateMetrics, extractAccountMetrics, MYTHIC_PITY_CAP } from '../dashboard-metrics';
import { buildEconomyReport } from '../economy-analytics';
import type { AccountSnapshot } from '../../shared/types';
import { Amount, CardPicture, CardTile, chakra, clock, RARITY_NAMES, Switch } from '../ui';
import { HOME_STYLES, type HomeStyle } from '../ui-choice';
import { listTodo, useBestPulls, Todo } from './HomeScreen';
import { AccountAvatar, accountState, type NextApp } from './parts';

/** One colour per account, for its pass and its ring. Every one keeps white text readable. */
const ACCOUNT_HUES: Array<[string, string]> = [['#4c3fd8', '#2a1f8f'], ['#8f2fbf', '#5a1a86'], ['#0f7b8c', '#0b4f5c'], ['#b4401c', '#7a2a12']];
const hueOf = (i: number) => ACCOUNT_HUES[i % ACCOUNT_HUES.length];

/** What the three home screens share: the pilot's state in one sentence, totals, pulls. */
function useHome(app: NextApp) {
  const { accounts } = app.data;
  const pulls = useBestPulls(accounts);
  const totals = useMemo(() => aggregateMetrics(accounts), [accounts]);
  const day = useMemo(() => buildEconomyReport(accounts), [accounts]);
  const active = accounts.filter((a) => a.settings?.masterEnabled && a.account.mode !== 'manual').length;
  const next = Math.min(...accounts.filter((a) => !a.needsLogin).map((a) => extractAccountMetrics(a).nextFreeAt ?? Infinity));
  const nextAt = Number.isFinite(next) && next > Date.now() ? clock(next) : null;
  const pilot = active > 0
    ? `${active} compte${active > 1 ? 's' : ''} sur ${accounts.length} en marche.${nextAt ? ` Prochain booster gratuit à ${nextAt}.` : ''}`
    : 'Relance-le pour ouvrir tes boosters gratuits.';
  return { accounts, pulls, totals, day, active, nextAt, pilot };
}

const rarityName = (r: string) => RARITY_NAMES.find(([id]) => id === r)?.[1] || 'Carte';
const greeting = () => (new Date().getHours() >= 18 || new Date().getHours() < 5 ? 'Bonsoir' : 'Bonjour');

const PilotButton: React.FC<{ app: NextApp; active: number; className?: string }> = ({ app, active, className = '' }) => (
  <button type="button" className={`btn ${active > 0 ? '' : 'btn--primary'} ${className}`} onClick={app.toggleAll}>
    {active > 0 ? <Pause size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}
    {active > 0 ? 'Tout mettre en pause' : 'Lancer le pilote'}
  </button>
);

const Away: React.FC<{ app: NextApp }> = ({ app }) => app.away && (
  <AwaySummary report={app.away} isMulti={app.data.accounts.length > 1} onClose={app.closeAway} onInspectCard={app.inspect} onOpenActivity={() => app.goTo('journal')} />
);

const Pulls: React.FC<{ app: NextApp; pulls: ReturnType<typeof useBestPulls>; title?: string }> = ({ app, pulls, title = 'Derniers beaux tirages' }) => pulls.length > 0 && (
  <section>
    <div className="nx-title">
      <h2>{title}</h2>
      <button type="button" className="nx-link" onClick={() => app.goTo('collection')}>Ma collection<ChevronRight size={16} aria-hidden="true" /></button>
    </div>
    <div className="cards nx-strip">
      {pulls.map((c) => <CardTile key={c.characterId} name={c.name} rarity={c.rarity} image={c.image} sub={c.medianPrice ? chakra(c.medianPrice) : c.packName || 'Booster'} onClick={() => app.inspect(c)} />)}
    </div>
  </section>
);

/** Activity-style ring: how close an account is to its guaranteed mythic. */
const PityRing: React.FC<{ snaps: AccountSnapshot[]; size: number; stroke: number }> = ({ snaps, size, stroke }) => (
  <svg className="hs-ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img"
    aria-label={snaps.map((s) => `${s.account.name} : pity ${extractAccountMetrics(s).pity} sur ${MYTHIC_PITY_CAP}`).join(', ')}>
    {snaps.map((snap, i) => {
      const r = size / 2 - stroke / 2 - i * (stroke + 4);
      const c = 2 * Math.PI * r;
      const pct = extractAccountMetrics(snap).pityPct / 100;
      return (
        <g key={snap.account.id}>
          <circle className="hs-ring__track" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} />
          <circle cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} stroke={hueOf(i)[0]} strokeDasharray={c} strokeDashoffset={c * (1 - pct)} />
        </g>
      );
    })}
  </svg>
);

/* ---------- Vitrine: the best pull in the spotlight, each account as a pass ---------- */

const Pass: React.FC<{ app: NextApp; snap: AccountSnapshot; index: number }> = ({ app, snap, index }) => {
  const { id, name } = snap.account;
  const m = extractAccountMetrics(snap);
  const state = accountState(snap);
  const [from, to] = hueOf(index);
  return (
    <div className="hs-pass" style={{ background: `linear-gradient(135deg, ${from}, ${to})` }}>
      <button type="button" className="nx-cover" aria-label={`Ouvrir ${name}`} onClick={() => app.openAccount(id)} />
      <div className="hs-pass__top">
        <AccountAvatar snap={snap} />
        <b className="cut grow">{name}</b>
        <span className="hs-chip">{state.text}</span>
        {!snap.needsLogin && <Switch on={Boolean(snap.settings.masterEnabled)} label={`Pilote de ${name}`} onToggle={(on) => app.patch(id, { masterEnabled: on })} />}
      </div>
      {snap.needsLogin ? (
        <div className="hs-pass__bottom"><button type="button" className="btn hs-light" onClick={() => app.connect(id)}>Se connecter</button></div>
      ) : (
        <div className="hs-pass__bottom">
          <span className="hs-kicker">Chakra</span>
          <b className="hs-pass__bal"><Amount value={m.chakra} /></b>
          <div className="hs-pass__pity">
            <span>Pity {m.pity} sur {MYTHIC_PITY_CAP}</span>
            <span className="hs-track" aria-hidden="true"><i style={{ width: `${m.pityPct}%` }} /></span>
            <span>{m.freePacks} booster{m.freePacks > 1 ? 's' : ''}</span>
          </div>
        </div>
      )}
    </div>
  );
};

export const ShowcaseHome: React.FC<{ app: NextApp }> = ({ app }) => {
  const { accounts, pulls, active, pilot } = useHome(app);
  const star = pulls[0];
  const today = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <>
      <div><span className="hs-eyebrow">{today}</span><h1>Aujourd'hui</h1></div>
      <section className={`hs-today ${star ? 'has-card' : ''}`}>
        {star?.image && <img className="hs-today__back" src={star.image} alt="" />}
        <div className="hs-today__copy">
          <span className="hs-kicker">{star ? 'Dernier beau tirage' : 'Le pilote'}</span>
          <h2>{star ? <>{star.name}<br />est à toi.</> : active > 0 ? 'Le pilote joue pour toi.' : 'Le pilote est en pause.'}</h2>
          <p>{star ? `${rarityName(star.rarity)}${star.accountName ? `, tirée par ${star.accountName}` : ''}. ${pilot}` : pilot}</p>
          <div className="hs-row">
            {star && <button type="button" className="btn hs-light" onClick={() => app.inspect(star)}>Voir la carte</button>}
            <PilotButton app={app} active={active} className="hs-ghost" />
          </div>
        </div>
        {star && (
          <button type="button" className="hs-today__card" data-rarity={star.rarity} aria-label={`Voir ${star.name}`} onClick={() => app.inspect(star)}>
            <CardPicture src={star.image} fallback={<span className="card__letter">{star.rarity}</span>} isLazy={false} />
          </button>
        )}
      </section>
      <Away app={app} />
      <section>
        <div className="nx-title">
          <h2>Mes comptes</h2>
          <button type="button" className="nx-link" onClick={app.addAccount}><Plus size={16} aria-hidden="true" />Ajouter</button>
        </div>
        <div className="hs-passes">{accounts.map((snap, i) => <Pass key={snap.account.id} app={app} snap={snap} index={i} />)}</div>
      </section>
      <Todo app={app} />
      <Pulls app={app} pulls={pulls.slice(1)} />
    </>
  );
};

/* ---------- Calme: what needs you first, then a summary to glance at ---------- */

const Tile: React.FC<{ icon: React.ReactNode; tone: string; label: string; note: string; onClick?: () => void; children: React.ReactNode; aside?: React.ReactNode }> = ({ icon, tone, label, note, onClick, children, aside }) => (
  <button type="button" className="nx-panel hs-tile" data-tone={tone} onClick={onClick}>
    <span className="hs-tile__head">{icon}{label}<ChevronRight size={14} aria-hidden="true" /></span>
    <span className="hs-tile__body"><span><b className="hs-tile__value">{children}</b><span className="sub">{note}</span></span>{aside}</span>
  </button>
);

export const CalmHome: React.FC<{ app: NextApp }> = ({ app }) => {
  const { accounts, pulls, totals, day, active, nextAt, pilot } = useHome(app);
  const live = accounts.filter((a) => !a.needsLogin);
  return (
    <>
      <div className="nx-head"><div className="grow"><h1>{greeting()}</h1><p>{active > 0 ? `Le pilote joue pour toi. ${pilot}` : `Le pilote est en pause. ${pilot}`}</p></div><PilotButton app={app} active={active} /></div>
      <Away app={app} />
      <Todo app={app} />
      <section>
        <div className="nx-title"><h2>Résumé</h2></div>
        <div className="hs-tiles">
          <Tile icon={<Coins size={18} aria-hidden="true" />} tone="gold" label="Chakra" note={totals.totalChakraHeld > 0 ? `${chakra(totals.totalChakraHeld)} en vente` : 'Sur tous tes comptes'} onClick={() => app.goTo('market')}><Amount value={totals.totalChakra} /></Tile>
          <Tile icon={<TrendingUp size={18} aria-hidden="true" />} tone="ok" label="Gagnés en 24 h" note={`Net : ${chakra(day.last24hTotal - day.last24hSpent)}`} onClick={() => app.goTo('journal')}><Amount value={day.last24hTotal} isSigned /></Tile>
          <Tile icon={<Package size={18} aria-hidden="true" />} tone="acc" label="Boosters" note={nextAt ? `Prochain gratuit à ${nextAt}` : 'Prêts à ouvrir'} onClick={() => app.goTo('journal')}>{totals.totalFreePacks}<small> sur {totals.totalFreeMax}</small></Tile>
          {live.map((snap) => {
            const m = extractAccountMetrics(snap);
            return (
              <Tile key={snap.account.id} icon={<Sparkles size={18} aria-hidden="true" />} tone="mythic" label={`Pity, ${snap.account.name}`}
                note={m.pityRemaining > 0 ? `${m.pityRemaining} boosters avant la mythique garantie` : 'Mythique garantie au prochain booster'}
                onClick={() => app.openAccount(snap.account.id)} aside={<PityRing snaps={[snap]} size={46} stroke={6} />}>
                {m.pity}<small> sur {MYTHIC_PITY_CAP}</small>
              </Tile>
            );
          })}
          {totals.totalChakraHeld > 0 && <Tile icon={<Store size={18} aria-hidden="true" />} tone="sale" label="En vente" note="Sur le marché" onClick={() => app.goTo('market')}><Amount value={totals.totalChakraHeld} /></Tile>}
        </div>
      </section>
      <section>
        <div className="nx-title">
          <h2>Mes comptes</h2>
          <button type="button" className="nx-link" onClick={app.addAccount}><Plus size={16} aria-hidden="true" />Ajouter</button>
        </div>
        <ul className="nx-panel hs-list">
          {accounts.map((snap) => {
            const state = accountState(snap);
            return (
              <li key={snap.account.id}>
                <button type="button" className="nx-cover" aria-label={`Ouvrir ${snap.account.name}`} onClick={() => app.openAccount(snap.account.id)} />
                <AccountAvatar snap={snap} />
                <span className="grow"><b className="cut">{snap.account.name}</b><span className={`sub ${state.tone}`}>{state.text}</span></span>
                {snap.needsLogin
                  ? <button type="button" className="btn" onClick={() => app.connect(snap.account.id)}>Se connecter</button>
                  : <Switch on={Boolean(snap.settings.masterEnabled)} label={`Pilote de ${snap.account.name}`} onToggle={(on) => app.patch(snap.account.id, { masterEnabled: on })} />}
              </li>
            );
          })}
        </ul>
      </section>
      <Pulls app={app} pulls={pulls} title="Derniers tirages" />
    </>
  );
};

/* ---------- Widgets: the home screen as a set of widgets ---------- */

export const WidgetsHome: React.FC<{ app: NextApp }> = ({ app }) => {
  const { accounts, pulls, totals, day, active, nextAt, pilot } = useHome(app);
  const live = accounts.filter((a) => !a.needsLogin).slice(0, 3);
  const star = pulls[0];
  return (
    <>
      <div className="nx-head"><div className="grow"><h1>{greeting()}</h1><p>{pilot}</p></div></div>
      <Away app={app} />
      <div className="hs-bento">
        <button type="button" className="nx-panel hs-w hs-w--big" onClick={() => app.goTo('account')}>
          <span className="hs-w__k" data-tone="mythic"><Sparkles size={16} aria-hidden="true" />Pity mythique</span>
          {live.length > 0 ? (
            <>
              <PityRing snaps={live} size={200} stroke={20} />
              <span className="hs-legend">
                {live.map((snap, i) => (
                  <span key={snap.account.id}><i style={{ background: hueOf(i)[0] }} />{snap.account.name}<b>{extractAccountMetrics(snap).pity} / {MYTHIC_PITY_CAP}</b></span>
                ))}
              </span>
            </>
          ) : <span className="sub">Connecte un compte pour suivre sa pity.</span>}
        </button>
        <div className="hs-w hs-w--wide hs-w--todo"><Todo app={app} /></div>
        <button type="button" className="nx-panel hs-w" onClick={() => app.goTo('market')}>
          <span className="hs-w__k" data-tone="gold"><Coins size={16} aria-hidden="true" />Chakra</span>
          <b className="hs-w__big"><Amount value={totals.totalChakra} /></b>
          <span className="sub"><Amount value={day.last24hTotal} isSigned /> en 24 h</span>
        </button>
        <button type="button" className="nx-panel hs-w" onClick={() => app.goTo('journal')}>
          <span className="hs-w__k" data-tone="acc"><Package size={16} aria-hidden="true" />Boosters</span>
          <b className="hs-w__big">{totals.totalFreePacks}</b>
          <span className="sub">prêts sur {totals.totalFreeMax}</span>
          {nextAt && <span className="sub hs-w__foot">Prochain à {nextAt}</span>}
        </button>
        {star ? (
          <button type="button" className="nx-panel hs-w hs-w--pull" data-rarity={star.rarity} onClick={() => app.inspect(star)}>
            <CardPicture src={star.image} fallback={<span className="card__letter">{star.rarity}</span>} />
            <span className="hs-w__cap"><span className="hs-chip">{rarityName(star.rarity)}</span><b className="cut">{star.name}</b></span>
          </button>
        ) : (
          <button type="button" className="nx-panel hs-w" onClick={() => app.goTo('collection')}>
            <span className="hs-w__k"><Layers size={16} aria-hidden="true" />Collection</span>
            <span className="sub">Tes plus beaux tirages s'afficheront ici.</span>
          </button>
        )}
        <div className="nx-panel hs-w hs-w--wide">
          <span className="hs-w__k" data-tone="ok"><Play size={16} aria-hidden="true" />Pilote</span>
          <span className="sub">{active > 0 ? 'Il ouvre tes boosters, vend et échange selon tes réglages.' : 'Il ne joue plus. Relance-le quand tu veux.'}</span>
          <span className="hs-w__foot hs-row">
            <PilotButton app={app} active={active} />
            <button type="button" className="btn" onClick={() => app.goTo('journal')}>Journal</button>
          </span>
        </div>
      </div>
      <Pulls app={app} pulls={pulls.slice(1)} />
    </>
  );
};

/* ---------- Épuré: one action, three numbers, the accounts ---------- */

export const EpureHome: React.FC<{ app: NextApp }> = ({ app }) => {
  const { accounts, totals, day, active } = useHome(app);
  const { count } = listTodo(accounts);
  const live = accounts.filter((a) => !a.needsLogin).map(extractAccountMetrics);
  const closest = live.length ? live.reduce((a, b) => (b.pityRemaining < a.pityRemaining ? b : a)) : null;
  const status = count > 0 ? `Il te reste ${count} chose${count > 1 ? 's' : ''} à décider.` : active > 0 ? 'Tout tourne. Rien à décider pour l\'instant.' : 'Le pilote est en pause.';
  return (
    <>
      <div className="nx-head"><div className="grow"><h1>{greeting()}</h1><p>{status}</p></div>{active === 0 && <PilotButton app={app} active={active} />}</div>
      {/* shortcut: no away summary here, the Journal tells it; add a one-line link if players miss it. */}
      {count > 0 && <Todo app={app} />}
      <div className="hs-stats">
        <button type="button" className="nx-panel hs-stat" onClick={() => app.goTo('market')}>
          <span>Chakra</span><b><Amount value={totals.totalChakra} /></b><small>{accounts.length > 1 ? 'sur tes comptes' : 'disponible'}</small>
        </button>
        <button type="button" className="nx-panel hs-stat" onClick={() => app.goTo('journal')}>
          <span>Gagné en 24 h</span><b className="hs-stat__ok"><Amount value={day.last24hTotal} isSigned /></b><small>Net : {chakra(day.last24hTotal - day.last24hSpent)}</small>
        </button>
        <button type="button" className="nx-panel hs-stat" onClick={() => app.goTo('account')}>
          <span>Prochaine mythique</span>
          {closest ? (
            <>
              <b>{closest.pityRemaining > 0 ? `${closest.pityRemaining} booster${closest.pityRemaining > 1 ? 's' : ''}` : 'Au prochain'}</b>
              <i className="hs-stat__bar" aria-hidden="true"><i style={{ width: `${Math.min(100, (closest.pity / MYTHIC_PITY_CAP) * 100)}%` }} /></i>
            </>
          ) : <small>Connecte un compte</small>}
        </button>
      </div>
      <section>
        <div className="nx-title">
          <h2>Mes comptes</h2>
          <button type="button" className="nx-link" onClick={app.addAccount}><Plus size={16} aria-hidden="true" />Ajouter</button>
        </div>
        <ul className="nx-panel hs-list">
          {accounts.map((snap) => {
            const state = accountState(snap);
            return (
              <li key={snap.account.id}>
                <button type="button" className="nx-cover" aria-label={`Ouvrir ${snap.account.name}`} onClick={() => app.openAccount(snap.account.id)} />
                <AccountAvatar snap={snap} />
                <span className="grow"><b className="cut">{snap.account.name}</b><span className={`sub ${state.tone}`}>{state.text}</span></span>
                {snap.needsLogin
                  ? <button type="button" className="btn" onClick={() => app.connect(snap.account.id)}>Se connecter</button>
                  : <Switch on={Boolean(snap.settings.masterEnabled)} label={`Pilote de ${snap.account.name}`} onToggle={(on) => app.patch(snap.account.id, { masterEnabled: on })} />}
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
};

export const HOMES: Record<HomeStyle, React.FC<{ app: NextApp }>> = { vitrine: ShowcaseHome, calme: CalmHome, widgets: WidgetsHome, epure: EpureHome };

/** Dots to slide from one home version to the next; the pill glides to the chosen one. */
const HomeDots: React.FC<{ app: NextApp }> = ({ app }) => {
  const index = Math.max(0, HOME_STYLES.findIndex(([id]) => id === app.homeStyle));
  const step = (delta: number) => app.setHomeStyle(HOME_STYLES[(index + delta + HOME_STYLES.length) % HOME_STYLES.length][0]);
  return (
    <div className="hs-dots" role="group" aria-label="Version de l'accueil" style={{ '--i': index } as React.CSSProperties}
      onKeyDown={(e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); step(e.key === 'ArrowRight' ? 1 : -1); } }}>
      <span className="hs-dots__pill" aria-hidden="true" />
      {HOME_STYLES.map(([id, label]) => (
        <button key={id} type="button" className="hs-dots__dot" aria-label={`Accueil ${label}`} aria-pressed={id === app.homeStyle} title={label} onClick={() => app.setHomeStyle(id)} />
      ))}
      <span className="hs-dots__name" aria-live="polite">{HOME_STYLES[index][1]}</span>
    </div>
  );
};

/** The home screen in the version the player prefers, Vitrine unless changed. A swipe on a touch screen moves to the next one. */
export const HomeScreen: React.FC<{ app: NextApp }> = ({ app }) => {
  const Home = HOMES[app.homeStyle] || ShowcaseHome;
  const start = useRef<{ x: number; y: number } | null>(null);
  const index = Math.max(0, HOME_STYLES.findIndex(([id]) => id === app.homeStyle));
  const onEnd = (e: React.PointerEvent) => {
    const from = start.current;
    start.current = null;
    if (!from || e.pointerType !== 'touch') return;
    const dx = e.clientX - from.x;
    if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(e.clientY - from.y) * 2) return;
    app.setHomeStyle(HOME_STYLES[(index + (dx < 0 ? 1 : -1) + HOME_STYLES.length) % HOME_STYLES.length][0]);
  };
  return (
    <div className={`hs hs--${app.homeStyle}`} onPointerDown={(e) => { start.current = { x: e.clientX, y: e.clientY }; }} onPointerUp={onEnd} onPointerCancel={() => { start.current = null; }}>
      <HomeDots app={app} />
      <div key={app.homeStyle} className="hs-page"><Home app={app} /><AdventChoice accounts={app.data.accounts} onPatch={app.patch} /></div>
    </div>
  );
};
