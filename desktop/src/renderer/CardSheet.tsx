import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { computeNetProceeds } from '../../../src/lib/analytics/fees';
import type { ExtensionCommand } from '../../../src/types/messages';
import type { AccountSnapshot, CatalogCard } from '../shared/types';
import { listCardAccounts, listCardEvents, type CardAccountRow, type CardEvent } from './card-report';
import { PriceHistoryPanel, type PriceHistoryResult } from './PriceHistoryPanel';
import { chakra, Dialog, num, plural, RARITY_NAMES } from './ui';
import { useFoilTilt } from './useGameFeel';

/** What a list knows about a card; the sheet completes the rest. */
export interface InspectableCard {
  characterId: number;
  name: string;
  rarity: string;
  image?: string | null;
  medianPrice?: number | null;
  packName?: string | null;
  series?: string | null;
  accountName?: string | null;
}

/** Resolves to an error message, or null when the command was carried out. */
export type SendCardCommand = (accountId: string, command: ExtensionCommand) => Promise<string | null>;

interface CardSheetProps {
  card: InspectableCard;
  accounts: AccountSnapshot[];
  gallery: InspectableCard[];
  onSelectCard: (card: InspectableCard) => void;
  onCommand: SendCardCommand;
  onClose: () => void;
}

const EVENT_LIMIT = 30;
const day = (ts: number) => new Date(ts).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });

function stateLabel(row: CardAccountRow): string {
  if (row.needsLogin) return 'Connexion à faire';
  const wish = row.wish && `dans les envies, ${chakra(row.wish.budget)} au plus${row.wish.autoBuy ? ', achat automatique' : ''}`;
  if (row.owned === 0) return ['Pas dans la collection', wish].filter(Boolean).join(', ');
  return [
    plural(row.owned, 'exemplaire'),
    row.listed.length > 0 && `en vente à ${row.listed.map(chakra).join(' et ')}`,
    row.isPinned && 'protégée',
    row.owned > 1 && row.spare === 0 && !row.isPinned && row.listed.length === 0 && 'aucun ne peut être vendu pour le moment',
    wish
  ].filter(Boolean).join(', ');
}

