import React, { useMemo } from 'react';
import type { KyaraSettings } from '../../../src/types/settings';
import type { AccountSnapshot } from '../shared/types';
import type { AccountAction } from './account-actions';
import { AccountDetail } from './AccountDetail';
import type { SettingsSection } from './AccountSettings';
import type { InspectableCard } from './CardFoilModal';
import { aggregateMetrics, extractAccountMetrics, MYTHIC_PITY_CAP } from './dashboard-metrics';
import { buildEconomyReport } from './economy-analytics';
import { CardTile, chakra, plural, Switch, toInspectable } from './ui';
import { useAnimatedNumber } from './useGameFeel';

interface AccountsViewProps {
  accounts: AccountSnapshot[];
  selected: AccountSnapshot;
  onSelect: (id: string) => void;
  onConnect: (id: string) => void;
  onAdd: () => void;
  onRename: (acc: { id: string; name: string }) => void;
  onDelete: (acc: { id: string; name: string }) => void;
  onPatchSettings: (id: string, patch: Partial<KyaraSettings>) => void;
  onRefresh: (id: string) => void;
  onRun: (id: string, action: AccountAction) => Promise<string>;
  onOpenSettings: (section: SettingsSection) => void;
  onInspectCard: (card: InspectableCard) => void;
  onOpenActivity: () => void;
}

const AccountRow: React.FC<{
  snap: AccountSnapshot;
  isSelected: boolean;
  onSelect: (id: string) => void;
  onPatchSettings: (id: string, patch: Partial<KyaraSettings>) => void;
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
              {!isOn ? 'En pause' : settings.dryRun ? 'Simulation' : 'Le pilote joue'}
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
  const { accounts, selected, onInspectCard } = props;
  const totals = useMemo(() => aggregateMetrics(accounts), [accounts]);
  const last24h = useMemo(() => buildEconomyReport(accounts).last24hTotal, [accounts]);
  const total = useAnimatedNumber(totals.totalChakra);
  const isMulti = accounts.length >= 2;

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
    <div className="view view--side">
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

      <AccountDetail
        key={selected.account.id}
        snap={selected}
        onConnect={props.onConnect}
        onRename={props.onRename}
        onDelete={props.onDelete}
        onPatch={(patch) => props.onPatchSettings(selected.account.id, patch)}
        onRefresh={() => props.onRefresh(selected.account.id)}
        onRun={(action) => props.onRun(selected.account.id, action)}
        onOpenSettings={props.onOpenSettings}
      />
    </div>
  );
};
