🌐 [English](README.md) · **Français** · [Español](README.es.md)

![KyaraPal sur PC, Mac et Android](promo/kyarapal-social-1280x640.png)

# KyaraPal

**La suite open-source complète pour [kyara.games](https://kyara.games)** — disponible en **Extension Chrome**, **Application Desktop (Windows & macOS)** et **Application Android APK autonome**, toutes propulsées par le même moteur d'automatisation avec garde-fou **0 ◆ dépensé**.

[![Application Desktop macOS & Windows](https://img.shields.io/badge/App_Desktop-Windows_%26_macOS-7C3AED?style=for-the-badge&logo=electron&logoColor=white)](https://github.com/coco64140/KyaraPal/releases/tag/desktop-latest)
[![Android APK](https://img.shields.io/badge/Android_APK-T%C3%A9l%C3%A9charger_Mobile-22C55E?style=for-the-badge&logo=android&logoColor=white)](https://github.com/coco64140/KyaraPal/releases/tag/mobile-latest)
[![Chrome Web Store](https://img.shields.io/badge/Extension_Chrome-Chrome_Web_Store-4285F4?style=for-the-badge&logo=googlechrome&logoColor=white)](https://github.com/coco64140/KyaraPal/releases/latest)

[![Licence MIT](https://img.shields.io/badge/Licence-MIT-22C55E?style=flat-square)](LICENSE)
[![Extension Release](https://img.shields.io/github/v/release/coco64140/KyaraPal?label=Extension&style=flat-square)](https://github.com/coco64140/KyaraPal/releases/latest)
[![Desktop Release](https://img.shields.io/github/v/release/coco64140/KyaraPal?filter=desktop-v*&label=Desktop%20App&style=flat-square)](https://github.com/coco64140/KyaraPal/releases/tag/desktop-latest)
[![Android Release](https://img.shields.io/github/v/release/coco64140/KyaraPal?filter=mobile-v*&label=Android%20APK&style=flat-square)](https://github.com/coco64140/KyaraPal/releases/tag/mobile-latest)

---

## Un même moteur, trois plateformes

Que vous jouiez sur PC/Mac avec plusieurs comptes H24 ou directement depuis votre téléphone Android sans ordinateur, **KyaraPal s'adapte à chaque usage** :

| Plateforme | Idéale pour | Téléchargement |
| :--- | :--- | :--- |
| **Application Desktop** *(Windows & macOS)* | Farm nocturne multi-comptes H24, détecteur d'échanges 1-pour-1, stats Économie 24h & Mini-Mode épinglé | [**Télécharger Desktop (`.exe` / `.dmg`)**](https://github.com/coco64140/KyaraPal/releases/tag/desktop-latest) |
| **Application Android** *(APK autonome)* | Jouer et farmer depuis son téléphone sans PC, mode Éco batterie, alertes Discord `#drop` & MÀJ auto intégrée | [**Télécharger l'APK Android (`.apk`)**](https://github.com/coco64140/KyaraPal/releases/tag/mobile-latest) |
| **Extension Chrome** *(MV3)* | Installation instantanée en 1 clic dans Chrome / Brave / Edge / Arc pour 1 compte actif | [**ZIP**](https://github.com/coco64140/KyaraPal/releases/tag/extension-v2.8.25) |

---

## Comparatif complet des 3 éditions

| Critère | Extension Chrome (MV3) | Application Desktop (Windows & macOS) | Application Android (APK) |
| :--- | :--- | :--- | :--- |
| **Installation** | 1 clic via Chrome Web Store | Installateur `.exe` (Win) ou `.dmg` (Mac) | APK direct (Android 8.0+) |
| **Comptes simultanés** | 1 par profil Chrome | **Multi-comptes illimité** isolé (`persist:kyara-acc-*`) | 1 compte léger par défaut + **Multicompte optionnel** isolé (`MULTI_PROFILE`) |
| **Arrière-plan / Nuit** | Chrome peut endormir les onglets | **Anti-Veille OS** + `backgroundThrottling: false` + Tray | **Service persistant** (`dataSync`) avec mode Éco batterie (pause GPU à l'arrêt) |
| **Interface** | Sidepanel + Cockpit + HUD | **Silencieux**, **Hybride**, **Manuel** + Mini-Mode (`⌘M`/`Ctrl+M`) | Interface native Obsidian Compose + **Cockpit** complet + navigateur **Kyara** |
| **Aperçu des drops** | Tiroir Trophées | **Modale Foil 3D flottante** + toasts live + chime audio | Grille Trophées + aperçu plein écran flottant + notifs locales |
| **Synergie multi-comptes** | Non | **Cache Marché Partagé**, **Anti-Auto-Concurrence**, **Échanges 1-pour-1** | Sessions et réglages isolés par compte |
| **Partage Discord `#drop`** | Focus Desktop | **Webhook direct / Relais `#drop`** personnalisable | **Webhook direct / Relais `#drop`** + dédup anti-doublon |
| **Migration config** | Export JSON 1 clic | Import JSON 1 clic | **Import / Export JSON** compatible Chrome & Desktop |
| **Mises à jour** | Auto via Chrome Web Store | **Auto-updater animé intégré** (SHA-512) | **Téléchargement & installation APK en 1 clic** dans l'app |

---

## Points forts par édition

- **Desktop (`desktop-latest`)** : gestion multi-comptes illimitée, synergie inter-comptes (Cache Partagé, Anti-Auto-Concurrence, Échanges 1-pour-1), onglet Économie 24h, carte Foil 3D sans cadre, palette de commandes `⌘K`/`Ctrl+K`, toasts temps réel, Mini-Mode Always-on-Top et auto-updater intégré.
- **Android Mobile (`mobile-latest`)** : autonomie complète sur téléphone sans PC, cockpit complet de l'extension intégré, connexion directe à `kyara.games`, mise en veille GPU/CPU stricte en tâche de fond (Mode Éco par défaut), avertissement batterie avant l'ajout d'un 2e compte, alertes Discord `#drop` + locales, et mise à jour APK directe en 1 clic.
- **Extension Chrome** : ultra légère (~500 Ko), idéale pour 1 compte quotidien dans votre navigateur avec export JSON en 1 clic vers Desktop ou Android.

---

## Développement & Publication

```bash
# Extension Chrome (racine)
npm ci && npm run check && npm test && npm run build

# Application Desktop
cd desktop && npm ci && npm run check && npm test && npm run build

# Application Android (synchronise dist/ automatiquement)
node mobile/scripts/sync-extension.mjs
cd mobile && ./gradlew testDebugUnitTest assembleDebug
```

- Documentation technique & fiabilité : [docs/RELIABILITY.md](docs/RELIABILITY.md) · Relais Discord communautaire : [`discord-relay/`](discord-relay/README.md).
- [Changelog](CHANGELOG.md) · [Contribution](CONTRIBUTING.md) · [Confidentialité](PRIVACY.md) · [Licence MIT](LICENSE)

---

KyaraPal est basé sur [Kyara Manager](https://github.com/H1B0B0/kyara-manager) de H1B0B0 et ses contributeurs, sous licence MIT.
