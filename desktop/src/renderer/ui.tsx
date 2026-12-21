import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { MoreHorizontal, X } from 'lucide-react';
import type { Rarity } from '../../../src/types/kyara';
import { chakra, earned, num, plural } from '../shared/format';
import type { StoredBestPull } from '../shared/types';
import type { InspectableCard } from './CardSheet';
import { useDialogA11y } from './useUiPolish';

export { chakra, earned, num, plural };
export const pct = (n: number): string => `${num(n)} %`;
export const clock = (ts: number): string =>
  new Date(ts).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

/** A pull without its card number cannot open the card sheet. */
export function toInspectable(p: StoredBestPull, accountName: string | null): InspectableCard | null {
  if (!p.characterId) return null;
  return {
    characterId: Number(p.characterId),
    name: String(p.name || 'Carte'),
    rarity: p.rarity ?? 'C',
    image: p.image || null,
    medianPrice: typeof p.medianPrice === 'number' ? p.medianPrice : null,
    packName: p.packName || null,
    series: p.series || null,
    accountName
  };
}

export const Switch: React.FC<{ on: boolean; label: string; onToggle: (next: boolean) => void }> = ({ on, label, onToggle }) => (
  <button type="button" className="sw" role="switch" aria-checked={on} aria-label={label} title={label} onClick={() => onToggle(!on)} />
);

export const RARITY_NAMES: Array<[Rarity, string]> = [
  ['C', 'Commune'], ['U', 'Peu commune'], ['R', 'Rare'], ['E', 'Épique'], ['L', 'Légendaire'], ['M', 'Mythique']
];

export function Seg<T extends string>({ value, options, label, onChange }: {
  value: T | null;
  options: Array<[T, string]>;
  label: string;
  onChange: (next: T) => void;
}): React.ReactElement {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([id, text]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}>{text}</button>
      ))}
    </div>
  );
}

/** The app's mark, drawn like its icon. */
export const Brand: React.FC<{ size: number }> = ({ size }) => (
  <svg className="brand" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
    <path d="M16 1 16 16 2.3 16Z" fill="#FF7A4D" />
    <path d="M16 1 29.7 16 16 16Z" fill="#F2643A" />
    <path d="M2.3 16 16 16 16 31Z" fill="#C9461C" />
    <path d="M16 16 29.7 16 16 31Z" fill="#B93716" />
    <path d="M16 9.6 21.9 16 16 22.4 10.1 16Z" fill="#FFCA52" />
    <path d="M13.9 12.2 16.8 12.2 14.8 15.9 11.9 15.9Z" fill="#FBF4EF" />
  </svg>
);

/** A large chakra amount: the figure leads, its unit stays small. */
export const Amount: React.FC<{ value: number; isSigned?: boolean }> = ({ value, isSigned }) => (
  <>
    {isSigned && value > 0 && '+'}{num(value)}
    <svg className="gem" viewBox="0 0 10 10" role="img" aria-label="chakra"><path d="M5 0 10 5 5 10 0 5Z" /></svg>
  </>
);

export interface MenuItem {
  label: string;
  hint?: string;
  danger?: boolean;
  run: () => void;
}

