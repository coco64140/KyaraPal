import React, { useState } from 'react';
import type { AccountSnapshot, AutoTradeConfig, AutoTradeStatus } from '../shared/types';
import { Rarities } from './AccountSettings';
import { SendChakra } from './SendChakra';
import { CardThumb, chakra, clock, num, plural, Switch } from './ui';

interface AutoTradeBarProps {
  accounts: AccountSnapshot[];
  config?: AutoTradeConfig;
  status?: AutoTradeStatus;
  onUpdateConfig: (patch: Partial<AutoTradeConfig>) => void;
  onRunNow: () => void;
}

const ALL_RARITIES = ['C', 'U', 'R', 'E', 'L', 'M'] as const;

/** Cross-account trades on one line, with options and history unfolding below it. */
export const AutoTradeBar: React.FC<AutoTradeBarProps> = ({ accounts, config, status, onUpdateConfig, onRunNow }) => {
  const [open, setOpen] = useState<'send' | 'options' | 'history' | null>(null);

  const rarities = config?.rarities?.length ? config.rarities : [...ALL_RARITIES];
  const safeLimit = config?.safeGiftLimit48h ?? status?.quotaLimit48h ?? 2800;
  const swaps = status?.pendingSwaps ?? 0;
  const gifts = status?.pendingGifts ?? 0;
  const deferred = status?.deferredByQuota ?? 0;
  const last24h = status?.cardsTransferred24h ?? 0;
  const perRarity = Object.entries(status?.rarityCounts || {}).filter(([, count]) => count > 0);

  const toggle = (panel: 'send' | 'options' | 'history') => setOpen((cur) => (cur === panel ? null : panel));

  return (
    <div className="trade">
      <div className="trade__main">
        <Switch on={Boolean(config?.enabled)} label="Échanges automatiques entre mes comptes" onToggle={(enabled) => onUpdateConfig({ enabled })} />
        <div className="grow">
          <div className="cut">Échanges entre mes comptes</div>
          <div className="sub cut" title={status?.lastMessage}>
            {swaps + gifts > 0 ? `${plural(swaps, 'échange')} et ${plural(gifts, 'don')} possibles` : 'Rien à échanger pour le moment'}
            {deferred > 0 && <span className="warn">, {deferred} en attente du plafond</span>}
          </div>
        </div>
        <button type="button" className="btn" aria-expanded={open === 'send'} onClick={() => toggle('send')}>Envoyer du chakra</button>
        <button type="button" className="btn" aria-expanded={open === 'history'} onClick={() => toggle('history')}>Historique</button>
        <button type="button" className="btn" aria-expanded={open === 'options'} onClick={() => toggle('options')}>Options</button>
        <button type="button" className="btn" disabled={Boolean(status?.running)} onClick={onRunNow}>
          {status?.running ? 'En cours…' : 'Échanger maintenant'}
        </button>
      </div>

      {open === 'send' && accounts.length > 1 && <SendChakra accounts={accounts} status={status} />}

      {open === 'options' && (
        <div className="trade__more trade__opts scroll">
          <div className="trade__field">
            <span>Autoriser les dons contre 1 ◆</span>
            <Switch on={config?.allowGifts ?? true} label="Autoriser les dons contre 1 chakra" onToggle={(allowGifts) => onUpdateConfig({ allowGifts })} />
          </div>
          <div className="trade__field">
            <span>Garder les doublons utiles aux autres comptes</span>
            <Switch
              on={config?.protectSisterDuplicates ?? true}
              label="Garder les doublons utiles aux autres comptes"
              onToggle={(protectSisterDuplicates) => onUpdateConfig({ protectSisterDuplicates })}
            />
          </div>
          <label className="trade__field">
            <span>Compte à compléter en premier</span>
            <select className="select" value={config?.priorityAccountId || ''} onChange={(e) => onUpdateConfig({ priorityAccountId: e.target.value || null })}>
              <option value="">Aucun</option>
              {accounts.map((a) => <option key={a.account.id} value={a.account.id}>{a.account.name}</option>)}
            </select>
          </label>
          <label className="trade__field">
            <span>Plafond de dons sur 48 h, en ◆</span>
            <input
              key={safeLimit}
              className="input input--num"
              type="number"
              min={100}
              max={3000}
              step={100}
              defaultValue={safeLimit}
              onBlur={(e) => {
                const next = Number(e.target.value) || 2800;
                if (next !== safeLimit) onUpdateConfig({ safeGiftLimit48h: next });
              }}
            />
          </label>
          <div className="trade__field">
            <span>Raretés échangées</span>
            <Rarities label="Raretés échangées" allowed="CUREML" value={rarities} onChange={(next) => next.length > 0 && onUpdateConfig({ rarities: next })} />
          </div>
        </div>
      )}

      {open === 'history' && (
        <div className="trade__more scroll">
          <p className="sub">
            {plural(status?.cardsTransferredTotal ?? 0, 'carte échangée', 'cartes échangées')}
            {last24h > 0 && `, dont ${num(last24h)} en 24 h`}, pour une valeur de {chakra(status?.valueExchangedTotal ?? 0)}.
            {' '}Dons sur 48 h : {num(status?.quotaUsed48h ?? 0)} sur {chakra(safeLimit)}
            {status?.nextQuotaFreeAt ? `, plafond allégé à ${clock(status.nextQuotaFreeAt)}` : ''}.
            {' '}{plural(status?.protectedDuplicateCount ?? 0, 'doublon gardé', 'doublons gardés')}.
            {perRarity.length > 0 && ` Par rareté : ${perRarity.map(([r, count]) => `${count} ${r}`).join(', ')}.`}
          </p>
          {(status?.recentHistory ?? []).slice(0, 30).map((item) => (
            <div key={item.id} className="trade__row" data-rarity={item.cardRarity}>
              <CardThumb characterId={item.cardId} rarity={item.cardRarity} />
              <span className="cut">{item.cardName}{item.kind === 'swap' && ` contre ${item.receivedCardName}`}</span>
              <span className="cut mut">
                {item.fromAccountName} vers {item.toAccountName}{item.kind === 'gift' && `, don à ${item.counterChakra} ◆`}
              </span>
              <span className="num">{chakra(item.estimatedValue)}</span>
              <span className="num mut">
                {new Date(item.ts).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
