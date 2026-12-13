import React from 'react';
import type { AccountSnapshot } from '../shared/types';
import { detectAccountPreset, getPresetPatch, PRESETS } from './account-presets';
import { extractAccountMetrics } from './dashboard-metrics';
import { chakra, clock, Menu, num, pct, Seg, Switch } from './ui';
import { useLiveCountdown } from './useGameFeel';

interface AccountDetailProps {
  snap: AccountSnapshot;
  onConnect: (id: string) => void;
  onRename: (acc: { id: string; name: string }) => void;
  onDelete: (acc: { id: string; name: string }) => void;
  onPatchSettings: (id: string, patch: Record<string, unknown>) => void;
  onSendCommand: (id: string, command: Record<string, unknown>) => void;
  onOpenSettings: (id: string) => void;
}

function isAdventSeason(now = Date.now()): boolean {
  return now < Date.UTC(2026, 11, 31, 23, 0, 0) && new Date(now).getUTCMonth() === 11;
}

/** Right pane of the accounts screen: what the pilot does for the selected account. */
export const AccountDetail: React.FC<AccountDetailProps> = ({
  snap,
  onConnect,
  onRename,
  onDelete,
  onPatchSettings,
  onSendCommand,
  onOpenSettings
}) => {
  const { account, settings } = snap;
  const m = extractAccountMetrics(snap);
  const countdown = useLiveCountdown(m.nextFreeAt) || m.nextFreeLabel;
  const ref = { id: account.id, name: account.name };
  const neverConnected = snap.needsLogin && !m.synced;
  const preset = detectAccountPreset(settings);
  const patch = (p: Record<string, unknown>) => onPatchSettings(account.id, p);

  const modules: Array<{ key: string; label: string; on: boolean; sub?: React.ReactNode }> = [
    { key: 'autoBoosterEnabled', label: 'Ouvrir les boosters gratuits', on: Boolean(settings.autoBoosterEnabled ?? true) },
    { key: 'autoSellEnabled', label: 'Vendre les doublons', on: Boolean(settings.autoSellEnabled ?? true) },
    { key: 'autoMarketEnabled', label: 'Acheter pour revendre', on: Boolean(settings.autoMarketEnabled), sub: 'Dépense du chakra' },
    {
      key: 'autoGamesEnabled',
      label: 'Jouer à la salle de jeux',
      on: Boolean(settings.autoGamesEnabled ?? true),
      sub: snap.gamesTabOpen ? 'Partie en cours' : (
        <button type="button" className="link" onClick={() => onSendCommand(account.id, { type: 'km:cmd:run-games-farm', manual: true })}>
          Jouer maintenant
        </button>
      )
    },
    ...(isAdventSeason()
      ? [{ key: 'autoClaimAdventEnabled', label: "Ouvrir le calendrier de l'Avent", on: Boolean(settings.autoClaimAdventEnabled ?? true) }]
      : [])
  ];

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
        {!neverConnected && (
          <button type="button" className="btn" onClick={() => onConnect(account.id)}>Ouvrir Kyara</button>
        )}
        <Menu
          label={`Options de ${account.name}`}
          items={[
            { label: 'Actualiser', hint: m.updatedAt ? clock(m.updatedAt) : undefined, run: () => onSendCommand(account.id, { type: 'km:cmd:refresh' }) },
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
          {settings.dryRun && (
            <div className="notice">
              <span className="grow">Simulation : rien n'est vendu ni acheté.</span>
              <button type="button" className="btn" onClick={() => patch({ dryRun: false })}>Passer en réel</button>
            </div>
          )}

          <section>
            <h2>Profil</h2>
            <Seg
              label="Profil du pilote"
              value={preset === 'custom' ? null : preset}
              options={PRESETS.map((p) => [p.id, p.label])}
              onChange={(id) => patch(getPresetPatch(id))}
            />
            <p className="sub">{PRESETS.find((p) => p.id === preset)?.hint || 'Réglages personnalisés.'}</p>
          </section>

          <section>
            <h2>Ce que fait le pilote</h2>
            {modules.map((mod) => (
              <div key={mod.key} className="line">
                <div className="grow">
                  {mod.label}
                  {mod.sub && <div className="sub">{mod.sub}</div>}
                </div>
                <Switch on={mod.on} label={mod.label} onToggle={(next) => patch({ [mod.key]: next })} />
              </div>
            ))}
          </section>

          {m.synced && (
            <dl className="facts">
              <dt>Prochain booster</dt><dd>{countdown || 'Réserve pleine'}</dd>
              {m.bonusPacks > 0 && <><dt>Boosters bonus</dt><dd>{m.bonusPacks}</dd></>}
              {m.claimableMissions > 0 && <><dt>Missions à récupérer</dt><dd className="ok">{m.claimableMissions}</dd></>}
              <dt>Annonces en cours</dt><dd>{m.listingsUsed} sur {m.listingsMax}</dd>
              <dt>Doublons à vendre</dt><dd>{num(m.sellableCount)}</dd>
              <dt>Album</dt><dd title={`${num(m.uniqueOwned)} cartes sur ${num(m.catalogSize)}`}>{pct(m.completionPct)}</dd>
              <dt>Tickets de jeu</dt><dd title={`${m.ticketsToday} sur ${m.ticketsDayCap} aujourd'hui`}>{num(m.ticketsBalance)}</dd>
              <dt>Chakra gagné</dt><dd>{chakra(m.chakraGenerated)}</dd>
            </dl>
          )}

          <div className="detail__foot">
            <button type="button" className="btn" onClick={() => onOpenSettings(account.id)}>Tous les réglages</button>
          </div>
        </>
      )}
    </aside>
  );
};
