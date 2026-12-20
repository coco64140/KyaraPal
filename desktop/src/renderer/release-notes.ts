import type { LucideIcon } from 'lucide-react';
import { Bell, LayoutDashboard, ListChecks } from 'lucide-react';

export interface ReleaseNote {
  version: string;
  headline: string;
  /** What is new, then what it changes for the player. Plain words, no internals. */
  added: Array<{ icon: LucideIcon; title: string; what: string; change: string }>;
  fixed?: string[];
  /** Offers the new interface from the window itself. */
  offersNewUi?: boolean;
}

/** Newest first. A test refuses a version of the app that has no note here. */
export const RELEASE_NOTES: ReleaseNote[] = [
  {
    version: '1.5.0',
    headline: 'Une nouvelle interface, si tu veux',
    offersNewUi: true,
    added: [
      {
        icon: LayoutDashboard,
        title: 'Une nouvelle interface au choix',
        what: "L'accueil montre tes gains, tes comptes et tes plus belles cartes.",
        change: "Rien ne change sans ton accord. Tu passes d'une interface à l'autre quand tu veux, avec les mêmes comptes et les mêmes réglages."
      },
      {
        icon: ListChecks,
        title: 'Tout ce qui t\'attend au même endroit',
        what: "Dans la nouvelle interface, l'accueil réunit les demandes du pilote, les comptes à reconnecter et les bonus à choisir.",
        change: "Tu réponds d'un clic, sans faire le tour des écrans."
      },
      {
        icon: Bell,
        title: 'Les nouveautés expliquées',
        what: "Cette fenêtre s'ouvre une seule fois après chaque mise à jour.",
        change: 'Tu sais ce qui est nouveau. Pour la relire : Nouveautés, dans le menu Plus ou dans les réglages.'
      }
    ],
    fixed: [
      "Une carte dont l'image ne charge pas affiche sa rareté au lieu d'un cadre vide.",
      'Dans une petite fenêtre, Accepter et Refuser restent visibles sous chaque demande.'
    ]
  }
];

const compare = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });

/** Notes up to the installed version, without those of `seen` and before. */
export const notesSince = (version: string, seen: string, notes = RELEASE_NOTES): ReleaseNote[] =>
  notes.filter((n) => compare(n.version, version) <= 0 && compare(n.version, seen) > 0);
