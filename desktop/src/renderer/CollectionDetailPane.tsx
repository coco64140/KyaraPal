import React, { useState } from 'react';
import { PriceHistoryPanel } from './PriceHistoryPanel';
import type { AggregatedCollection, AggregatedCollectionCard } from './collections-aggregator';
import type { InspectableCard } from './CardFoilModal';
import { useFoilTilt } from './useGameFeel';

type CardFilter = 'all' | 'owned' | 'missing';

interface CollectionDetailPaneProps {
  collection: AggregatedCollection | null;
  primaryAccountId: string | null;
  isMultiAccount: boolean;
  cardFilter: CardFilter;
  onChangeCardFilter: (f: CardFilter) => void;
  onInspectCard?: (card: InspectableCard) => void;
}

const CollectionCardTile: React.FC<{
  card: AggregatedCollectionCard;
  idx: number;
  series: string;
  primaryAccountId: string | null;
  isMultiAccount: boolean;
  onInspectCard?: (card: InspectableCard) => void;
  onSelect: (card: AggregatedCollectionCard) => void;
}> = ({ card, idx, series, primaryAccountId, isMultiAccount, onInspectCard, onSelect }) => {
  const isRareOwned = card.isOwnedCombined && (card.rarity === 'M' || card.rarity === 'L');
  const tilt = useFoilTilt<HTMLDivElement>({ maxDeg: 5, enabled: isRareOwned });
  const tileMod =
    card.rarity === 'M'
      ? card.isOwnedCombined
        ? 'collection-card-tile--mythic km-foil-card'
        : 'collection-card-tile--mythic-missing'
      : card.rarity === 'L' && card.isOwnedCombined
        ? 'collection-card-tile--legendary km-foil-card km-foil-card--legendary'
        : '';
  const tileStyle =
    card.rarity === 'M' && card.isOwnedCombined
      ? ({ '--shiny-delay': `${(idx % 6) * 0.95}s` } as React.CSSProperties)
      : undefined;

  const inspect = () => {
    onSelect(card);
    if (isRareOwned && onInspectCard) {
      onInspectCard({
        name: card.name,
        rarity: card.rarity as 'M' | 'L',
        image: card.image || null,
        series,
        owners: card.ownedBy.map((o) => ({ accountName: o.accountName, spare: o.spare }))
      });
    }
  };

  return (
    <div
      ref={tilt.ref}
      className={`collection-card-tile ${card.isOwnedCombined ? 'is-owned' : 'is-missing'} ${tileMod}`}
      style={tileStyle}
      role="button"
      tabIndex={0}
      title={`${card.name} : historique des prix`}
      onPointerMove={tilt.onPointerMove}
      onPointerLeave={tilt.onPointerLeave}
      onClick={inspect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          inspect();
        }
      }}
    >
      {card.image ? (
        <img
          className="collection-card-tile__img"
          src={card.image}
          alt={card.name}
          width={36}
          height={50}
          loading="lazy"
          decoding="async"
        />
      ) : (
        <div className="collection-card-tile__placeholder">{card.rarity}</div>
      )}

      <div className="collection-card-tile__body">
        <div className="collection-card-tile__top">
          <span className={`rarity-dot rarity-dot--${card.rarity}`} aria-hidden="true" />
          <span className="collection-card-tile__name" title={card.name}>{card.name}</span>
          {card.rarity === 'M' && card.isOwnedCombined && (
            <span className="shiny-tag shiny-tag--mythic" title="Carte Mythique">M</span>
          )}
        </div>
        <div className="collection-card-tile__owners">
          {card.ownedBy.length > 0 ? (
            card.ownedBy.map((o) => {
              const isOther = isMultiAccount && primaryAccountId && o.accountId !== primaryAccountId;
              return (
                <span key={o.accountId} className={`owner-chip ${isOther ? 'owner-chip--other' : ''}`}>
                  {o.accountName}{o.spare > 0 ? ` ×${o.spare + 1}` : ''}
                </span>
              );
            })
          ) : (
            <span className="missing-pill">{isMultiAccount ? 'Manquante partout' : 'Manquante'}</span>
          )}
        </div>
      </div>
    </div>
  );
};

/** Right-hand collection grid showing clean card status and owning accounts. */
export const CollectionDetailPane: React.FC<CollectionDetailPaneProps> = ({
  collection,
  primaryAccountId,
  isMultiAccount,
  cardFilter,
  onChangeCardFilter,
  onInspectCard
}) => {
  const [priceCard, setPriceCard] = useState<{ id: number; name: string } | null>(null);
  if (!collection) {
    return (
      <div className="collection-detail">
        <div style={{ color: 'var(--mut)', padding: 16 }}>
          Sélectionne une collection à gauche pour voir les cartes.
        </div>
      </div>
    );
  }

  const missingCount = collection.total - collection.combinedOwned;
  const visibleCards = collection.cards.filter((c) => {
    if (cardFilter === 'owned') return c.isOwnedCombined;
    if (cardFilter === 'missing') return !c.isOwnedCombined;
    return true;
  });

  return (
    <div className="collection-detail">
      <div key={collection.series} className="km-panel-enter" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="panel__head">
          <div>
            <h3 className="collection-detail__title">
              {collection.series}
              <span className="tag mono-num" style={{ marginLeft: 8 }}>
                {collection.combinedOwned} / {collection.total} ({collection.completionPct}%)
              </span>
            </h3>
            <span style={{ fontSize: 11.5, color: 'var(--mut)' }}>
              {collection.isComplete
                ? isMultiAccount
                  ? 'Complète à 100 % sur l’ensemble des comptes inclus.'
                  : 'Complète à 100 %.'
                : `Manque ${missingCount} carte(s).`}
            </span>
          </div>

          <div className="segmented-control">
            {(
              [
                ['all', `Toutes (${collection.total})`],
                ['missing', `Manquantes (${missingCount})`],
                ['owned', `Possédées (${collection.combinedOwned})`]
              ] as Array<[CardFilter, string]>
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                aria-pressed={cardFilter === k}
                className={`seg-btn ${cardFilter === k ? 'is-active' : ''}`}
                onClick={() => onChangeCardFilter(k)}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {priceCard && (
          <PriceHistoryPanel key={priceCard.id} characterId={priceCard.id} name={priceCard.name} onClose={() => setPriceCard(null)} />
        )}

        <div className="collection-cards-grid">
          {visibleCards.map((card, idx) => (
            <CollectionCardTile
              key={card.id}
              card={card}
              idx={idx}
              series={collection.series}
              primaryAccountId={primaryAccountId}
              isMultiAccount={isMultiAccount}
              onInspectCard={onInspectCard}
              onSelect={(c) => setPriceCard({ id: c.id, name: c.name })}
            />
          ))}
        </div>
      </div>
    </div>
  );
};
