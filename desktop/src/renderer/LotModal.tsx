import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { DEFAULT_RECYCLE_VALUES } from '../../../src/lib/analytics/constants';
import type { CardPrices, CommandResponse } from '../../../src/types/messages';
import type { Rarity } from '../../../src/types/kyara';
import type { AccountSnapshot, CatalogCard, CatalogPayload } from '../shared/types';
import { buildLotReport, carefulValue, lotVerdict, parseLot, type LotLine, type LotVerdict } from './lot-report';
import { CardThumb, chakra, Dialog, num, pct, plural, RARITY_NAMES } from './ui';

const VERDICT: Record<LotVerdict, { tone: string; text: string }> = {
  good: { tone: 'ok', text: 'Bonne affaire' },
  risky: { tone: 'warn', text: 'Gain trop faible pour le risque' },
  bad: { tone: 'err', text: 'Trop cher' }
};
const signed = (n: number) => `${n > 0 ? '+' : ''}${chakra(n)}`;

/** Last price KyaraPal recorded, when Kyara cannot be asked. */
async function savedPrice(card: CatalogCard): Promise<CardPrices> {
  const last = (await window.kyaraDesktop.getPriceHistory(Number(card.id), 30).catch(() => null))?.points.at(-1);
  return { median: last?.median7d ?? null, lowest: last?.lowestFixed ?? null, sales7d: last?.sales7d ?? null, recycle: DEFAULT_RECYCLE_VALUES[card.rarity as Rarity] ?? 1 };
}

