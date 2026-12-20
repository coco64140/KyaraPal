/**
 * The words the Telegram bot understands without a command: politeness to drop, verbs of each order,
 * and the many ways to ask for each screen. Everything is written without accents, in lower case,
 * as `simplify` leaves a message. Add a phrasing here and the bot understands it.
 */

/** Said before the order, dropped: "salut, peux-tu vendre gojo" is "vendre gojo". */
export const LEADING_FILLERS = [
  'bonjour', 'bonsoir', 'salut', 'coucou', 'hello', 'hey', 'yo', 'wesh', 'cc', 'slt', 'bjr', 're',
  'vas y', 'allez', 'go', 'kyarapal', 'kyara', 'le bot', 'bot', 'mon bot', 'pilote',
  'dis moi', 'dis', 'eh', 'he', 'alors', 'ok', 'okay', 'oke', 'daccord', 'bon', 'bah', 'ben', 'euh', 'et', 'du coup', 'donc', 'sinon', 'aussi', 'maintenant', 'stp', 'svp',
  "s'il te plait", "s'il vous plait", 'please', 'pls', 'merci de', 'merci',
  'est ce que tu peux', 'est ce que tu pourrais', 'est ce que tu veux bien', 'est ce que',
  'peux tu', 'tu peux', 'pourrais tu', 'tu pourrais', 'pourriez vous', 'vous pouvez', 'tu veux bien', 'veux tu', 'voudrais tu',
  'je voudrais que tu', "j'aimerais que tu", 'je veux que tu', 'il faudrait que tu', 'faudrait que tu', 'faut que tu', 'il faut que tu',
  'ce serait cool de', 'ce serait bien de', 'ca serait cool de', 'ca serait bien de', 'essaie de', 'essaye de', 'pense a', 'oublie pas de', "n'oublie pas de",
  'tu me', 'me'
];

/** Said after the order, dropped. */
export const TRAILING_FILLERS = [
  "s'il te plait", "s'il vous plait", 'stp', 'svp', 'steuplait', 'stoplait', 'please', 'pls', 'merci beaucoup', "merci d'avance", 'merci', 'mrc', 'thx',
  'pour moi', 'vite', 'rapidement', 'tout de suite', 'maintenant', 'asap', 'direct', 'stp merci', 'bro', 'mon pote', 'chef', 'boss', 'mec', 'frere', 'gros'
];

/** Verbs that make the pilot aim at a card (an objective, confirmed before anything is spent). */
export const GOAL_VERBS = [
  'obtiens', 'obtient', 'obtenir', 'obtiens moi', 'trouve moi', 'trouves moi', 'achete', 'achete moi', 'acheter', 'achetes', 'procure', 'procure moi', 'procurer',
  'chope', 'chope moi', 'choper', 'recupere', 'recupere moi', 'recuperer', 'degote', 'degote moi', 'deniche', 'deniche moi', 'prends', 'prend', 'prends moi', 'prendre',
  'vise', 'viser', 'chasse', 'traque', 'drop', 'drope', 'droppe', 'fais moi drop', 'fais drop', 'ramene moi', 'ramene', 'decroche', 'decroche moi', 'gagne', 'gagne moi', 'collectionne',
  'je veux', 'je voudrais', "j'aimerais", 'jaimerais', 'je souhaite', 'il me faut', "j'ai besoin de", 'jai besoin de', 'je kiffe', 'je reve de', 'mon objectif est', 'objectif',
  'nouvel objectif', 'je veux avoir', 'je veux obtenir', 'je voudrais avoir', "j'aimerais avoir", 'je veux drop', 'trouve'
];

/** Verbs that put a card or the spare copies on sale (each sale is confirmed first). */
export const SELL_VERBS = [
  'vends', 'vend', 'vendre', 'vends moi', 'revends', 'revend', 'revendre', 'mets en vente', 'met en vente', 'mettre en vente', 'mets a la vente', 'met a la vente', 'mets en vente moi',
  'place en vente', 'propose a la vente', 'liquide', 'liquider', 'brade', 'brader', 'ecoule', 'ecouler', 'fourgue', 'refourgue', 'bazarde', 'solde', 'debarrasse moi de', 'debarrasse toi de',
  'je veux vendre', 'je voudrais vendre', "j'aimerais vendre", 'je vends', 'on vend', 'a vendre', 'vente de'
];

