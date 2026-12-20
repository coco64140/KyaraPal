import React, { useState } from 'react';
import { normalizeSettings, type KyaraSettings } from '../../../src/types/settings';
import type { AccountSnapshot, TelegramStatus } from '../shared/types';
import { NumberField, Rarities } from './AccountSettings';
import { alwaysAccept, decisionLabel, listApprovals, requestLabel, spentToday, type ApprovalRow } from './approvals-report';
import type { InspectableCard } from './CardSheet';
import { telegramHint } from './TelegramModal';
import { CardCell, chakra } from './ui';

export type Decision = 'accept' | 'refuse' | 'forget';

interface ApprovalsPanelProps {
  accounts: AccountSnapshot[];
  snap: AccountSnapshot;
  telegram: TelegramStatus;
  onOpenTelegram: () => void;
  onSelect: (id: string) => void;
  onPatch: (id: string, patch: Partial<KyaraSettings>) => void;
  /** Resolves to an error message, or null when the answer was taken. */
  onDecide: (row: ApprovalRow, decision: Decision) => Promise<string | null>;
  onInspectCard: (card: InspectableCard) => void;
}

/** What makes the pilot ask first, for one account. */
export const ApprovalRules: React.FC<{ snap: AccountSnapshot; onPatch: (patch: Partial<KyaraSettings>) => void }> = ({ snap, onPatch }) => {
  const s = normalizeSettings(snap.settings);
  return (
    <>
      <section>
        <h2>Me demander avant de vendre</h2>
        <Rarities label="Me demander avant de vendre" allowed="CUREML" value={s.askBeforeSellRarities!} onChange={(next) => onPatch({ askBeforeSellRarities: next })} />
        <p className="sub">Sauf pour le trading : l'allumer vaut accord pour ses ventes.</p>
      </section>
      <section>
        <h2>Me demander avant de recycler</h2>
        <Rarities label="Me demander avant de recycler" allowed="CURE" value={s.askBeforeRecycleRarities!} onChange={(next) => onPatch({ askBeforeRecycleRarities: next })} />
      </section>
      <section>
        <div className="opt"><h2>Me demander avant d'acheter à plus de</h2>
        <NumberField label="Me demander avant d'acheter à plus de" value={s.askBeforeBuyAbove!} min={0} max={9_999_999} unit="◆" onSave={(n) => onPatch({ askBeforeBuyAbove: n })} /></div>
        <p className="sub">0 pour ne jamais demander.</p>
      </section>
      <section>
        <div className="opt"><h2>Achats du pilote, maximum par jour</h2>
        <NumberField label="Achats du pilote, maximum par jour" value={s.dailyBuyBudget!} min={0} max={9_999_999} unit="◆" onSave={(n) => onPatch({ dailyBuyBudget: n })} /></div>
        <p className="sub">0 pour ne pas limiter. Dépensé aujourd'hui : {chakra(spentToday(snap))}.</p>
      </section>
    </>
  );
};

/** What the pilot waits for, the answers still in force, and the rules that make it ask. */
export const ApprovalsPanel: React.FC<ApprovalsPanelProps> = ({ accounts, snap, telegram, onOpenTelegram, onSelect, onPatch, onDecide, onInspectCard }) => {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { pending, decided } = listApprovals(accounts);
  const isMulti = accounts.length >= 2;
  const hasRules = accounts.some(({ settings }) => {
    const a = normalizeSettings(settings);
    return a.askBeforeSellRarities!.length > 0 || a.askBeforeRecycleRarities!.length > 0 || a.askBeforeBuyAbove! > 0;
  });
  const keyOf = (row: ApprovalRow) => `${row.accountId}-${row.kind}-${row.characterId}`;
  const decide = async (row: ApprovalRow, decision: Decision): Promise<boolean> => {
    setBusy(keyOf(row));
    setError(null);
    const failure = await onDecide(row, decision);
    setError(failure && `${row.name} : ${failure}`);
    setBusy(null);
    return !failure;
  };

  const card = (row: ApprovalRow) => (
    <th scope="row">
      <CardCell card={{ characterId: row.characterId, name: row.name, rarity: row.rarity }} onInspectCard={onInspectCard}>
        {isMulti && <span className="sub">{row.accountName}</span>}
      </CardCell>
    </th>
  );

  return (
    <div className="view view--side">
      <div className="pane scroll">
        {error && <div className="notice asks__error" role="alert"><span>{error}</span></div>}
        {pending.length === 0 ? (
          <>
            <h2>Rien à valider</h2>
            <p className="sub">
              {hasRules ? 'Le pilote te demandera ici avant les actions que tu as choisies.' : 'Le pilote agit sans demander. Choisis à droite les actions qui doivent attendre ton accord.'}
            </p>
          </>
        ) : (
          <table className="deals asks">
            <caption>Le pilote attend ta réponse</caption>
            <tbody>
              {pending.map((row) => {
                const always = alwaysAccept(row, accounts.find((a) => a.account.id === row.accountId)!.settings);
                return (
                  <tr key={keyOf(row)}>
                    {card(row)}
                    <td>
                      {requestLabel(row)}
                      {row.target && <span className="sub">Ton exemplaire est mis en vente à {chakra(row.target)} ou plus</span>}
                      <button
                        type="button" className="link" disabled={busy !== null}
                        onClick={() => void decide(row, 'accept').then((ok) => { if (ok) onPatch(row.accountId, always.patch); })}
                      >
                        {always.label}
                      </button>
                    </td>
                    <td>
                      <button type="button" className="btn" disabled={busy !== null} aria-label={`Refuser : ${row.name}`} onClick={() => void decide(row, 'refuse')}>Refuser</button>
                      <button type="button" className="btn btn--primary" disabled={busy !== null} aria-label={`Accepter : ${row.name}`} onClick={() => void decide(row, 'accept')}>
                        {busy === keyOf(row) ? 'En cours…' : 'Accepter'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        {decided.length > 0 && (
          <table className="deals asks asks--decided">
            <caption>Tes réponses en cours</caption>
            <tbody>
              {decided.map((row) => (
                <tr key={keyOf(row)}>
                  {card(row)}
                  <td>{decisionLabel(row)}</td>
                  <td><button type="button" className="btn" disabled={busy !== null} aria-label={`Annuler la réponse : ${row.name}`} onClick={() => void decide(row, 'forget')}>Annuler</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <aside className="detail scroll" aria-label="Quand demander">
        <section>
          <h2>Répondre du téléphone</h2>
          <p className={telegram.error ? 'warn' : 'sub'}>{telegramHint(telegram)}</p>
          <button type="button" className="btn" onClick={onOpenTelegram}>{telegram.state === 'off' ? 'Relier Telegram' : 'Gérer'}</button>
        </section>
        {isMulti && (
          <select className="select" aria-label="Compte à régler" value={snap.account.id} onChange={(e) => onSelect(e.target.value)}>
            {accounts.map((a) => <option key={a.account.id} value={a.account.id}>{a.account.name}</option>)}
          </select>
        )}
        <ApprovalRules snap={snap} onPatch={(patch) => onPatch(snap.account.id, patch)} />
        <section>
          <h2>Ce que vaut ta réponse</h2>
          <p>Une vente ou un recyclage accepté part au prochain passage du pilote. Pendant 7 jours, il peut baisser le prix ou remettre la carte en vente sans redemander.</p>
          <p>Une carte refusée n'est ni vendue ni recyclée pendant 7 jours. Un achat accepté part tout de suite.</p>
        </section>
      </aside>
    </div>
  );
};
