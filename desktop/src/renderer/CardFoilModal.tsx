import React, { useEffect } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useFoilTilt } from './useGameFeel';
import { useDialogA11y } from './useUiPolish';

export interface InspectableCard {
  name: string;
  rarity: 'M' | 'L';
  image?: string | null;
  medianPrice?: number | null;
  packName?: string | null;
  series?: string | null;
  accountName?: string | null;
  owners?: Array<{ accountName: string; spare: number }>;
}

interface CardFoilModalProps {
  card: InspectableCard | null;
  gallery?: InspectableCard[];
  onSelectCard?: (card: InspectableCard) => void;
  onClose: () => void;
}

function findGalleryIndex(gallery: InspectableCard[], card: InspectableCard | null): number {
  if (!card) return -1;
  const same = (item: InspectableCard) => item.name === card.name && item.rarity === card.rarity;
  const exact = gallery.findIndex((item) => same(item) && (item.accountName || '') === (card.accountName || ''));
  return exact >= 0 ? exact : gallery.findIndex(same);
}

/** Full-size view of a Mythic or Legendary card, with arrow-key navigation through the rare pulls. */
export const CardFoilModal: React.FC<CardFoilModalProps> = ({ card, gallery = [], onSelectCard, onClose }) => {
  const modalRef = useDialogA11y(onClose, Boolean(card));
  const tilt = useFoilTilt<HTMLDivElement>({ maxDeg: 8, enabled: Boolean(card) });
  const idx = findGalleryIndex(gallery, card);
  const hasGallery = gallery.length > 1 && idx >= 0 && Boolean(onSelectCard);

  const step = (delta: -1 | 1) => onSelectCard?.(gallery[(idx + delta + gallery.length) % gallery.length]);

  useEffect(() => {
    if (!hasGallery) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      step(e.key === 'ArrowLeft' ? -1 : 1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [idx, gallery, hasGallery, onSelectCard]);

  if (!card) return null;

  const owners = card.owners?.map((o) => (o.spare > 0 ? `${o.accountName} (${o.spare + 1})` : o.accountName)).join(', ');
  const facts = [card.series, card.packName, card.accountName || owners].filter(Boolean).join(', ');

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        ref={modalRef}
        className="inspect"
        role="dialog"
        aria-modal="true"
        aria-label={card.name}
        data-rarity={card.rarity}
        onClick={(e) => e.stopPropagation()}
      >
        {hasGallery && (
          <button type="button" className="icon" onClick={() => step(-1)} aria-label="Carte précédente">
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
        )}
        <div className="inspect__card">
          <div ref={tilt.ref} className="inspect__art" onPointerMove={tilt.onPointerMove} onPointerLeave={tilt.onPointerLeave}>
            {card.image ? <img src={card.image} alt="" draggable={false} /> : card.rarity}
          </div>
          <div className="inspect__text">
            <h3>{card.name}</h3>
            <p>
              <span className="rarity">{card.rarity === 'M' ? 'Mythique' : 'Légendaire'}</span>
              {card.medianPrice ? `, ${card.medianPrice.toLocaleString('fr-FR')} ◆` : ''}
            </p>
            {facts && <p className="sub">{facts}</p>}
            <div className="modal__foot">
              {hasGallery && <span className="sub is-left">{idx + 1} sur {gallery.length}</span>}
              <button type="button" className="btn" onClick={onClose}>Fermer</button>
            </div>
          </div>
        </div>
        {hasGallery && (
          <button type="button" className="icon" onClick={() => step(1)} aria-label="Carte suivante">
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
};