/** One account: what it has of this card, and what can be done with it. */
const CardAccount: React.FC<{
  row: CardAccountRow;
  card: InspectableCard;
  usualPrice: number | null;
  onCommand: SendCardCommand;
}> = ({ row, card, usualPrice, onCommand }) => {
  const [form, setForm] = useState<'sell' | 'wish' | null>(null);
  const [amount, setAmount] = useState('');
  const [autoBuy, setAutoBuy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; isError: boolean } | null>(null);
  const { characterId, name } = card;
  const value = Number(amount);
  const isValid = Number.isInteger(value) && value > 0;

  const run = async (command: ExtensionCommand, done: string) => {
    setBusy(true);
    setResult(null);
    const error = await onCommand(row.accountId, command);
    setBusy(false);
    setResult({ text: error || done, isError: Boolean(error) });
    if (!error) setForm(null);
  };
  const open = (next: 'sell' | 'wish', price: number | null) => {
    setResult(null);
    setAmount(price ? String(Math.round(price)) : '');
    setForm(form === next ? null : next);
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValid || busy) return;
    if (form === 'sell') void run({ type: 'km:cmd:single-sell', characterId, price: value }, `Mise en vente à ${chakra(value)}.`);
    else void run({ type: 'km:cmd:wishlist-add', characterId, name, series: card.series || '', rarity: card.rarity, budgetChakra: value, autoBuy }, 'Ajoutée aux envies.');
  };
  const on = `sur ${row.accountName}`;

  return (
    <li>
      <div className="sheet__row">
        <span className="grow">{row.accountName}<span className="sub sheet__state">{stateLabel(row)}</span></span>
        {!row.needsLogin && (
          <>
            {row.spare > 0 && !row.isPinned && (
              <button
                type="button" className="btn" aria-label={`Vendre ${on}`} aria-expanded={form === 'sell'} disabled={busy || row.isSimulating}
                title={row.isSimulating ? 'Simulation active : rien ne peut être vendu' : undefined} onClick={() => open('sell', row.suggestedPrice ?? usualPrice)}
              >
                Vendre
              </button>
            )}
            {(row.owned > 0 || row.isPinned) && (
              <button
                type="button" className="btn" aria-label={`${row.isPinned ? 'Ne plus protéger' : 'Protéger'} ${on}`} disabled={busy}
                title={row.isPinned ? undefined : 'Le pilote ne la vendra pas et ne la recyclera pas'}
                onClick={() => void run({ type: 'km:cmd:toggle-pin', characterId }, row.isPinned ? 'Protection retirée.' : 'Protégée de la vente et du recyclage.')}
              >
                {row.isPinned ? 'Ne plus protéger' : 'Protéger'}
              </button>
            )}
            {row.wish ? (
              <button
                type="button" className="btn" aria-label={`Retirer des envies ${on}`} disabled={busy}
                onClick={() => void run({ type: 'km:cmd:wishlist-remove', characterId }, 'Retirée des envies.')}
              >
                Retirer des envies
              </button>
            ) : row.owned === 0 && (
              <button type="button" className="btn" aria-label={`Ajouter aux envies ${on}`} aria-expanded={form === 'wish'} disabled={busy} onClick={() => open('wish', usualPrice)}>
                Ajouter aux envies
              </button>
            )}
          </>
        )}
      </div>
      {form && (
        <form className="sheet__form" onSubmit={submit}>
          <label>
            {form === 'sell' ? 'Prix de vente' : 'Budget maximum'}
            <input className="input input--num" type="number" min={1} step={1} value={amount} onChange={(e) => setAmount(e.target.value)} /> ◆
          </label>
          {form === 'wish' && (
            <label><input type="checkbox" checked={autoBuy} onChange={(e) => setAutoBuy(e.target.checked)} /> Laisser le pilote l'acheter</label>
          )}
          <button type="submit" className="btn btn--primary" disabled={!isValid || busy}>{form === 'sell' ? 'Mettre en vente' : 'Ajouter'}</button>
          {form === 'sell' && isValid && (
            <p className="sub">
              Tu recevras {chakra(computeNetProceeds(value))} une fois les frais déduits. L'annonce dure 12 heures.
              {usualPrice !== null && value < usualPrice * 0.7 && <span className="warn"> C'est bien moins que son prix habituel, {chakra(usualPrice)}.</span>}
            </p>
          )}
          {form === 'wish' && autoBuy && !row.buysWishes && (
            <p className="sub warn">Le pilote n'achète pas les envies de ce compte pour le moment : vérifie ses réglages d'achat et son objectif.</p>
          )}
        </form>
      )}
      <p role="status" className={`sub ${result?.isError ? 'err' : ''}`}>{busy ? 'En cours…' : result?.text}</p>
    </li>
  );
};

function eventLabel(e: CardEvent): string {
  switch (e.kind) {
    case 'pull': return e.packName ? `Tirée dans ${e.packName}` : 'Tirée dans un booster';
    case 'buy': return 'Achetée';
    case 'sold': return `Vendue ${chakra(e.price)}`;
    case 'recycle': return e.qty > 1 ? `${num(e.qty)} exemplaires recyclés` : 'Recyclée';
  }
}

const EventAmount: React.FC<{ event: CardEvent }> = ({ event: e }) => {
  if (e.kind === 'pull') return null;
  if (e.kind === 'buy') return <span>-{chakra(e.price)}</span>;
  return <span className="ok">+{chakra(e.kind === 'sold' ? computeNetProceeds(e.price) : e.price)}</span>;
};

