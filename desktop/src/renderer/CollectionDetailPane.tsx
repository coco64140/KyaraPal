import React, { useState } from 'react';
import type { InspectableCard } from './CardFoilModal';
import type { AggregatedCollection, AggregatedCollectionCard } from './collections-aggregator';
import { PriceHistoryPanel } from './PriceHistoryPanel';
import { CardTile, Seg } from './ui';

export type CardFilter = 'all' | 'owned' | 'missing';

interface CollectionDetailPaneProps {
  collection: AggregatedCollection;
  isMulti: boolean;
  cardFilter: CardFilter;
  onChangeCardFilter: (f: CardFilter) => void;
  onInspectCard: (card: InspectableCard) => void;
}

function ownersLabel(card: AggregatedCollectionCard, isMulti: boolean): string {
  if (card.ownedBy.length === 0) return 'Manquante';
  if (!isMulti) return card.ownedBy[0].spare > 0 ? `${card.ownedBy[0].spare + 1} exemplaires` : 'Possédée';
  return card.ownedBy.map((o) => (o.spare > 0 ? `${o.accountName} (${o.spare + 1})` : o.accountName)).join(', ');
}

/** Album of one series. Clicking a card shows its price history; rare owned cards also open full size. */
export const CollectionDetailPane: React.FC<CollectionDetailPaneProps> = ({
  collection,
  isMulti,
  cardFilter,
  onChangeCardFilter,
  onInspectCard
}) => {
  const [priceCard, setPriceCard] = useState<{ id: number; name: string } | null>(null);
  const missing = collection.total - collection.combinedOwned;
  const cards = collection.cards.filter((c) => cardFilter === 'all' || c.isOwnedCombined === (cardFilter === 'owned'));

  const openCard = (card: AggregatedCollectionCard) => {
    setPriceCard({ id: card.id, name: card.name });
    if (!card.isOwnedCombined || (card.rarity !== 'M' && card.rarity !== 'L')) return;
    onInspectCard({
      name: card.name,
      rarity: card.rarity,
      image: card.image || null,
      series: collection.series,
      owners: card.ownedBy.map((o) => ({ accountName: o.accountName, spare: o.spare }))
    });
  };

  return (
    <>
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
      {priceCard && (
        <PriceHistoryPanel key={priceCard.id} characterId={priceCard.id} name={priceCard.name} onClose={() => setPriceCard(null)} />
      )}
    </>
  );
};