/** Said after the card to sell, dropped: the bot always proposes the market's price. */
export const SELL_TAILS = [
  'au prix optimal', 'au meilleur prix', 'au bon prix', 'au prix du marche', 'au prix conseille', 'au prix juste', 'au juste prix', 'au mieux', 'cher', 'pas cher',
  'sur le marche', 'sur le marche de kyara', 'a bon prix', 'pour un bon prix', 'le plus cher possible', 'au plus offrant'
];

/** Verbs that look a card up, with no action. */
export const SEARCH_VERBS = [
  'cherche', 'cherche moi', 'recherche', 'je cherche', 'montre', 'montre moi', 'affiche', 'affiche moi', 'fais voir', 'fait voir', 'regarde', 'donne moi', 'envoie moi',
  'infos sur', 'info sur', 'infos de', 'info de', 'informations sur', 'fiche de', 'la fiche de', 'prix de', 'le prix de', 'cote de', 'la cote de', 'combien vaut', 'combien coute',
  'combien vaut la carte', 'combien coute la carte', "c'est quoi", 'qui est', 'parle moi de', "j'ai", "est ce que j'ai", "j'ai combien de"
];

/** Verbs that start the pilots again. Alone or followed by what they apply to. */
export const RESUME_VERBS = [
  'reprends', 'reprend', 'reprendre', 'relance', 'relancer', 'redemarre', 'redemarrer', 'lance', 'lancer', 'demarre', 'demarrer', 'active', 'activer', 'reactive', 'reactiver',
  'rallume', 'allume', 'continue', 'continuer', 'go', 'vas y', 'vas-y', 'allez', "c'est reparti", 'au boulot', 'au travail', 'joue', 'jouer', 'remets en route', 'remet en route',
  'remets en marche', 'remet en marche', 'debloque', 'reveille toi', 'reveille', 'fin de la pause', 'arrete la pause', 'stop la pause', 'enleve la pause', 'plus de pause', 'retour au travail'
];

/** What the resume and pause verbs may name. */
export const PILOT_OBJECTS = [
  'le pilote', 'les pilotes', 'mes pilotes', 'ton pilote', 'tout', 'tous', 'tout le monde', 'le bot', 'kyarapal', 'les comptes', 'mes comptes', 'le jeu', 'la machine', 'les boosters', 'les ouvertures'
];

/** Verbs that pause the pilots. A duration may follow: "stop pendant 2 heures". */
export const PAUSE_VERBS = [
  'pause', 'mets en pause', 'met en pause', 'mettre en pause', 'mets toi en pause', 'fais une pause', 'fait une pause', 'prends une pause', 'en pause',
  'stop', 'stoppe', 'stopper', 'arrete', 'arreter', 'arrete toi', 'arrete tout', 'coupe', 'couper', 'coupe tout', 'eteins', 'eteindre', 'dors', 'va dormir', 'repos', 'repose toi',
  'suspends', 'suspend', 'suspendre', 'freine', 'halte', 'stand by', 'standby', 'calme toi', 'on arrete', 'on fait une pause', 'desactive', 'desactiver'
];

export interface Intent {
  /** A command of the bot, or a reply of its own. */
  command: string;
  phrases: string[];
}

/**
 * Each screen of the bot and the ways to ask for it. The longest phrase found in a message wins,
 * so "combien j'ai vendu" reaches the sales and not the home.
 */
