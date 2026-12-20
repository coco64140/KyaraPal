import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { AccountSnapshot } from '../shared/types';
import type { InspectableCard } from './CardSheet';
import type { MainTab } from './Topbar';

export type PaletteGroup = 'Écrans' | 'Actions' | 'Comptes' | 'Cartes rares';

export interface CommandItem {
  id: string;
  group: PaletteGroup;
  title: string;
  subtitle?: string;
  shortcut?: string;
  rarity?: string;
  keywords?: string;
  run: () => void;
}

function normalizeQuery(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/** Filters command palette items smoothly across title, subtitle, group, and keywords without accent sensitivity. */
export function filterCommandItems(items: CommandItem[], query: string): CommandItem[] {
  const q = normalizeQuery(query);
  if (!q) return items.slice(0, 14);
  const terms = q.split(/\s+/).filter(Boolean);
  return items
    .filter((item) => {
      const hay = normalizeQuery(`${item.group} ${item.title} ${item.subtitle || ''} ${item.keywords || ''}`);
      return terms.every((t) => hay.includes(t));
    })
    .slice(0, 16);
}

export interface BuildCommandItemsParams {
  accounts: AccountSnapshot[];
  rareGallery: InspectableCard[];
  activeCount: number;
  soundEnabled: boolean;
  onNavigateTab: (tab: MainTab) => void;
  /** Missing in the Android app. */
  onToggleMiniMode?: () => void;
  onToggleAllActive: () => void;
  onRunAutoTrades: () => void;
  onOpenPreferences: () => void;
  onOpenDiscord: () => void;
  onOpenLot: () => void;
  onAddAccount: () => void;
  onCheckUpdates: () => void;
  onToggleSound: () => void;
  onConnectAccount: (id: string) => void;
  onOpenAccountSettings: (id: string) => void;
  onRefreshAccount: (id: string) => void;
  onInspectCard: (card: InspectableCard) => void;
  onOpenAdvent?: () => void;
}

/** Builds the contextual Desktop command list across tabs, accounts, quick actions, and rare drops. */
export function buildCommandItems(params: BuildCommandItemsParams): CommandItem[] {
  const isMulti = params.accounts.length >= 2;
  const items: CommandItem[] = [
    {
      id: 'nav-accounts',
      group: 'Écrans',
      title: 'Comptes',
      subtitle: 'Pilotes et chakra',
      keywords: 'accueil dashboard pilotes',
      run: () => params.onNavigateTab('accounts')
    },
    {
      id: 'nav-collections',
      group: 'Écrans',
      title: 'Collection',
      subtitle: 'Séries, cartes manquantes et échanges',
      keywords: 'cartes album doublons echanges',
      run: () => params.onNavigateTab('collections')
    },
    {
      id: 'nav-activity',
      group: 'Écrans',
      title: 'Activité',
      subtitle: 'Journal et cartes tirées',
      keywords: 'journal logs tirages drops',
      run: () => params.onNavigateTab('activity')
    },
    {
      id: 'nav-deals',
      group: 'Écrans',
      title: 'Trading',
      subtitle: 'Cartes vendues puis rachetées moins cher',
      keywords: 'affaires trade risque flip achat revente gain perte profit',
      run: () => params.onNavigateTab('deals')
    },
    {
      id: 'nav-goals',
      group: 'Écrans',
      title: 'Objectifs',
      subtitle: 'Finir une série, renaissance ou réunir du chakra',
      keywords: 'but serie renaissance epargne economiser date',
      run: () => params.onNavigateTab('goals')
    },
    {
      id: 'nav-approvals',
      group: 'Écrans',
      title: 'À valider',
      subtitle: 'Actions du pilote qui attendent ton accord, et plafond par jour',
      keywords: 'accord accepter refuser demander plafond budget limite regles',
      run: () => params.onNavigateTab('approvals')
    },
    {
      id: 'nav-agenda',
      group: 'Écrans',
      title: 'Agenda',
      subtitle: 'Prochains boosters, fins d\'annonces et remises à zéro',
      keywords: 'calendrier planning echeance expire avent tickets heure',
      run: () => params.onNavigateTab('agenda')
    },
    {
      id: 'nav-economy',
      group: 'Écrans',
      title: 'Économie des dernières 24 heures',
      subtitle: 'Gains par heure et par compte',
      keywords: 'stats rentabilite ventes recyclage chakra',
      run: () => params.onNavigateTab('activity')
    },
    ...(params.onToggleMiniMode ? [{
      id: 'act-mini',
      group: 'Actions' as PaletteGroup,
      title: 'Fenêtre compacte',
      subtitle: 'Reste au-dessus pendant que tu joues',
      shortcut: 'Ctrl M',
      keywords: 'widget compact fenetre mini pip',
      run: params.onToggleMiniMode
    }] : []),
    {
      id: 'act-sound',
      group: 'Actions',
      title: params.soundEnabled ? 'Couper le son des tirages rares' : 'Activer le son des tirages rares',
      keywords: 'audio son notif mute',
      run: params.onToggleSound
    },
    {
      id: 'act-prefs',
      group: 'Actions',
      title: 'Préférences',
      subtitle: 'Veille, démarrage, sauvegarde, import',
      keywords: 'reglages config veille import',
      run: params.onOpenPreferences
    },
    {
      id: 'act-discord',
      group: 'Actions',
      title: 'Configurer le partage Discord',
      keywords: 'webhook partage salon notif',
      run: params.onOpenDiscord
    },
    {
      id: 'act-add',
      group: 'Actions',
      title: 'Ajouter un compte',
      keywords: 'nouveau smurf compte',
      run: params.onAddAccount
    },
    ...(params.onOpenAdvent && Date.now() < Date.UTC(2026, 11, 31, 23, 0, 0) && new Date().getUTCMonth() === 11
      ? [{
          id: 'act-advent',
          group: 'Actions' as PaletteGroup,
          title: "Ouvrir le calendrier de l'Avent",
          rarity: 'L' as const,
          keywords: 'noel avent calendrier cadeau',
          run: params.onOpenAdvent
        }]
      : []),
    {
      id: 'act-lot',
      group: 'Actions',
      title: 'Estimer un lot',
      subtitle: "Savoir si l'offre d'un joueur est rentable",
      keywords: 'echange joueur rentable mediane reduction prix calcul',
      run: params.onOpenLot
    },
    {
      id: 'act-update',
      group: 'Actions',
      title: 'Vérifier les mises à jour',
      keywords: 'version release maj',
      run: params.onCheckUpdates
    }
  ];

  if (isMulti) {
    items.splice(9, 0, {
      id: 'act-toggle-all',
      group: 'Actions',
      title: params.activeCount > 0 ? 'Tout mettre en pause' : 'Tout relancer',
      keywords: 'pause start resume tout',
      run: params.onToggleAllActive
    });
    items.splice(10, 0, {
      id: 'act-trades',
      group: 'Actions',
      title: 'Échanger maintenant entre mes comptes',
      keywords: 'trade transfert synchro',
      run: params.onRunAutoTrades
    });
  }

  for (const acc of params.accounts) {
    const label = acc.account.name;
    items.push({
      id: `acc-open-${acc.account.id}`,
      group: 'Comptes',
      title: `Ouvrir Kyara avec ${label}`,
      subtitle: acc.dashboard?.me?.pseudo ? `@${acc.dashboard.me.pseudo}` : undefined,
      keywords: `${label} ${acc.dashboard?.me?.pseudo || ''} hybride`,
      run: () => params.onConnectAccount(acc.account.id)
    });
    items.push({
      id: `acc-cfg-${acc.account.id}`,
      group: 'Comptes',
      title: `Réglages de ${label}`,
      keywords: `${label} cockpit parametres`,
      run: () => params.onOpenAccountSettings(acc.account.id)
    });
    items.push({
      id: `acc-sync-${acc.account.id}`,
      group: 'Comptes',
      title: `Actualiser ${label}`,
      keywords: `${label} sync refresh`,
      run: () => params.onRefreshAccount(acc.account.id)
    });
  }

  for (const card of params.rareGallery.slice(0, 30)) {
    items.push({
      id: `card-${card.rarity}-${card.name}-${card.accountName || ''}`,
      group: 'Cartes rares',
      title: card.name,
      subtitle: [card.rarity === 'M' ? 'Mythique' : 'Légendaire', card.medianPrice ? `${card.medianPrice.toLocaleString('fr-FR')} ◆` : null, card.accountName]
        .filter(Boolean)
        .join(', '),
      rarity: card.rarity,
      keywords: `${card.series || ''} ${card.packName || ''} ${card.rarity === 'M' ? 'mythique' : 'legendaire'}`,
      run: () => params.onInspectCard(card)
    });
  }

  return items;
}

interface CommandPaletteProps {
  open: boolean;
  items: CommandItem[];
  onClose: () => void;
}

/** Keyboard search (Ctrl K) across screens, accounts, actions and rare cards. */
export const CommandPalette: React.FC<CommandPaletteProps> = ({ open, items, onClose }) => {
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const visible = useMemo(() => filterCommandItems(items, query), [items, query]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setSelectedIdx(0);
      return;
    }
    const id = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(id);
  }, [open]);

  useEffect(() => {
    setSelectedIdx((cur) => (visible.length === 0 ? 0 : Math.min(cur, visible.length - 1)));
  }, [visible.length]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIdx((i) => (visible.length ? (i + 1) % visible.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIdx((i) => (visible.length ? (i - 1 + visible.length) % visible.length : 0));
      } else if (e.key === 'Enter' && visible[selectedIdx]) {
        e.preventDefault();
        const chosen = visible[selectedIdx];
        onClose();
        chosen.run();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, visible, selectedIdx, onClose]);

  if (!open) return null;

  let lastGroup: string | null = null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal palette" role="dialog" aria-modal="true" aria-label="Rechercher" onClick={(e) => e.stopPropagation()}>
        <input
          ref={inputRef}
          type="text"
          className="palette__input"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setSelectedIdx(0);
          }}
          placeholder="Un écran, un compte, une action, une carte rare"
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={visible[selectedIdx] ? `palette-${selectedIdx}` : undefined}
          aria-label="Rechercher"
        />
        <div className="palette__list scroll" id="palette-list" role="listbox" aria-label="Résultats">
          {visible.length === 0 && <div className="palette__group">Aucun résultat.</div>}
          {visible.map((item, idx) => {
            const showGroup = item.group !== lastGroup;
            lastGroup = item.group;
            return (
              <React.Fragment key={item.id}>
                {showGroup && <div className="palette__group">{item.group}</div>}
                <button
                  id={`palette-${idx}`}
                  ref={idx === selectedIdx ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  aria-selected={idx === selectedIdx}
                  className="palette__item"
                  onMouseMove={() => setSelectedIdx(idx)}
                  onClick={() => {
                    onClose();
                    item.run();
                  }}
                >
                  <span className="cut">{item.title}</span>
                  <span className="sub cut">{item.shortcut || item.subtitle}</span>
                </button>
              </React.Fragment>
            );
          })}
        </div>
      </div>
    </div>
  );
};
