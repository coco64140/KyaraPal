import React, { useState } from 'react';
import { ChevronRight, Gamepad2, Package, Recycle, Settings, ShoppingCart, Tag, type LucideIcon } from 'lucide-react';
import type { KyaraSettings } from '../../../src/types/settings';
import { normalizeSettings } from '../../../src/types/settings';
import type { AccountSnapshot } from '../shared/types';
import type { AccountAction } from './account-actions';
import type { SettingsSection } from './AccountSettings';
import { extractAccountMetrics } from './dashboard-metrics';
import { goalLabel } from './goals-report';
import { chakra, clock, earned, Menu, num, pct, plural, Switch } from './ui';
import { useLiveCountdown } from './useGameFeel';

export const THEME_ICONS: Record<SettingsSection, LucideIcon> = {
  boosters: Package, sell: Tag, recycle: Recycle, buy: ShoppingCart, games: Gamepad2, general: Settings
};

interface AccountDetailProps {
  snap: AccountSnapshot;
  onConnect: (id: string) => void;
  onRename: (acc: { id: string; name: string }) => void;
  onDelete: (acc: { id: string; name: string }) => void;
  onPatch: (patch: Partial<KyaraSettings>) => void;
  onRefresh: () => void;
  onRun: (action: AccountAction) => Promise<string>;
  onOpenSettings: (section: SettingsSection) => void;
}

export function isAdventSeason(now = Date.now()): boolean {
  return now < Date.UTC(2026, 11, 31, 23, 0, 0) && new Date(now).getUTCMonth() === 11;
}

export interface PilotTheme {
  id: SettingsSection;
  label: string;
  /** What it is doing right now. */
  now: string;
  on?: boolean;
  /** Setting behind its switch, when one switch is enough to stop it. */
  key?: keyof KyaraSettings;
  warn?: boolean;
  isRunning: boolean;
}

/** What the pilot can do on an account, in the order of the settings. */
export function pilotThemes(snap: AccountSnapshot, countdown: string | null): PilotTheme[] {
  const s = normalizeSettings(snap.settings);
  const m = extractAccountMetrics(snap);
  const buys = [s.autoMarketEnabled, s.tradingEnabled, s.wishlistAutoBuyEnabled, s.autoBuyMissingEnabled, s.renaissanceFocusEnabled].filter(Boolean).length;

  const themes: Array<Omit<PilotTheme, 'isRunning'>> = [
    { id: 'boosters', label: 'Boosters', key: 'autoBoosterEnabled', on: s.autoBoosterEnabled, now: countdown ? `Prochain gratuit : ${countdown}` : 'Réserve pleine', warn: !countdown },
    {
      id: 'sell', label: 'Vente', key: 'autoSellEnabled', on: s.autoSellEnabled,
      now: `${plural(m.listingsUsed, 'annonce')} en cours, ${num(m.sellableCount)} à vendre`
    },
    {
      id: 'recycle', label: 'Recyclage', key: 'autoRecycleEnabled', on: s.autoRecycleEnabled,
      now: m.recyclableCount > 0 ? `${plural(m.recyclableCount, 'carte')} à recycler` : 'Rien à recycler'
    },
    { id: 'buy', label: 'Achats', now: s.goal ? `Objectif : ${goalLabel(s.goal)}` : buys > 0 ? `${plural(buys, 'achat automatique', 'achats automatiques')}, garde ${chakra(s.autoMarketReserveChakra)}` : 'Aucun achat automatique' },
    {
      id: 'games', label: 'Jeux et récompenses', key: 'autoGamesEnabled', on: s.autoGamesEnabled,
      now: snap.gamesTabOpen ? 'Partie en cours' : `${m.ticketsToday} tickets sur ${m.ticketsDayCap} aujourd'hui`
    },
    { id: 'general', label: 'Général', now: 'Simulation, notifications, rythme' }
  ];
  return themes.map((t) => ({ ...t, isRunning: s.masterEnabled && Boolean(t.on || (t.id === 'buy' && (buys > 0 || s.goal))) }));
}

/** Runs one action now and tells what it changed, right below the button. */
export const ActionButton: React.FC<{
  label: string;
  action: AccountAction;
  onRun: (action: AccountAction) => Promise<string>;
}> = ({ label, action, onRun }) => {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState('');
  return (
    <div className="config__act">
      <button
        type="button" className="btn" disabled={running}
        onClick={async () => {
          setRunning(true);
          setResult('');
          setResult(await onRun(action));
          setRunning(false);
        }}
      >
        {label}
      </button>
      <span className="sub" role="status">{running ? 'En cours…' : result}</span>
    </div>
  );
};

