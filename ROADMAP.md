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
- Historique des prix en SQLite local (`node:sqlite`, un point par carte et par heure, 180 jours), courbe sur 30 jours au clic sur une carte de collection, alertes de seuil bas ou haut notifiées une fois par franchissement.

## Avant la première release

1. Créer le dépôt GitHub `coco64140/KyaraPal` et pousser `main`.
2. Tester un installeur `npm run dist:win` sur une machine propre (fuses, intégrité de l'asar, import Kyara Manager).
3. Créer la clé de signature Android et les secrets de la CI (`desktop-release.yml`, `mobile-release.yml`).
4. Publier l'extension sous un nouvel identifiant Chrome Web Store, ou la distribuer en ZIP.
5. Déployer son propre relais Discord (`discord-relay/`) si le partage `#drop` est utilisé.

## Qualité

- Étendre les E2E au marché réel : enchères, ordres d'achat, renaissance, jeux.
- Un seul moteur TypeScript partagé par le bureau et le mobile, au lieu du moteur Kotlin dupliqué (`NativeKyaraEngine`).
- Découper `App.tsx` et `DashboardScreen.kt`, réduire les 580 `any` restants.
- Signature de code Windows (Azure Trusted Signing ou certificat).