export const INTENTS: Intent[] = [
  {
    command: 'accueil',
    phrases: [
      'accueil', 'resume', 'bilan', 'etat', 'statut', 'status', 'situation', 'rapport', 'point', 'recap', 'recapitulatif', 'tableau de bord', 'dashboard', 'vue d ensemble', 'menu',
      'fais le point', 'fait le point', 'on fait le point', 'le point', 'un point', 'fais moi un resume', 'fais moi un bilan', 'donne moi un bilan', 'donne moi des nouvelles', 'des nouvelles',
      'quoi de neuf', 'quoi de nouveau', 'ca dit quoi', 'ca donne quoi', 'ca va', 'comment ca va', 'comment ca se passe', 'comment ca avance', 'ca avance', 'ou on en est', 'ou en est on',
      "ou j'en suis", 'ou en sont mes comptes', 'ou en est le pilote', 'que fait le pilote', 'que fais tu', 'tu fais quoi', 'qu est ce que tu fais', "qu'as tu fait", 'tu as fait quoi',
      'qu est ce que tu as fait', "qu'est ce qui s'est passe", 'il s est passe quoi', 'il s est passe quelque chose', 'cette nuit', 'pendant mon absence', 'depuis ce matin', 'aujourd hui',
      'combien j ai gagne', 'combien on a gagne', 'mes gains', 'gains', 'les gains', 'gain du jour', 'benefice', 'benefices', 'profit', 'profits', 'mes profits', 'rentabilite',
      'chakra', 'mon chakra', 'combien de chakra', "combien j'ai de chakra", 'j ai combien de chakra', 'solde', 'mon solde', 'mes sous', 'mon argent', 'argent', 'thune', 'ma thune', 'tune', 'fric', 'balance',
      'pity', 'ma pity', 'pitie', 'la pity', 'compteur', 'garantie', 'mythique garantie', 'combien avant la mythique', 'combien de boosters avant la mythique', 'prochaine mythique',
      'boosters', 'mes boosters', 'booster', 'packs', 'mes packs', 'combien de boosters', 'boosters gratuits', 'prochain booster', 'pack dore', 'packs dores', 'ouvertures',
      'mes comptes', 'comptes', 'mon compte', 'les comptes', 'pilotes', 'les pilotes', 'mes pilotes', 'le pilote', 'pilote', 'est ce que ca tourne', 'ca tourne', 'tu tournes', 'tu es la', 't es la',
      'tu marches', 'ca marche', 'tout va bien', 'tout roule', 'rien de neuf', 'objectif', 'mon objectif', 'ou en est mon objectif', 'l objectif', 'progression', 'ma progression', 'ma collection', 'collection'
    ]
  },
  {
    command: 'ventes',
    phrases: [
      'ventes', 'mes ventes', 'les ventes', 'vente', 'annonces', 'mes annonces', 'les annonces', 'ce que je vends', 'ce qui est en vente', 'en vente', 'mes cartes en vente', 'cartes en vente',
      'qu est ce que j ai vendu', "qu'ai je vendu", 'j ai vendu quoi', 'combien j ai vendu', 'combien j ai vendu de cartes', 'derniere vente', 'dernieres ventes', 'ventes recentes', 'ventes du jour',
      'ca se vend', 'ca vend', 'est ce que ca se vend', 'ca part', 'est ce que ca part', 'mes offres', 'offres en cours', 'listing', 'listings', 'mes listings', 'marche', 'le marche', 'mon marche',
      'historique des ventes', 'combien j ai gagne en vendant', 'ventes de la nuit', 'qui a achete'
    ]
  },
  {
    command: 'trading',
    phrases: [
      'trading', 'trade', 'trades', 'mes trades', 'echanges', 'echange', 'mes echanges', 'les echanges', 'bonnes affaires', 'bonne affaire', 'affaires', 'deals', 'deal', 'les deals', 'bons plans',
      'bon plan', 'opportunites', 'opportunite', 'rachats', 'achats', 'mes achats', 'achats automatiques', 'achat auto', 'quoi acheter', 'qu est ce que je devrais acheter', 'que faut il acheter',
      'reglages du trading', 'reglages trading', 'strategie', 'ma strategie', 'propositions d echange', 'echanges en cours', 'qui veut echanger', 'offres d echange', 'speculation', 'flip', 'flips', 'revente'
    ]
  },
  {
    command: 'demandes',
    phrases: [
      'demandes', 'mes demandes', 'les demandes', 'demande', 'a valider', 'valider', 'validations', 'en attente', 'ce qui attend', 'qu est ce qui attend', 'quoi valider', 'qu est ce que je dois valider',
      'que dois je valider', 'des choses a valider', 'il y a des demandes', 'y a des demandes', 'des demandes', 'nouvelles demandes', 'questions', 'tes questions', 'tu attends quoi', 'qu est ce que tu attends',
      'decisions', 'mes decisions', 'a decider', 'a approuver', 'approbations', 'a confirmer', 'confirmations', 'renvoie les demandes', 'renvoie moi les demandes', 'demandes en attente', 'rien a valider', 'a faire', 'quoi faire', 'que dois je faire', 'qu est ce que je dois faire', 'todo'
    ]
  },
  {
    command: 'retirer',
    phrases: [
      'retirer', 'retire', 'retire de la vente', 'retirer de la vente', 'retire une carte', 'retire une vente', 'retirer une carte', 'enleve de la vente', 'enlever de la vente', 'enleve une annonce',
      'supprime une annonce', 'supprimer une annonce', 'annule une vente', 'annuler une vente', 'annule la vente', 'annule mes ventes', 'annule l annonce', 'arrete de vendre', 'arrete la vente',
      'ne vends plus', 'vends plus', 'reprends une carte', 'reprendre une carte', 'retire mes annonces', 'garde finalement', 'je garde'
    ]
  },
  {
    command: 'analyse',
    phrases: [
      'analyse', 'analyser', 'analyse ma collection', 'analyser ma collection', 'analyse mes cartes', 'analyse le marche', 'quoi vendre', 'que vendre', 'qu est ce que je peux vendre',
      'qu est ce que je devrais vendre', 'que faut il vendre', 'quelles cartes vendre', 'cartes a vendre', 'ce qui vaut cher', 'qu est ce qui vaut cher', 'mes cartes qui valent cher', 'cartes cheres',
      'cartes surcotees', 'surcote', 'surcotees', 'au dessus du prix', 'au dessus de leur prix', 'bon moment pour vendre', 'pepites', 'mes pepites', 'tresors', 'valeur de ma collection', 'estimation', 'estime ma collection', 'combien vaut ma collection'
    ]
  },
  {
    command: 'carte',
    phrases: ['carte', 'chercher', 'chercher une carte', 'cherche une carte', 'trouver une carte', 'recherche', 'rechercher', 'rechercher une carte', 'une carte', 'fiche carte']
  },
  {
    command: 'aide',
    phrases: [
      'aide', 'aide moi', 'help', 'sos', 'au secours', 'comment ca marche', 'comment tu marches', 'comment t utiliser', 'comment je fais', 'comment faire', 'mode d emploi', 'tuto', 'tutoriel',
      'que sais tu faire', 'tu sais faire quoi', 'qu est ce que tu sais faire', 'tu peux faire quoi', 'que peux tu faire', 'qu est ce que tu peux faire', 'quelles commandes', 'commandes', 'liste des commandes',
      'options', 'fonctions', 'fonctionnalites', 'je comprends rien', 'je ne comprends pas', 'perdu', 'je suis perdu', 'explique', 'explique moi', 'qui es tu', 't es qui', 'tu es qui', 'c est quoi ce bot', 'exemples', 'des exemples'
    ]
  },
  {
    command: 'merci',
    phrases: [
      'merci', 'merci beaucoup', 'thanks', 'thank you', 'thx', 'cimer', 'merci bien', 'super', 'top', 'parfait', 'nickel', 'genial', 'cool', 'trop bien', 'bien joue', 'bravo', 'good', 'nice', 'excellent',
      'impec', 'impeccable', 'ok merci', 'ca marche merci', 'oki', 'ok', 'okay', 'd accord', 'daccord', 'entendu', 'compris', 'ca roule', 'bien recu', 'recu', 'yes', 'oui', 'ouais', 'carre', 'tranquille', 'tkt', 'pas de souci'
    ]
  },
  {
    command: 'bonjour',
    phrases: ['bonjour', 'bonsoir', 'salut', 'coucou', 'hello', 'hey', 'yo', 'wesh', 'hi', 'cc', 'slt', 'bjr', 'bonne nuit', 'bonne journee', 'a plus', 'a+', 'bye', 'ciao', 'tchao', 'au revoir', 'a demain']
  }
];

/** Words of a sentence rather than of a card name: with one, a message that matches nothing gets suggestions. */
export const SENTENCE_WORDS = new Set([
  'je', 'tu', 'il', 'on', 'nous', 'vous', 'me', 'te', 'moi', 'toi', 'mes', 'mon', 'ma', 'tes', 'ton', 'ta', 'est', 'es', 'suis', 'sont', 'ai', 'as', 'a', 'peux', 'peut', 'veux', 'veut', 'fais', 'fait',
  'quoi', 'comment', 'pourquoi', 'combien', 'quand', 'ou', 'quel', 'quelle', 'quels', 'quelles', 'qui', 'que', 'qu', 'est-ce', 'pas', 'ne', 'plus', 'faut', 'dois', 'doit', 'va', 'vas', 'stp', 'svp'
]);