/** Overflow menu. `onOpenChange` lets the shell hide native views, which always paint above the page. */
export const Menu: React.FC<{ label: string; text?: string; items: MenuItem[]; onOpenChange?: (open: boolean) => void }> = ({ label, text, items, onOpenChange }) => {
  const [open, setOpen] = useState(false);
  const hostRef = useRef<HTMLDivElement>(null);
  const notifyRef = useRef(onOpenChange);
  notifyRef.current = onOpenChange;

  useEffect(() => {
    if (!open) return;
    notifyRef.current?.(true);
    const items = () => Array.from(hostRef.current?.querySelectorAll<HTMLElement>('.menu button') || []);
    items()[0]?.focus({ preventScroll: true });
    const onPointer = (e: PointerEvent) => {
      if (!hostRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        hostRef.current?.querySelector('button')?.focus();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const all = items();
        const at = all.indexOf(document.activeElement as HTMLElement);
        all[(at + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus();
      }
    };
    const close = () => setOpen(false);
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    window.addEventListener('blur', close);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', close);
      notifyRef.current?.(false);
    };
  }, [open]);

  return (
    <div className="menu-host" ref={hostRef}>
      <button type="button" className={text ? 'rail__item' : 'icon'} aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <MoreHorizontal size={text ? 20 : 18} aria-hidden="true" />
        {text}
      </button>
      {open && (
        <div className="menu" role="menu">
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              className={item.danger ? 'err' : undefined}
              onClick={() => { setOpen(false); item.run(); }}
            >
              <span>{item.label}</span>
              {item.hint && <span className="mut">{item.hint}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

/** A card's picture. Without one, or when it cannot be loaded, `fallback` stands in. */
export const CardPicture: React.FC<{ src?: string | null; fallback: React.ReactNode; isLazy?: boolean }> = ({ src, fallback, isLazy = true }) => {
  const [broken, setBroken] = useState<string | null>(null);
  if (!src || broken === src) return <>{fallback}</>;
  return <img src={src} alt="" draggable={false} loading={isLazy ? 'lazy' : undefined} decoding="async" onError={() => setBroken(src)} />;
};

export const CardTile: React.FC<{
  name: string;
  rarity: string;
  image?: string | null;
  sub: string;
  missing?: boolean;
  title?: string;
  onClick?: () => void;
}> = ({ name, rarity, image, sub, missing, title, onClick }) => {
  const body = (
    <>
      <span className="card__art">
        <CardPicture src={image} fallback={<span className="card__letter">{rarity}</span>} />
      </span>
      <span className="card__name cut">{name}</span>
      <span className="sub cut">{sub}</span>
    </>
  );
  const props = { className: `card ${missing ? 'is-missing' : ''}`, 'data-rarity': rarity, title: title || `${name}, ${sub}` };
  return onClick ? <button type="button" {...props} onClick={onClick}>{body}</button> : <div {...props}>{body}</div>;
};

/** Card pictures by card number, loaded once by the app. */
export const CardImages = createContext<ReadonlyMap<number, string>>(new Map());

/** Small picture of a card named in a list; its rarity stands in while the picture is unknown. */
export const CardThumb: React.FC<{ characterId?: number; rarity: string; image?: string | null }> = ({ characterId, rarity, image }) => {
  const known = useContext(CardImages).get(Number(characterId));
  return (
    <span className="thumb" data-rarity={rarity} aria-hidden="true">
      <CardPicture src={image || known} fallback={rarity} />
    </span>
  );
};

/** Card name in a table, opening its sheet. */
export const CardLink: React.FC<{ card: InspectableCard; onInspectCard: (card: InspectableCard) => void }> = ({ card, onInspectCard }) => (
  <button type="button" className="rarity" data-rarity={card.rarity} title="Voir la fiche de la carte" onClick={() => onInspectCard(card)}>{card.name}</button>
);

/** First cell of a row about a card: picture, name, then what matters about it here. */
export const CardCell: React.FC<{
  card: InspectableCard;
  onInspectCard: (card: InspectableCard) => void;
  children?: React.ReactNode;
}> = ({ card, onInspectCard, children }) => (
  <div className="who">
    <CardThumb characterId={card.characterId} rarity={card.rarity} image={card.image} />
    <span className="grow"><CardLink card={card} onInspectCard={onInspectCard} />{children}</span>
  </div>
);

/** Modal frame shared by every dialog: backdrop, focus trap, Escape, title and close button. */
export const Dialog: React.FC<{
  title: string;
  size?: 'wide' | 'xl';
  onClose: () => void;
  children: React.ReactNode;
}> = ({ title, size, onClose, children }) => {
  const ref = useDialogA11y(onClose);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        ref={ref}
        className={`modal ${size ? `modal--${size}` : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal__head">
          <h3>{title}</h3>
          <button type="button" className="icon" onClick={onClose} aria-label="Fermer">
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
};
