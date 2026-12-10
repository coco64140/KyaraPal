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

## Avant la première release

1. Créer le dépôt GitHub `coco64140/KyaraPal` et pousser `main`.
2. Tester un installeur `npm run dist:win` sur une machine propre (fuses, intégrité de l'asar, import Kyara Manager).
3. Créer la clé de signature Android et les secrets de la CI (`desktop-release.yml`, `mobile-release.yml`).
4. Publier l'extension sous un nouvel identifiant Chrome Web Store, ou la distribuer en ZIP.
5. Déployer son propre relais Discord (`discord-relay/`) si le partage `#drop` est utilisé.

## Performances

- Mode sans affichage : faire tourner les cycles automatiques via `/api` depuis le processus principal, et n'afficher la page du jeu que pour le compte ouvert. Gros gain de mémoire attendu, à mesurer, avec un risque de détection anti-bot.
- Lire les données dans les réponses JSON interceptées par `page-hook` plutôt que dans le DOM.
- Un planificateur unique pour tous les comptes, trié sur le prochain délai qui expire.
- Regrouper les écritures `chrome.storage` qui transitent par l'IPC.

## Fonctionnalités

- Tableau de bord multi-comptes : inventaire fusionné, doublons, transferts suggérés dans la limite `KYARA_GIFT_LIMIT_48H`.
- Règles de vente et d'échange modifiables, avec un mode simulation qui n'exécute rien.
- Historique des prix en SQLite local, graphiques et alertes de seuil.
- Notifications Windows natives filtrées par rareté.
- Sauvegarde chiffrée de la configuration via `safeStorage`.

## Qualité

- Étendre les E2E au parcours connecté (faux `/api/me/bootstrap` avec un compte, pilote auto, marché).
- Un seul moteur TypeScript partagé par le bureau et le mobile, au lieu du moteur Kotlin dupliqué (`NativeKyaraEngine`).
- Découper `App.tsx` et `DashboardScreen.kt`, réduire les 580 `any` restants.
- Signature de code Windows (Azure Trusted Signing ou certificat).
