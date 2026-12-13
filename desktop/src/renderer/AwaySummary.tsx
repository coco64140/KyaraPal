import React from 'react';
import { X } from 'lucide-react';
import { sinceLabel, type AwayReport } from './away-report';
import type { InspectableCard } from './CardFoilModal';
import { CardTile, chakra, num, plural, toInspectable } from './ui';

/** What the pilot did since the last visit, all accounts together. */
export const AwaySummary: React.FC<{
  report: AwayReport;
  isMulti: boolean;
  onClose: () => void;
  onInspectCard: (card: InspectableCard) => void;
  onOpenActivity: () => void;
}> = ({ report: r, isMulti, onClose, onInspectCard, onOpenActivity }) => {
  const figures = ([
    [r.sold, plural(r.sold, 'carte vendue', 'cartes vendues')],
    [r.recycled, plural(r.recycled, 'carte recyclée', 'cartes recyclées')],
    [r.opened, plural(r.opened, 'booster ouvert', 'boosters ouverts')],
    [r.newCards, plural(r.newCards, 'nouvelle carte', 'nouvelles cartes')],
    [r.mythics, plural(r.mythics, 'mythique')],
    [r.legendaries, plural(r.legendaries, 'légendaire')],
    [r.bought, `${r.partial ? 'au moins ' : ''}${plural(r.bought, 'carte achetée', 'cartes achetées')} pour ${chakra(r.spent)}`]
  ] as Array<[number, string]>).filter(([n]) => n > 0);
  const shown = r.problems.slice(0, 3);

  return (
    <section className="away" aria-labelledby="away-title">
      <div className="away__head">
        <div className="grow">
          <h2 id="away-title">Pendant ton absence</h2>
          <p className="sub">Depuis ta dernière visite, {sinceLabel(r.since)}</p>
        </div>
        <button type="button" className="icon" aria-label="Fermer le résumé" title="Fermer" onClick={onClose}><X size={16} aria-hidden="true" /></button>
      </div>
      <p className={`away__gain ${r.gained > 0 ? 'ok' : ''}`}>{r.gained > 0 ? `+${chakra(r.gained)} gagnés` : 'Aucun chakra gagné'}</p>
      {figures.length > 0 && <ul className="away__figures">{figures.map(([, text]) => <li key={text}>{text}</li>)}</ul>}
      {r.pulls.length > 0 && (
        <div className="cards strip">
          {r.pulls.map(({ pull, accountName }) => {
            const card = toInspectable(pull, isMulti ? accountName : null);
            return card && (
              <CardTile
                key={`${accountName}-${pull.characterId}-${pull.pulledAt}`} name={card.name} rarity={card.rarity} image={card.image}
                sub={card.medianPrice ? chakra(card.medianPrice) : card.packName || 'Booster'} onClick={() => onInspectCard(card)}
              />
            );
          })}
        </div>
      )}
      {shown.length > 0 && (
        <div className="away__problems">
          <h3>Problèmes rencontrés</h3>
          <ul>{shown.map((p) => <li key={p.text}>{p.text}{p.count > 1 && <span className="mut"> ({num(p.count)} fois)</span>}</li>)}</ul>
          <button type="button" className="link" onClick={onOpenActivity}>
            {r.problems.length > shown.length ? `Voir les ${num(r.problems.length - shown.length)} autres dans l'activité` : "Voir l'activité"}
          </button>
        </div>
      )}
    </section>
  );
};
