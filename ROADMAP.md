# Feuille de route KyaraPal

Ce qui distingue déjà KyaraPal de Kyara Manager, puis les chantiers suivants, par ordre de priorité.

## Fait

- IPC vérifié : chaque appel est contrôlé (fenêtre, frame, compte appelant) et ses paramètres validés.
- Vues en `sandbox: true`, navigation bloquée hors des pages prévues, CSP sur l'interface.
- Fuses Electron durcis (RunAsNode, NODE_OPTIONS et inspect coupés, intégrité de l'asar, chiffrement des cookies).
- TypeScript strict et lint typé (oxlint) dans la CI.
- Identité propre (`com.kyarapal.desktop`, `com.kyarapal.mobile`) et canal de mise à jour sur `coco64140/KyaraPal`.
- Import automatique des comptes, réglages et sessions de Kyara Manager Desktop au premier lancement.
- Tests E2E Playwright (`desktop/e2e`, `npm run test:e2e`) contre un faux kyara.games local, lancés par la CI.
- Mode léger (desktop) : les comptes cachés tournent sur une page vide à l'origine kyara.games, sans charger le site. Mesuré sur 3 comptes : 1043 Mo vers 663 Mo. Le vrai site revient quand le compte est affiché, et repasse en léger 2 min après. Réglage dans les Préférences.
- Planificateur unique (desktop) : une seule file dans le processus principal, triée sur la prochaine échéance, pilote les cycles, la veille du marché et les jeux de tous les comptes, avec au plus un départ par seconde. Les pages n'ont plus leurs propres minuteries (avant : cycle en double et veille du marché toutes les 6 s par vue).
- Écritures `chrome.storage` regroupées (desktop) : les événements de changement d'un compte sont fusionnés sur 50 ms avant d'être diffusés aux vues, et ne recopient plus les valeurs. Mesuré sur un cycle : 35 écritures, 16 diffusions.
- Tableau multi-comptes (collections fusionnées, doublons, échanges suggérés sous `KYARA_GIFT_LIMIT_48H`) et règles de vente modifiables avec mode simulation : déjà présents.
- Notifications de tirage à partir d'une rareté choisie (`notifyMinRarity`), et l'interrupteur des notifications est respecté partout.
- Sauvegarde chiffrée de toute l'app (comptes, réglages, envies, cartes protégées, préférences) par mot de passe, scrypt + AES-256-GCM. Un mot de passe plutôt que `safeStorage`, pour pouvoir restaurer sur un autre PC. Les connexions ne sont jamais incluses et le pilote reste en pause après restauration.
- Historique des prix en SQLite local (`node:sqlite`, un point par carte et par heure, 180 jours), courbe sur 30 jours dans la fiche carte, alertes de seuil bas ou haut notifiées une fois par franchissement.
- E2E étendus : ordres d'achat (réserve de chakra, simulation, offre sous le marché), achat groupé (jamais une enchère, jamais une carte possédée), renaissance, salle de jeux à la limite du jour. 24 E2E au total.
- `DashboardScreen.kt` découpé en 4 fichiers. `App.tsx` ne fait plus que 493 lignes.
- Erreurs de l'API typées (`KyaraApiError`, `src/content/errors.ts`) à la place des `catch (err: any)` : 472 `any` ramenés à 439.
- Moteur TypeScript sans page (`src/engine/`) : le même cycle que l'extension et le bureau tourne sans DOM sur une petite API native. Testé contre le faux kyara.games ; branché sur Android via QuickJS (`QuickJsKyaraEngine.kt`), derrière un interrupteur désactivé par défaut.
- Plus aucun `any` dans l'extension et le moteur (`src/`) : 439 ramenés à 0, et `no-explicit-any` passe en erreur sur `src/` pour empêcher leur retour. `kyaraApi` renvoie `unknown` par défaut, chaque appel déclare la forme attendue (`ApiListing`, `CollectionEntry`, `ChakraBootstrap`, `WalletResponse`...).
- Plus aucun `any` dans l'application desktop (`desktop/src`) : 112 ramenés à 0, puis les 55 des tests du desktop (`desktop/tests`, `desktop/e2e`). L'état d'un compte (`AccountSnapshot`) et le stockage lu par le desktop (`StoredData`) reprennent les types de l'extension. Corrige au passage l'estimation de valeur des échanges automatiques, qui lisait des champs de prix absents (`median7d`, `fairPrice`) au lieu de `referenceMedian`.
- Plus aucun `any` dans les tests de l'extension (`tests/`, 180 ramenés à 0) : le faux `chrome` de test type son stockage (`TestStorage`) et ses onglets (`FakeTab`). `no-explicit-any` est désormais une erreur dans tout le dépôt, sans exception.
- Interface du bureau refaite : trois écrans (Comptes, Collection, Activité), fiche de compte à droite, palette de recherche, thème sombre ou clair. Les 12 feuilles de style sont remplacées par 3, sans dégradés, halos ni polices distantes. Les réglages complets et les barres affichées dans la page Kyara, partagés avec l'extension, suivent le même style.
- Menu de droite et fenêtre Kyara repensés (desktop) : chaque réglage n'existe plus qu'à un endroit, dans une page par thème (Boosters, Vente, Recyclage, Achats, Jeux et récompenses, Général), enregistré aussitôt. Le site s'affiche en pleine largeur, avec un bouton Outils (doublons, marché, envies, boosters) et l'interrupteur du pilote dans le bandeau. Les profils Prudent et Complet et le mode Jeu libre disparaissent au profit des interrupteurs.
- Couleurs porteuses de sens : bleu pour l'endroit où l'on est et l'action principale, vert pour ce qui tourne ou rapporte, orange pour ce qui demande une action. Bandeau « À regarder » sur l'écran Comptes (connexion à faire, réserve de boosters pleine). Contrastes calculés pour les deux thèmes : 4,5 pour les textes de couleur, 3 pour les interrupteurs et les bords de champs.
- Bonnes affaires sur une carte déjà possédée : l'exemplaire acheté est verrouillé par Kyara, donc l'ancien est mis en vente aussitôt, au moins au prix de revente prévu à l'achat et jamais à perte. Les deux sont exclus du recyclage et des échanges jusqu'à la vente (30 jours au plus). À confirmer sur le vrai site : la façon dont Kyara signale le verrou.
- Écran Affaires : chaque carte achetée pour être revendue, suivie jusqu'à sa vente, avec le gain réel, le chakra immobilisé et le gain par rareté. Les ventes faites pendant que l'appli est fermée sont retrouvées au démarrage.
- Écran Objectifs : finir une série, préparer la renaissance ou réunir du chakra, avec ce qui manque, le coût et une date estimée. Le pilote met les autres achats en pause et achète lui-même les cartes de la série choisie, à un prix proche de l'habituel.
- Écran À valider : le pilote demande ton accord avant de vendre ou recycler les raretés choisies, ou d'acheter au-dessus d'un prix. Une réponse vaut 7 jours. Un plafond limite ses achats par jour.
- Résumé Pendant ton absence : après une heure sans toucher la fenêtre, l'écran Comptes montre le chakra gagné, les ventes, les achats, les cartes rares tirées et les problèmes depuis la dernière visite.
- Fiche carte : depuis toutes les listes de cartes, exemplaires par compte, prix, historique, et boutons Vendre, Protéger, Ajouter aux envies et alerte de prix.
- Écran Agenda : prochains boosters gratuits, fins d'annonces, remise à zéro des tickets (heure estimée, minuit UTC) et cases de l'Avent, tous comptes réunis.
- Vente au rythme du marché : une annonce attend le temps habituel entre deux ventes de la carte avant d'être remise moins chère, car chaque mise en vente coûte des frais. Les frais des annonces sans acheteur sont retirés des gains. Une carte invendue n'est recyclée que si la vente ne rapporte pas plus. Achat pour revendre limité aux cartes déjà possédées et revendables, une à la fois, avec au moins 3 ventes sur 7 jours.
- Pannes signalées : une panne de Kyara ou du réseau ne fait plus passer le compte pour déconnecté, les dernières données restent affichées. Un pilote en échec depuis 5 minutes est signalé dans « À regarder » et par une notification Windows. Une page Kyara plantée ou mal chargée est relancée toute seule.
- Protections par défaut : le pilote demande avant de vendre une épique, une légendaire ou une mythique, avant de recycler une épique et avant d'acheter à plus de 100 ◆, avec 500 ◆ d'achats maximum par jour. Ajoutées une fois aux comptes existants sans règle. « Tout mettre en pause » arrête aussi les échanges automatiques entre comptes.
- Répondre du téléphone : le joueur relie son propre bot Telegram, reçoit chaque demande d'accord avec Accepter et Refuser, et peut envoyer /etat, /demandes, /ventes, /trading, /retirer, /carte, /pause et /lancer. Le bot prévient aussi pour une Mythique tirée, un pilote bloqué, un compte déconnecté ou une alerte de prix. Seul le compte Telegram relié par le QR code est obéi. La clé du bot est chiffrée par Windows, jamais envoyée à la fenêtre ni dans la sauvegarde. Le PC doit rester allumé. À confirmer avec un vrai bot.
- Gain net : chaque total de chakra gagné est suivi, entre parenthèses, de ce qui reste après les achats de cartes. Les ordres d'achat remplis par Kyara ne sont pas encore comptés.
- Estimer un lot : coller la liste des cartes proposées par un autre joueur donne leur prix du moment, le prix à ne pas dépasser et le gain prudent. À confirmer sur le vrai site : une carte reçue par échange peut-elle être revendue ou recyclée tout de suite ?
- Cartes sans acheteur : une carte remise en vente sans succès est laissée 7 jours quand ses frais d'annonce ont mangé la moitié du gain attendu, ou après 5 annonces.
- Fichiers abîmés (coupure de courant) : comptes, réglages et données de chaque compte sont copiés au démarrage puis toutes les 12 h, et la copie est reprise d'elle-même avec une notification.
- Ouvrir soi-même le booster d'une mythique : le pilote garde la réponse de Kyara pour ce booster. L'appli la rejoue sur la vraie page d'ouverture, dans une fenêtre cachée où toute requête qui modifierait le compte est refusée, et filme chaque geste avec le son. Le bot Telegram envoie le booster fermé, puis un clip par appui, dans le même message. Si la page a changé, si le compte est déconnecté ou si le booster contient un Éveil, la carte arrive seule, face cachée, à retourner en trois appuis. Une demande d'accord sur cette carte attend une heure au plus, pour ne pas la dévoiler.
- Trading : l'écran Affaires devient Trading, avec ses deux interrupteurs. « Vendre puis racheter moins cher » met d'abord en vente l'exemplaire possédé au meilleur prix, puis rachète le moins cher. Si la mise en vente est refusée, rien n'est acheté. Si le doublon est déjà parti, la carte reste en vente au même prix, et le pilote peut racheter un autre exemplaire tant qu'elle y est. « Plusieurs trades risqués par jour » (éteint par défaut) prend les meilleures offres sur des cartes possédées de 50 ◆ ou plus, à 25 % de bénéfice minimum après les frais, jusqu'à 1 000 ◆ de gain prévu dans la journée (repères : 50 ◆ minimum, 500 ◆ visés). Il s'arrête si trois cartes sont en vente sans avoir été rachetées. Il respecte une mise maximum, la réserve, le plafond du jour et la demande d'accord habituels. Les cartes protégées ne sont jamais vendues.

## Avant la première release

1. Tester un installeur `npm run dist:win` sur une machine propre (fuses, intégrité de l'asar, import Kyara Manager).
2. Créer la clé de signature Android et les secrets de la CI (`desktop-release.yml`, `mobile-release.yml`).
3. Signer l'installeur Windows : ajouter les secrets `WIN_CSC_LINK` et `WIN_CSC_KEY_PASSWORD` (certificat), ou les secrets `AZURE_*` et `AZURE_TS_*` (Azure Trusted Signing). La CI signe dès qu'ils existent et vérifie la signature.
4. Publier l'extension sous un nouvel identifiant Chrome Web Store, ou la distribuer en ZIP.
5. Déployer son propre relais Discord (`discord-relay/`) si le partage `#drop` est utilisé.

## Qualité

- Moteur partagé sur Android : valider sur un vrai téléphone l'interrupteur « Moteur partagé en arrière-plan » (QuickJS), puis en faire le défaut et retirer `NativeKyaraEngine.kt`. Les jeux restent dans leur vue dédiée.
