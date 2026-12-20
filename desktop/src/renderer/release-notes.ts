import type { LucideIcon } from 'lucide-react';
import { Bell, Images, LayoutDashboard, ListChecks, MessageCircle, Smartphone, Sparkles, Sunrise, Target } from 'lucide-react';

export interface ReleaseNote {
  version: string;
  headline: string;
  /** What is new, then what it changes for the player. Plain words, no internals. */
  added: Array<{ icon: LucideIcon; title: string; what: string; change: string; onlyOnPhone?: true }>;
  fixed?: string[];
  /** Offers the new interface from the window itself. */
  offersNewUi?: boolean;
}

/** Newest first. A test refuses a version of the app that has no note here. */
export const RELEASE_NOTES: ReleaseNote[] = [
  {
    version: '1.5.0',
    headline: 'Un Telegram qui travaille pour toi, et une nouvelle interface',
    offersNewUi: true,
    added: [
      {
        icon: Smartphone,
        title: 'Les mêmes écrans que sur PC',
        onlyOnPhone: true,
        what: 'Préférences, échanges entre comptes, Discord, mises à jour et site Kyara reprennent les écrans du PC.',
        change: "Tu retrouves tout au même endroit sur les deux. Les réglages propres au téléphone sont dans Préférences, et tes comptes ne changent pas."
      },
      {
        icon: ListChecks,
        title: 'Telegram : une seule décision au lieu de dix',
        what: 'À partir de trois demandes, le bot les réunit dans un message, avec son avis sur chacune.',
        change: "Tu acceptes d'un coup celles qu'il conseille. Les autres arrivent ensuite une par une, et il ne refuse rien à ta place."
      },
      {
        icon: Sparkles,
        title: 'Telegram : il apprend de tes réponses',
        what: 'Si tu acceptes trois fois de suite le même genre de demande, il te propose de le faire seul.',
        change: "Tu reçois de moins en moins de demandes. Rien ne change sans ton accord, et un bouton permet de revenir en arrière."
      },
      {
        icon: MessageCircle,
        title: 'Telegram : écris-lui normalement',
        what: "Par exemple : « obtiens gojo sous 2000 », « vends mes doublons épiques » ou « pause jusqu'à demain ».",
        change: "Plus besoin de chercher le bon bouton. Il te demande toujours de confirmer avant une vente ou un objectif."
      },
      {
        icon: Target,
        title: 'Un nouvel objectif : obtenir une carte',
        what: 'Choisis une carte et ton prix maximum, dans Objectifs ou sur Telegram.',
        change: "Le pilote l'achète dès qu'elle passe sous ton prix, et ouvre les boosters gratuits qui peuvent la donner. Les autres achats automatiques attendent, sauf les rachats à revendre."
      },
      {
        icon: Images,
        title: 'Telegram : les cartes en images',
        what: "Les demandes et les fiches montrent la carte, avec Accepter en vert et Refuser en rouge.",
        change: "Tu vois tout de suite de quelle carte il s'agit."
      },
      {
        icon: Sunrise,
        title: 'Telegram : moins de bruit',
        what: "L'accueil reste épinglé et se met à jour seul. Un résumé arrive chaque matin.",
        change: "Le téléphone ne sonne plus que pour l'important : une demande, une Mythique, un objectif atteint, une alerte de prix ou un blocage."
      },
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
