import React, { useMemo } from 'react';
import type { AccountMode, AccountSnapshot, CockpitDrawerBounds } from '../shared/types';
import { AccountDetail } from './AccountDetail';
import { describeProfile } from './account-presets';
import type { InspectableCard } from './CardFoilModal';
import { CockpitDrawer } from './CockpitDrawer';
import { aggregateMetrics, extractAccountMetrics, MYTHIC_PITY_CAP } from './dashboard-metrics';
import { buildEconomyReport } from './economy-analytics';
import { CardTile, chakra, plural, Switch, toInspectable } from './ui';
import { useAnimatedNumber } from './useGameFeel';

interface AccountsViewProps {
  accounts: AccountSnapshot[];
  selected: AccountSnapshot;
  settingsAccountId: string | null;
  modalOpen: boolean;
  onSelect: (id: string) => void;
  onConnect: (id: string) => void;
  onAdd: () => void;
  onRename: (acc: { id: string; name: string }) => void;
  onDelete: (acc: { id: string; name: string }) => void;
  onPatchSettings: (id: string, patch: Record<string, unknown>) => void;
  onSendCommand: (id: string, command: Record<string, unknown>) => void;
  onOpenSettings: (id: string) => void;
  onCloseSettings: () => void;
  onDrawerBounds: (drawer: CockpitDrawerBounds | null) => void;
  onInspectCard: (card: InspectableCard) => void;
  onOpenActivity: () => void;
}

const MODE_LABELS: Partial<Record<AccountMode, string>> = { hybrid: 'Kyara ouvert', manual: 'Jeu libre' };

const AccountRow: React.FC<{
  snap: AccountSnapshot;
  isSelected: boolean;
  onSelect: (id: string) => void;
  onPatchSettings: (id: string, patch: Record<string, unknown>) => void;
}> = ({ snap, isSelected, onSelect, onPatchSettings }) => {
  const { account, settings } = snap;
  const m = extractAccountMetrics(snap);
  const isOn = Boolean(settings.masterEnabled);
  const { display } = useAnimatedNumber(m.chakra);

  return (
    <div className={`row ${isSelected ? 'is-selected' : ''}`}>
      <button type="button" className="row__who" aria-pressed={isSelected} onClick={() => onSelect(account.id)}>
        <span className="avatar">
          {m.avatar ? <img src={m.avatar} alt="" /> : (m.pseudo || account.name || 'K').trim().charAt(0).toUpperCase()}
        </span>
        <span className="grow">
          <span className="row__name cut">{account.name}</span>
          {snap.needsLogin ? (
            <span className="sub warn">{m.synced ? 'Session expirée' : 'Connexion à faire'}</span>
          ) : (
            <span className="sub">
              {MODE_LABELS[account.mode] || (isOn ? describeProfile(settings) : 'En pause')}
              {m.isGoldenReady && <>, <span className="ok">pack doré prêt</span></>}
            </span>
          )}
        </span>
      </button>
      {m.synced ? (
        <>
          <span className="num">{chakra(display)}</span>
          <span className="num" title={m.bonusPacks > 0 ? `${m.bonusPacks} en bonus` : undefined}>
            {m.freePacks} sur {m.freePacksMax}
          </span>
          <span>
            <span className={m.isPityNear ? 'warn' : undefined}>
              {m.isPityNear ? `Dans ${plural(m.pityRemaining, 'pack')}` : `${m.pity} sur ${MYTHIC_PITY_CAP}`}
            </span>
            <span className="prog"><i className={m.isPityNear ? 'is-near' : undefined} style={{ width: `${m.pityPct}%` }} /></span>
          </span>
        </>
      ) : (
        <><span /><span /><span /></>
      )}
      {snap.needsLogin ? <span /> : (
        <Switch on={isOn} label={`Pilote de ${account.name}`} onToggle={(next) => onPatchSettings(account.id, { masterEnabled: next })} />
      )}
    </div>
  );
};

/** One line per account, the selected account's pilot on the right. */
export const AccountsView: React.FC<AccountsViewProps> = (props) => {
  const { accounts, selected, settingsAccountId, onInspectCard } = props;
  const totals = useMemo(() => aggregateMetrics(accounts), [accounts]);
  const last24h = useMemo(() => buildEconomyReport(accounts).last24hTotal, [accounts]);
  const total = useAnimatedNumber(totals.totalChakra);
  const isMulti = accounts.length >= 2;
  const settingsOpen = settingsAccountId === selected.account.id;

  const rarePulls = useMemo(
    () =>
      accounts
        .flatMap((snap) =>
          (snap.bestPulls.length ? snap.bestPulls : snap.dashboard?.bestPulls || []).map((pull) => ({
            pull,
            card: toInspectable(pull, isMulti ? snap.account.name : null),
            key: `${snap.account.id}-${pull.characterId}-${pull.pulledAt}`
          }))
        )
        .filter((x) => x.card !== null)
        .sort((a, b) => Number(b.pull.pulledAt || 0) - Number(a.pull.pulledAt || 0))
        .slice(0, 5),
    [accounts, isMulti]
  );

  return (
    <div className={`view ${settingsOpen ? 'view--settings' : 'view--side'}`}>
      <div className="pane scroll">
        <p className="total">{chakra(total.display)}</p>
        <p>
          {totals.totalChakraHeld > 0 && `${chakra(totals.totalChakraHeld)} en vente, `}
          {chakra(last24h)} gagnés ces dernières 24 heures
        </p>

        <div className="rows">
          <div className="rowhead" aria-hidden="true">
            <span>Compte</span>
            <span className="num">Chakra</span>
            <span className="num">Boosters</span>
            <span>Pitié mythique</span>
            <span className="num">Pilote</span>
          </div>
          {accounts.map((snap) => (
            <AccountRow
              key={snap.account.id}
              snap={snap}
              isSelected={snap.account.id === selected.account.id}
              onSelect={props.onSelect}
              onPatchSettings={props.onPatchSettings}
            />
          ))}
          <button type="button" className="link row__add" onClick={props.onAdd}>Ajouter un compte</button>
        </div>

        {rarePulls.length > 0 && (
          <section>
            <div className="sechead">
              <h2>Derniers tirages rares</h2>
              <button type="button" className="link" onClick={props.onOpenActivity}>Tout voir</button>
            </div>
            <div className="cards strip">
              {rarePulls.map(({ key, card }) => card && (
                <CardTile
                  key={key}
                  name={card.name}
                  rarity={card.rarity}
                  image={card.image}
                  sub={card.medianPrice ? chakra(card.medianPrice) : card.packName || 'Booster'}
                  onClick={() => onInspectCard(card)}
                />
              ))}
            </div>
          </section>
        )}
      </div>

      {settingsOpen ? (
        <CockpitDrawer
          account={selected}
          modalOpen={props.modalOpen}
          onClose={props.onCloseSettings}
          onDrawerBounds={props.onDrawerBounds}
        />
      ) : (
        <AccountDetail
          key={selected.account.id}
          snap={selected}
          onConnect={props.onConnect}
          onRename={props.onRename}
          onDelete={props.onDelete}
          onPatchSettings={props.onPatchSettings}
          onSendCommand={props.onSendCommand}
          onOpenSettings={props.onOpenSettings}
        />
      )}
    </div>
  );
};