const CardDetails: React.FC<Pick<CardSheetProps, 'card' | 'accounts' | 'onCommand'>> = ({ card, accounts, onCommand }) => {
  const [prices, setPrices] = useState<PriceHistoryResult | null>(null);
  useEffect(() => {
    let alive = true;
    void window.kyaraDesktop.getPriceHistory(card.characterId, 30)
      .catch((): PriceHistoryResult => ({ available: false, points: [], alert: null }))
      .then((res) => { if (alive) setPrices(res); });
    return () => { alive = false; };
  }, [card.characterId]);

  const rows = useMemo(() => listCardAccounts(card.characterId, accounts), [card.characterId, accounts]);
  const events = useMemo(() => listCardEvents(card.characterId, accounts), [card.characterId, accounts]);
  const usualPrice = prices?.points.at(-1)?.median7d ?? card.medianPrice ?? null;

  return (
    <div className="sheet__main">
      <section>
        <h2>{rows.length > 1 ? 'Sur tes comptes' : 'Sur ton compte'}</h2>
        <ul className="sheet__accounts">
          {rows.map((row) => <CardAccount key={row.accountId} row={row} card={card} usualPrice={usualPrice} onCommand={onCommand} />)}
        </ul>
      </section>
      <section>
        <h2>Prix sur 30 jours</h2>
        {prices ? <PriceHistoryPanel characterId={card.characterId} name={card.name} data={prices} /> : <p className="sub">Chargement…</p>}
      </section>
      <section>
        <h2>Historique</h2>
        {events.length === 0 ? (
          <p className="sub">Aucun tirage, achat ou vente enregistré pour cette carte.</p>
        ) : (
          <ul className="sheet__events">
            {events.slice(0, EVENT_LIMIT).map((e, i) => (
              <li key={`${e.accountId}-${e.kind}-${e.at}-${i}`}>
                <span className="mut">{day(e.at)}</span>
                <span className="grow">{eventLabel(e)}{rows.length > 1 && <span className="mut">, {e.accountName}</span>}</span>
                <EventAmount event={e} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};

/** Everything about one card, from any list. Arrow keys walk through the rare pulls. */
export const CardSheet: React.FC<CardSheetProps> = ({ card: opened, accounts, gallery, onSelectCard, onCommand, onClose }) => {
  const tilt = useFoilTilt<HTMLDivElement>({ maxDeg: 8, enabled: opened.rarity === 'M' || opened.rarity === 'L' });
  const [catalog, setCatalog] = useState<CatalogCard[]>([]);
  useEffect(() => {
    let alive = true;
    void window.kyaraDesktop.getCatalog().then((res) => { if (alive) setCatalog(res.items); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const known = useMemo(() => catalog.find((c) => Number(c.id) === opened.characterId), [catalog, opened.characterId]);
  const card = { ...opened, image: opened.image || known?.image, series: opened.series || known?.series };

  const idx = gallery.findIndex((c) => c.characterId === card.characterId);
  const hasGallery = gallery.length > 1 && idx >= 0;
  const step = (delta: -1 | 1) => onSelectCard(gallery[(idx + delta + gallery.length) % gallery.length]);

  useEffect(() => {
    if (!hasGallery) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.target instanceof HTMLInputElement) return;
      e.preventDefault();
      step(e.key === 'ArrowLeft' ? -1 : 1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [idx, gallery, hasGallery, onSelectCard]);

  return (
    <Dialog title={card.name} size="xl" onClose={onClose}>
      <div className="modal__body scroll sheet" data-rarity={card.rarity}>
        <div className="sheet__side">
          <div ref={tilt.ref} className="inspect__art" onPointerMove={tilt.onPointerMove} onPointerLeave={tilt.onPointerLeave}>
            {card.image ? <img src={card.image} alt="" draggable={false} /> : card.rarity}
          </div>
          <p>
            <span className="rarity">{RARITY_NAMES.find(([id]) => id === card.rarity)?.[1] ?? card.rarity}</span>
            {card.series && <span className="sub sheet__state">{card.series}</span>}
          </p>
          {hasGallery && (
            <div className="sheet__nav">
              <button type="button" className="icon" onClick={() => step(-1)} aria-label="Carte rare précédente"><ChevronLeft size={18} aria-hidden="true" /></button>
              <span className="sub">{idx + 1} sur {gallery.length}</span>
              <button type="button" className="icon" onClick={() => step(1)} aria-label="Carte rare suivante"><ChevronRight size={18} aria-hidden="true" /></button>
            </div>
          )}
        </div>
        <CardDetails key={card.characterId} card={card} accounts={accounts} onCommand={onCommand} />
      </div>
    </Dialog>
  );
};
