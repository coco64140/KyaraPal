import React from 'react';
import type { InspectableCard } from './CardSheet';
import type { AggregatedCollection, AggregatedCollectionCard } from './collections-aggregator';
import { CardTile, Seg } from './ui';

export type CardFilter = 'all' | 'owned' | 'missing';

interface CollectionDetailPaneProps {
  collection: AggregatedCollection;
  isMulti: boolean;
  cardFilter: CardFilter;
  onChangeCardFilter: (f: CardFilter) => void;
  onInspectCard: (card: InspectableCard) => void;
}

export function ownersLabel(card: AggregatedCollectionCard, isMulti: boolean): string {
  if (card.ownedBy.length === 0) return 'Manquante';
  if (!isMulti) return card.ownedBy[0].spare > 0 ? `${card.ownedBy[0].spare + 1} exemplaires` : 'Possédée';
  return card.ownedBy.map((o) => (o.spare > 0 ? `${o.accountName} (${o.spare + 1})` : o.accountName)).join(', ');
}

/** Album of one series. */
export const CollectionDetailPane: React.FC<CollectionDetailPaneProps> = ({
  collection,
  isMulti,
  cardFilter,
  onChangeCardFilter,
  onInspectCard
}) => {
  const missing = collection.total - collection.combinedOwned;
  const cards = collection.cards.filter((c) => cardFilter === 'all' || c.isOwnedCombined === (cardFilter === 'owned'));

  const openCard = (card: AggregatedCollectionCard) =>
    onInspectCard({ characterId: card.id, name: card.name, rarity: card.rarity, image: card.image, series: collection.series });

  return (
    <div className="album__scroll scroll">
      <div className="album__head">
        <div className="grow">
          <h1 className="cut">{collection.series}</h1>
          <p className={collection.isComplete ? 'ok' : 'sub'}>
            {collection.isComplete ? 'Série complète' : missing > 1 ? `Il manque ${missing} cartes` : 'Il manque 1 carte'}
          </p>
        </div>
        <Seg
          label="Cartes affichées"
          value={cardFilter}
          options={[['all', 'Toutes'], ['missing', 'Manquantes'], ['owned', 'Possédées']]}
          onChange={onChangeCardFilter}
        />
      </div>
      {cards.length === 0 ? (
        <p className="sub">Aucune carte à afficher.</p>
      ) : (
        <div className="cards">
          {cards.map((card) => (
            <CardTile
              key={card.id}
              name={card.name}
              rarity={card.rarity}
              image={card.image}
              sub={ownersLabel(card, isMulti)}
              missing={!card.isOwnedCombined}
              onClick={() => openCard(card)}
            />
          ))}
        </div>
      )}
    </div>
  );
};
