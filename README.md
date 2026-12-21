🌐 **English** · [Français](README.fr.md) · [Español](README.es.md)

![KyaraPal on PC, Mac and Android](promo/kyarapal-social-1280x640.png)

# KyaraPal

**The complete open-source companion suite for [kyara.games](https://kyara.games)** — available as a **Chrome Extension**, a **Desktop App (Windows & macOS)**, and a **standalone Android Mobile APK**, all powered by the exact same automation engine with a strict **0 ◆ spend guardrail**.

[![Desktop App macOS & Windows](https://img.shields.io/badge/Desktop_App-Windows_%26_macOS-7C3AED?style=for-the-badge&logo=electron&logoColor=white)](https://github.com/coco64140/KyaraPal/releases/tag/desktop-latest)
[![Android APK](https://img.shields.io/badge/Android_APK-Download_Mobile-22C55E?style=for-the-badge&logo=android&logoColor=white)](https://github.com/coco64140/KyaraPal/releases/tag/mobile-latest)
[![Chrome Web Store](https://img.shields.io/badge/Chrome_Extension-Chrome_Web_Store-4285F4?style=for-the-badge&logo=googlechrome&logoColor=white)](https://github.com/coco64140/KyaraPal/releases/latest)

[![MIT License](https://img.shields.io/badge/License-MIT-22C55E?style=flat-square)](LICENSE)
[![Extension Release](https://img.shields.io/github/v/release/coco64140/KyaraPal?label=Extension&style=flat-square)](https://github.com/coco64140/KyaraPal/releases/latest)
[![Desktop Release](https://img.shields.io/github/v/release/coco64140/KyaraPal?filter=desktop-v*&label=Desktop%20App&style=flat-square)](https://github.com/coco64140/KyaraPal/releases/tag/desktop-latest)
[![Android Release](https://img.shields.io/github/v/release/coco64140/KyaraPal?filter=mobile-v*&label=Android%20APK&style=flat-square)](https://github.com/coco64140/KyaraPal/releases/tag/mobile-latest)

---

## One Engine, Three Platforms

Whether you play at your desk, run a 24/7 multi-account setup on PC/Mac, or only have an Android phone without a computer, **KyaraPal runs natively on every device**:

| Platform | Best For | Latest Download |
| :--- | :--- | :--- |
| **Desktop App** *(Windows & macOS)* | 24/7 overnight multi-account farming, cross-account trade matcher, 24h Economy stats & Always-on-Top Mini-Mode | [**Download Desktop (`.exe` / `.dmg`)**](https://github.com/coco64140/KyaraPal/releases/tag/desktop-latest) |
| **Android App** *(Standalone `.apk`)* | Playing & farming straight from your phone with no PC required, low-power Eco scheduling, Discord `#drop` alerts & 1-tap in-app updates | [**Download Android APK (`.apk`)**](https://github.com/coco64140/KyaraPal/releases/tag/mobile-latest) |
| **Chrome Extension** *(MV3)* | 1-click featherweight setup inside Chrome / Brave / Edge / Arc for 1 active account | [**ZIP**](https://github.com/coco64140/KyaraPal/releases/tag/extension-v2.8.25) |

> **Quick pick guide:**
> - **Full 24/7 multi-account setup on PC/Mac** → **Desktop App**
> - **No PC or gaming on the go on Android** → **Mobile APK**
> - **Instant 1-account setup in your daily browser** → **Chrome Extension**

---

## Three-Way Platform Comparison

| Feature | Chrome Extension (MV3) | Desktop App (Windows & macOS) | Android App (Standalone APK) |
| :--- | :--- | :--- | :--- |
| **Install** | 1-click from Chrome Web Store | `.exe` (Win) or `.dmg` (Mac) | Direct `.apk` install (Android 8.0+) |
| **Simultaneous accounts** | 1 per Chrome profile | **Unlimited isolated accounts** (`persist:kyara-acc-*`) | 1 lightweight default account + **opt-in Multi-Account** (`MULTI_PROFILE`) |
| **Background / Overnight** | Subject to Chrome tab sleep | **Anti-Sleep** + `backgroundThrottling: false` + System Tray | **Foreground Service** (`dataSync`) with battery-safe Eco Mode & wake-bursts |
| **Control interface** | Side panel + Cockpit + in-page HUD | Account list, one settings page per theme, embedded Kyara site with a **Tools** panel + Mini-Mode (`⌘M`/`Ctrl+M`) | Native Obsidian Compose shell + live **Cockpit** + interactive **Kyara** browser |
| **Interactive Drop Preview** | Trophy drawer | **Frameless 3D Foil Showcase** + live Toast + optional sound chime | Native Trophy grid + fullscreen floating card preview + local rare drop alerts |
| **Multi-account synergy** | None | **Shared Market Cache**, **Anti-Self-Undercut**, **1-for-1 Trade Matcher** | Isolated per-account storage & config |
| **Discord `#drop` alerts** | Desktop focus | **Direct Webhook / `#drop` Community Relay** + custom template | **Direct Webhook / `#drop` Community Relay** + custom template |
| **Config Migration** | 1-click **Copy Config JSON** | 1-click **Import Config** | **Import / Export JSON** compatible with Chrome & Desktop |
| **Auto-Updates** | Automatic via Chrome Web Store | **Built-in animated auto-updater** (SHA-512 verified) | **Built-in 1-tap APK downloader & installer** |

---

## Highlights by Edition

### KyaraPal (macOS & Windows)
- **True Isolated Multi-Account Engine**: unlimited accounts with separate cookies, storage, presets (*Prudent*, *Complete*, *Simulation*), and **Silent / Hybrid / Manual** modes per account.
- **Exclusive Cross-Account Synergy**: **Shared Market Cache** (cuts duplicate scans & prevents `429`), **Anti-Self-Undercutting**, and **Cross-Account Trade Matcher** (`1-for-1` mutual swaps with `/echanges` quick links).
- **24h Economy & Native UX**: 24-hour revenue analytics tab, frameless 3D holographic **Card Foil Preview**, clickable live drop toasts, `⌘K`/`Ctrl+K` Command Palette, Always-on-Top **Mini-Mode**, Menu Bar / Tray controls, and built-in auto-updates.

### KyaraPal Mobile (Android 8.0+ APK)
- **Full Autonomy with No PC Needed**: bundles the complete KyaraPal engine & full React **Cockpit** inside a native Obsidian Vault Jetpack Compose app.
- **Battery-Conscious Background Farming**: uses 1 lightweight account by default with **Eco Mode** (idle WebViews freeze & pause GPU automatically, waking only for scheduled sync bursts). Adding a 2nd+ isolated account prompts a clear battery warning before creating a separate WebView profile (`WebViewCompat.setProfile`).
- **Native Drops, Discord & Self-Updates**: high-priority local Android alerts on Mythic/Legendary drops, full **Discord `#drop` Webhook / Community Relay** support with duplicate filtering, and **1-tap in-app APK updates** directly from GitHub Releases.

### Chrome Extension (Manifest V3)
- **Featherweight (~500 KB)**: installs in 5 seconds, adds a native Chrome side panel, full-screen cockpit, and subtle in-page HUD on `kyara.games`, plus 1-click JSON config export to Desktop or Mobile.

---

## Core Engine Capabilities (All Platforms)

- **Automated Duplicate Selling**: per-rarity filters (**`C · U · R · E · L · M`**), 4 selling rhythms (*Adaptive*, *Fast*, *Normal*, *Patient*), live 20-listing median anti-crash protection, and stale listing repricing.
- **Smart Recycling & Turbo Liquidity**: always preserves configured `keepCopies` and pinned favorites while recycling zero-margin excess duplicates.
- **Market Radar, Conservative Flips & Renaissance**: bearish-adjusted flip valuation, configurable auto-buy for **Flips**, **Missing Cards**, **Wishlist (max budget)**, and **Renaissance Focus**, always honoring your minimum Chakra reserve.
- **Boosters & Pity Sniper (0 ◆ Guardrail)**: never spends Chakra on paid packs — opens free packs and Daily Pack only, prioritizing golden packs and imminent **Mythic Pity (`≥ 240/250`)**.
- **Auto Game Room & Missions**: claims completed missions and automates daily mini-games within safe caps.
- **Persistent Journal & CSV Export**: stores up to **500 activity events** plus a dedicated **500-item Auto-Buy History** with 1-click CSV export.
- **Safety Guardrails**: **Simulation Mode (`dryRun`)** blocks all API writes for safe testing; automatic `HTTP 429` rate-limit backoff.

> *Disclaimer: market and profit calculations are estimates based on recent and live listings; no future earnings are guaranteed. Validate new strategies in Simulation mode first.*

---

## Quick Installation

### 1. Android APK
1. Download the latest signed `.apk` from [**KyaraPal Mobile (Latest)**](https://github.com/coco64140/KyaraPal/releases/tag/mobile-latest).
2. Open the `.apk` on Android and allow installation when prompted.
3. Open **Kyara**, log in to your account once, configure your modules in **Cockpit**, and enable the pilot. *(Future updates download & install in 1 tap directly inside the app.)*

### 2. Desktop App (macOS & Windows)
1. Download your OS installer from [**KyaraPal (Latest)**](https://github.com/coco64140/KyaraPal/releases/tag/desktop-latest):
   - **Windows (64-bit)**: `KyaraPal-*-win-x64.exe`
   - **Mac Apple Silicon (M1–M4)**: `KyaraPal-*-mac-arm64.dmg`
   - **Mac Intel**: `KyaraPal-*-mac-x64.dmg`
2. On **macOS**, drag **KyaraPal.app** into `/Applications` (first launch: *System Settings → Privacy & Security → "Open Anyway"*).

### 3. Chrome Extension
- Download `KyaraPal-extension-*.zip` from [Extension Releases](https://github.com/coco64140/KyaraPal/releases/tag/extension-v2.8.25), extract it and load the `KyaraPal-extension` folder unpacked via `chrome://extensions`. Chromebook guide (FR): [docs/Installation-Chromebook.pdf](docs/Installation-Chromebook.pdf).

---

## Development

Node 22/24 recommended for extension & Desktop; JDK 17 + Android SDK 35 for Mobile.

```bash
# 1. Chrome Extension (root)
npm ci && npm run check && npm test && npm run build

# 2. Desktop App
cd desktop
npm ci && npm run check && npm test && npm run build

# 3. Android APK (syncs root dist/ automatically)
node mobile/scripts/sync-extension.mjs
cd mobile && ./gradlew testDebugUnitTest assembleDebug
```

For local extension development in Chrome 116+: open `chrome://extensions`, enable **Developer mode**, and click **Load unpacked** → `dist/`. For standalone UI preview: `node scripts/build-preview.mjs`.

## Releases & CI/CD

- **Extension (`v*`)**: CI checks/tests, packages `kyara-manager-cws.zip`, publishes GitHub Release, and uploads to the Chrome Web Store.
- **Desktop (`desktop-v*`)**: builds macOS (`arm64` / `x64`) & Windows (`x64`) installers and updates rolling `desktop-latest` for auto-updates.
- **Mobile (`mobile-v*`)**: `./gradlew testDebugUnitTest assembleRelease` on the PC that holds the signing key, then publish the APK to `mobile-vX.Y.Z` and the rolling `mobile-latest`, which the in-app updater reads. The workflow only publishes by hand, and only once the `ANDROID_KEYSTORE_*` secrets hold that same key.
- Technical reliability notes (FR): [docs/RELIABILITY.md](docs/RELIABILITY.md).

## Architecture

- `src/background/`, `src/content/`, `src/lib/analytics/`, `src/sidepanel/`: core Chrome MV3 automation engine and React UI shared across all 3 platforms.
- `desktop/src/`: Electron multi-account coordinator, Shared Market Hub, Discord notifier, OS auto-updater, and Obsidian Desktop UI.
- `mobile/`: Native Kotlin Android host showing the Desktop screens, isolated `MULTI_PROFILE` WebView pool, Chrome bridge, Foreground Service, and APK self-updater.
- `discord-relay/`: optional free Cloudflare Worker relay for community `#drop` channels ([`discord-relay/README.md`](discord-relay/README.md)).
- `tests/`, `desktop/tests/`, `mobile/app/src/test/`: Vitest and JUnit4 test suites.

## Project

[Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Privacy](PRIVACY.md) · [MIT License](LICENSE)

---

KyaraPal is based on [Kyara Manager](https://github.com/H1B0B0/kyara-manager) by H1B0B0 and contributors, under the MIT License.
