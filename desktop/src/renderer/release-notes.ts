import type { LucideIcon } from 'lucide-react';
import { ArrowLeftRight, Bell, Images, LayoutDashboard, LayoutGrid, ListChecks, MessageCircle, SlidersHorizontal, Smartphone, Sparkles, Sunrise, Target, WalletCards } from 'lucide-react';

export interface ReleaseNote {
  version: string;
  headline: string;
  /** What is new, then what it changes for the player. Plain words, no internals. */
  added: Array<{ icon: LucideIcon; title: string; what: string; change: string; onlyOnPhone?: true }>;
  fixed?: string[];
  /** Offers the new interface from the window itself. */
  offersNewUi?: boolean;
  /** A quiet release: no window opens for it. */
  silent?: true;
}

/** Newest first. A test refuses a version of the app that has no note here. */
export const RELEASE_NOTES: ReleaseNote[] = [
  {
    version: '1.8.2',
    headline: "Calendrier de l'Avent : c'est toi qui choisis",
    added: [
      {
        icon: ListChecks,
        title: "Une case à cocher sur l'accueil",
        what: "Coche « Ouvrir automatiquement les cases de l'Avent » pour que KyaraPal ouvre les cases prêtes quand le pilote tourne. Avec plusieurs comptes, chacun a sa propre case.",
        change: "Elle est décochée au départ : sans rien toucher, KyaraPal te prévient seulement. S'il faut choisir un bonus, c'est toujours toi qui ouvres."
      }
    ]
  },
  {
    version: '1.8.1',
    headline: "Tes cases de l'Avent, c'est toi qui les ouvres",
    added: [
      {
        icon: Bell,
        title: "Le calendrier de l'Avent ne s'ouvre plus tout seul",
        what: "KyaraPal n'ouvre plus aucune case à ta place. Il te prévient quand une case est prête, et l'Agenda te mène à la page de Kyara.",
        change: 'Tu gardes la surprise, et tu choisis quand prendre ton cadeau. Pense à ouvrir ta case toi-même. Le rappel se coupe dans les réglages de chaque compte.'
      }
    ]
  },
  {
    version: '1.8.0',
    headline: "Envoie du chakra d'un compte à l'autre",
    added: [
      {
        icon: ArrowLeftRight,
        title: "L'envoi de chakra arrive dans l'appli",
        what: 'Dans Collection, sous « Échanges entre mes comptes », touche « Envoyer du chakra » : choisis les deux comptes, le montant, et envoie.',
        change: "Tu n'as plus besoin de Telegram pour réunir ton chakra sur un seul compte."
      },
      {
        icon: Sparkles,
        title: 'Un échange contre 1 ◆',
        what: 'Envoyer 1 200 ◆ se fait maintenant contre 1 ◆ rendu par l’autre compte, ici comme sur Telegram.',
        change: 'Aucune carte ne bouge, et plus besoin de doublon libre pour recevoir du chakra.'
      }
    ]
  },
  {
    version: '1.7.2',
    headline: 'Un nouveau visage pour KyaraPal',
    added: [
      {
        icon: Sparkles,
        title: 'Une nouvelle icône',
        what: "Le losange de KyaraPal est redessiné : plus net, plus lisible, sur PC, Mac, Android et dans l'appli.",
        change: 'Tu repères KyaraPal du premier coup d’œil, même en tout petit dans la barre des tâches.'
      },
      {
        icon: MessageCircle,
        title: 'Le tutoriel Telegram en images',
        what: 'Trois dessins montrent les étapes : tu crées ton bot, tu copies sa clé, KyaraPal t’écrit.',
        change: 'Relier ton téléphone devient plus simple à suivre.'
      }
    ]
  },
  { version: '1.7.1', headline: 'Épuré devient l’accueil par défaut', added: [], silent: true },
  {
    version: '1.7.0',
    headline: "Épuré, un accueil qui va à l'essentiel",
    offersNewUi: true,
    added: [
      {
        icon: Sparkles,
        title: 'Épuré, le quatrième accueil',
        what: "Ce que tu as à décider, trois chiffres (chakra, gains du jour, prochaine mythique) et tes comptes. Rien d'autre.",
        change: "L'écran respire : tu vois l'important sans chercher."
      },
      {
        icon: LayoutGrid,
        title: "Change d'accueil d'un geste",
        what: "Des points en haut de l'accueil font glisser d'une version à l'autre : Vitrine, Calme, Widgets, Épuré. Sur téléphone, balaie l'écran du doigt.",
        change: "Tu essaies chaque version en un appui, et KyaraPal garde ta dernière."
      }
    ]
  },
  {
    version: '1.6.1',
    headline: 'Le bot Telegram te comprend quand tu lui parles normalement',
    added: [
      {
        icon: MessageCircle,
        title: 'Écris comme tu parles',
        what: "Le bot comprend des centaines de tournures : « combien j'ai de chakra ? », « quoi de neuf ? », « mets Shinobu en vente », « chope-moi Gojo », « stop jusqu'à demain ».",
        change: 'Plus besoin de retenir les commandes, et les fautes de frappe passent.'
      },
      {
        icon: ListChecks,
        title: "S'il ne comprend pas, il propose",
        what: "Quand une phrase lui échappe, il affiche les écrans les plus proches sous forme de boutons.",
        change: 'Tu retombes toujours sur tes pattes, en un appui.'
      }
    ]
  },
  {
    version: '1.6.0',
    headline: "Un accueil en trois versions, à ton goût",
    offersNewUi: true,
    added: [
      {
        icon: WalletCards,
        title: 'Vitrine, le nouvel accueil',
        what: "Ton plus beau tirage s'affiche en grand, et chaque compte devient une carte avec son chakra, sa pity et ses boosters.",
        change: "Tu vois d'un coup d'œil où en est chaque compte, et la carte qui vient de tomber se met en valeur."
      },
      {
        icon: ListChecks,
        title: 'Calme, pour aller droit au but',
        what: "Ce qui t'attend passe en premier, puis un résumé en tuiles : chakra, gains du jour, boosters et pity de chaque compte.",
        change: "Tu sais tout de suite quoi faire, puis tu jettes un œil au reste."
      },
      {
        icon: LayoutGrid,
        title: 'Widgets, tout sur un écran',
        what: "Des anneaux montrent la pity de tes comptes, à côté des demandes, du chakra, des boosters et de ton dernier beau tirage.",
        change: "Tout tient sur un écran, sans avoir à défiler."
      },
      {
        icon: SlidersHorizontal,
        title: 'Choisis ta version',
        what: "Vitrine est mise par défaut. Pour changer : Réglages, en bas à droite, Accueil puis Version préférée.",
        change: "Seul l'accueil change. Tes comptes, tes réglages et les autres écrans restent les mêmes."
      }
    ]
  },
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
  notes.filter((n) => !n.silent && compare(n.version, version) <= 0 && compare(n.version, seen) > 0);