/** Is a lot offered by another player worth its price? Nothing is bought from here. */
export const LotModal: React.FC<{
  accounts: AccountSnapshot[];
  accountId: string;
  onLoadCatalog: () => Promise<CatalogPayload>;
  onClose: () => void;
}> = ({ accounts, accountId, onLoadCatalog, onClose }) => {
  const [catalog, setCatalog] = useState<CatalogCard[] | null>(null);
  const [text, setText] = useState('');
  const [rarity, setRarity] = useState('ALL');
  const [lines, setLines] = useState<LotLine[]>([]);
  const [unknown, setUnknown] = useState<string[]>([]);
  const [prices, setPrices] = useState<Record<number, CardPrices>>({});
  const [isOld, setIsOld] = useState(false);
  const [busy, setBusy] = useState(0);
  const [asked, setAsked] = useState('');
  const asking = useRef(new Set<number>());

  useEffect(() => { void onLoadCatalog().then((c) => setCatalog(c.items), () => setCatalog([])); }, [onLoadCatalog]);

  const loadPrices = async (cards: CatalogCard[]) => {
    const wanted = [...new Map(cards.map((c) => [Number(c.id), c])).values()].filter((c) => !prices[Number(c.id)] && !asking.current.has(Number(c.id)));
    if (!wanted.length) return;
    for (const c of wanted) asking.current.add(Number(c.id));
    setBusy((n) => n + 1);
    const res = (await window.kyaraDesktop
      .sendAccountCommand(accountId, { type: 'km:cmd:card-prices', characterIds: wanted.map((c) => Number(c.id)) })
      .catch(() => null)) as CommandResponse | null;
    const found: Record<number, CardPrices> = { ...res?.prices };
    for (const card of wanted) {
      if (found[Number(card.id)]) continue;
      found[Number(card.id)] = await savedPrice(card);
      setIsOld(true);
    }
    for (const c of wanted) asking.current.delete(Number(c.id));
    setPrices((prev) => ({ ...prev, ...found }));
    setBusy((n) => n - 1);
  };

  const add = () => {
    const pool = (catalog || []).filter((c) => rarity === 'ALL' || c.rarity === rarity);
    const parsed = parseLot(text, pool, accounts);
    setLines((prev) => [...prev, ...parsed.lines]);
    setUnknown(parsed.unknown);
    // What was not understood stays in the box, ready to be corrected.
    setText(parsed.unknown.join('\n'));
    void loadPrices(parsed.lines.map((l) => l.card));
  };

  const choose = (index: number, id: number) => {
    const card = lines[index].matches.find((c) => Number(c.id) === id)!;
    setLines((prev) => prev.map((l, i) => (i === index ? { ...l, card } : l)));
    void loadPrices([card]);
  };

  const report = useMemo(() => buildLotReport(lines, prices), [lines, prices]);
  const price = Math.floor(Number(asked)) || 0;
  const verdict = price > 0 && report.careful > 0 ? VERDICT[lotVerdict(report, price)] : null;
  const owned = (id: number) => accounts.reduce((n, a) => n + (Number(a.ownedCounts?.[id]) || Number((a.ownedIds || []).includes(id))), 0);

  return (
    <Dialog title="Estimer un lot" size="xl" onClose={onClose}>
      <div className="modal__body scroll">
        <form className="lot__add" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <label className="field">
            <span>Cartes du lot, une par ligne</span>
            <textarea className="input" rows={4} value={text} placeholder={'Satoru Gojo\nDenji x2'} onChange={(e) => setText(e.target.value)} />
          </label>
          <div className="lot__side">
            <label className="field">
              <span>Rareté</span>
              <select className="select" value={rarity} onChange={(e) => setRarity(e.target.value)}>
                <option value="ALL">Toutes</option>
                {RARITY_NAMES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
            </label>
            <button type="submit" className="btn btn--primary" disabled={!catalog?.length || !text.trim()}>Ajouter au lot</button>
          </div>
        </form>
        {catalog?.length === 0 && <p className="warn">La liste des cartes n'est pas encore chargée. Connecte un compte, puis reviens ici.</p>}
        {unknown.length > 0 && <p role="alert" className="warn">{plural(unknown.length, 'carte introuvable', 'cartes introuvables')} : {unknown.join(', ')}. Corrige le nom ou la rareté.</p>}

        {lines.length > 0 && (
          <>
            <table className="deals">
              <thead>
                <tr>
                  <th scope="col">Carte</th><th scope="col">Quantité</th><th scope="col">Médiane</th><th scope="col">Moins chère</th>
                  <th scope="col">Ventes en 7 jours</th><th scope="col">Valeur prudente</th><th scope="col" aria-label="Retirer" />
                </tr>
              </thead>
              <tbody>
                {lines.map((line, i) => {
                  const id = Number(line.card.id);
                  const p = prices[id];
                  const mine = owned(id);
                  const name = (c: CatalogCard) => `${c.name}, ${RARITY_NAMES.find(([r]) => r === c.rarity)?.[1] ?? c.rarity}`;
                  return (
                    <tr key={i}>
                      <th scope="row">
                        <div className="who">
                        <CardThumb characterId={id} rarity={line.card.rarity} image={line.card.image} />
                        <span className="grow">
                        {line.matches.length > 1 ? (
                          <select className="select" aria-label={`Carte pour ${line.query}`} value={id} onChange={(e) => choose(i, Number(e.target.value))}>
                            {line.matches.map((c) => <option key={c.id} value={c.id}>{name(c)}, {c.series}</option>)}
                          </select>
                        ) : name(line.card)}
                        {mine > 0 && <span className="sub">Déjà à toi : {num(mine)}</span>}
                        </span>
                        </div>
                      </th>
                      <td>
                        <input
                          className="input input--num" type="number" min={1} max={999} aria-label={`Quantité de ${line.card.name}`} value={line.qty}
                          onChange={(e) => setLines((prev) => prev.map((l, k) => (k === i ? { ...l, qty: Math.max(1, Math.floor(Number(e.target.value)) || 1) } : l)))}
                        />
                      </td>
                      {p ? (
                        <>
                          <td>{p.median ? chakra(p.median) : 'Inconnue'}</td>
                          <td>{p.lowest ? chakra(p.lowest) : 'Aucune'}</td>
                          <td className={p.sales7d === 0 ? 'warn' : undefined}>{p.sales7d === null ? 'Inconnu' : num(p.sales7d)}</td>
                          <td>{chakra(carefulValue(p) * line.qty)}</td>
                        </>
                      ) : <td colSpan={4} className="mut">Lecture du prix…</td>}
                      <td>
                        <button type="button" className="icon" aria-label={`Retirer ${line.card.name}`} title="Retirer" onClick={() => setLines((prev) => prev.filter((_, k) => k !== i))}>
                          <X size={16} aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <div className="two">
              <div className="lot__side">
                <label className="field">
                  <span>Prix demandé pour tout le lot</span>
                  <input className="input" type="number" min={1} value={asked} onChange={(e) => setAsked(e.target.value)} />
                </label>
                {price > 0 && report.median > 0 && <p className="sub">Soit {pct(Math.round((price / report.median) * 100))} de la médiane totale.</p>}
                {busy > 0 ? <p role="status" className="sub">Lecture des prix…</p> : verdict && <p role="status" className={`lot__verdict ${verdict.tone}`}>{verdict.text}</p>}
              </div>
              <dl className="facts">
                <dt>Médiane totale</dt><dd>{chakra(report.median)}</dd>
                <dt><b>Ne paie pas plus de</b></dt><dd><b>{chakra(report.maxPrice)}</b></dd>
                {price > 0 && (
                  <>
                    <dt>Gain prudent</dt><dd className={report.careful < price ? 'err' : 'ok'}>{signed(report.careful - price)}</dd>
                    <dt>Gain si tout part à la médiane</dt><dd className={report.atMedian < price ? 'err' : 'ok'}>{signed(report.atMedian - price)}</dd>
                  </>
                )}
              </dl>
            </div>
            {report.unknown > 0 && busy === 0 && <p className="warn">{plural(report.unknown, 'carte sans prix connu compte', 'cartes sans prix connu comptent')} seulement au prix du recyclage.</p>}
            {isOld && <p className="warn">Kyara n'a pas répondu pour certaines cartes : leur prix est le dernier relevé par KyaraPal.</p>}
            <p className="sub">
              La valeur prudente suppose une vente 10 % sous le prix le plus bas (médiane ou annonce la moins chère), frais retirés, ou le recyclage s'il rapporte plus.
              Une carte sans vente depuis 7 jours compte au prix du recyclage. Avant un gros lot, vérifie avec une seule carte que Kyara te laisse la revendre ou la recycler.
            </p>
          </>
        )}
      </div>
    </Dialog>
  );
};