/** Right pane of the accounts screen: what the pilot does, theme by theme, in the same order as the settings page. */
export const AccountDetail: React.FC<AccountDetailProps> = ({ snap, onConnect, onRename, onDelete, onPatch, onRefresh, onRun, onOpenSettings }) => {
  const { account } = snap;
  const s = normalizeSettings(snap.settings);
  const m = extractAccountMetrics(snap);
  const countdown = useLiveCountdown(m.nextFreeAt) || m.nextFreeLabel;
  const ref = { id: account.id, name: account.name };
  const neverConnected = snap.needsLogin && !m.synced;
  const themes = pilotThemes(snap, countdown);

  return (
    <aside className="detail scroll" aria-label={`Compte ${account.name}`}>
      <div className="detail__head">
        <div className="grow">
          <span className="detail__name cut">{account.name}</span>
          <span className="sub cut detail__sub">
            {m.pseudo ? `@${m.pseudo}` : 'Pas encore connecté'}
            {m.renaissanceCount > 0 && `, renaissance ${m.renaissanceCount}`}
          </span>
        </div>
        <Menu
          label={`Options de ${account.name}`}
          items={[
            { label: 'Actualiser', hint: m.updatedAt ? clock(m.updatedAt) : undefined, run: onRefresh },
            { label: 'Renommer', run: () => onRename(ref) },
            { label: 'Supprimer', danger: true, run: () => onDelete(ref) }
          ]}
        />
      </div>

      {snap.needsLogin && (
        <div className="stack">
          <p>
            {neverConnected
              ? 'Connecte ce compte à Kyara pour que le pilote puisse jouer à ta place.'
              : 'La session Kyara a expiré. Le pilote attend que tu te reconnectes.'}
          </p>
          <button type="button" className="btn btn--primary" onClick={() => onConnect(account.id)}>Se connecter</button>
        </div>
      )}

      {!neverConnected && (
        <>
          {!snap.needsLogin && (
            <button type="button" className="btn btn--primary" onClick={() => onConnect(account.id)}>Ouvrir Kyara</button>
          )}

          {s.dryRun && (
            <div className="notice">
              <span className="grow">Simulation : rien n'est vendu ni acheté.</span>
              <button type="button" className="btn" onClick={() => onPatch({ dryRun: false })}>Passer en réel</button>
            </div>
          )}

          <section>
            <h2>Ce que fait le pilote</h2>
            <p className="sub">{s.masterEnabled ? 'Clique sur un thème pour le régler.' : 'En pause. Lance-le avec l\'interrupteur du compte.'}</p>
            <div className="themes">
              {themes.map((t) => {
                const Icon = THEME_ICONS[t.id];
                return (
                <div key={t.id} className="theme">
                  <button type="button" className="theme__open" aria-label={`Régler : ${t.label}`} onClick={() => onOpenSettings(t.id)}>
                    <Icon size={18} aria-hidden="true" className={`theme__icon ${t.isRunning ? 'is-on' : ''}`} />
                    <span className="grow">
                      {t.label}
                      <span className={`sub cut ${t.warn && t.on ? 'warn' : ''}`}>{t.key && !t.on ? 'Éteint' : t.now}</span>
                    </span>
                    {!t.key && <ChevronRight size={16} aria-hidden="true" />}
                  </button>
                  {t.key && <Switch on={Boolean(t.on)} label={`${t.label} automatique`} onToggle={(next) => onPatch({ [t.key!]: next })} />}
                </div>
                );
              })}
            </div>
            {!snap.needsLogin && <ActionButton label="Lancer le pilote une fois" action="cycle" onRun={onRun} />}
          </section>

          {m.synced && (
            <dl className="facts">
              {m.claimableMissions > 0 && <><dt>Missions à récupérer</dt><dd className="ok">{m.claimableMissions}</dd></>}
              {m.bonusPacks > 0 && <><dt>Boosters bonus</dt><dd>{m.bonusPacks}</dd></>}
              <dt>Album</dt><dd title={`${num(m.uniqueOwned)} cartes sur ${num(m.catalogSize)}`}>{pct(m.completionPct)}</dd>
              <dt>Tickets de jeu</dt><dd>{num(m.ticketsBalance)}</dd>
              <dt>Chakra gagné</dt><dd>{earned(m.chakraGenerated, snap.spent?.total ?? 0)}</dd>
            </dl>
          )}
        </>
      )}
    </aside>
  );
};
