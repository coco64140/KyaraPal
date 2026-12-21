🌐 [English](README.md) · [Français](README.fr.md) · **Español**

![KyaraPal en PC, Mac y Android](promo/kyarapal-social-1280x640.png)

# KyaraPal

**La suite open-source completa para [kyara.games](https://kyara.games)** — disponible como **Extensión de Chrome**, **Aplicación Desktop (Windows y macOS)** y **APK Android independiente**, todas impulsadas por el mismo motor con protección estricta de **0 ◆ de gasto**.

[![Desktop App macOS & Windows](https://img.shields.io/badge/App_Desktop-Windows_%26_macOS-7C3AED?style=for-the-badge&logo=electron&logoColor=white)](https://github.com/coco64140/KyaraPal/releases/tag/desktop-latest)
[![Android APK](https://img.shields.io/badge/Android_APK-Descargar_M%C3%B3vil-22C55E?style=for-the-badge&logo=android&logoColor=white)](https://github.com/coco64140/KyaraPal/releases/tag/mobile-latest)
[![Chrome Web Store](https://img.shields.io/badge/Extensi%C3%B3n_Chrome-Chrome_Web_Store-4285F4?style=for-the-badge&logo=googlechrome&logoColor=white)](https://github.com/coco64140/KyaraPal/releases/latest)

[![MIT License](https://img.shields.io/badge/Licencia-MIT-22C55E?style=flat-square)](LICENSE)
[![Extension Release](https://img.shields.io/github/v/release/coco64140/KyaraPal?label=Extension&style=flat-square)](https://github.com/coco64140/KyaraPal/releases/latest)
[![Desktop Release](https://img.shields.io/github/v/release/coco64140/KyaraPal?filter=desktop-v*&label=Desktop%20App&style=flat-square)](https://github.com/coco64140/KyaraPal/releases/tag/desktop-latest)
[![Android Release](https://img.shields.io/github/v/release/coco64140/KyaraPal?filter=mobile-v*&label=Android%20APK&style=flat-square)](https://github.com/coco64140/KyaraPal/releases/tag/mobile-latest)

---

## Un motor, tres plataformas

| Plataforma | Ideal para | Descarga |
| :--- | :--- | :--- |
| **App Desktop** *(Windows & macOS)* | Farmeo 24/7 multicuenta, caché compartida, emparejador de intercambios 1 a 1, Economía 24h y Mini-Modo | [**Descargar Desktop (`.exe` / `.dmg`)**](https://github.com/coco64140/KyaraPal/releases/tag/desktop-latest) |
| **App Android** *(APK independiente)* | Farmear desde el móvil sin PC, modo Eco de batería, alertas Discord `#drop` y actualización APK en 1 toque | [**Descargar APK Android (`.apk`)**](https://github.com/coco64140/KyaraPal/releases/tag/mobile-latest) |
| **Extensión Chrome** *(MV3)* | Instalación ligera (~500 KB) en Chrome / Brave / Edge / Arc para 1 cuenta activa | [**Chrome Web Store**](https://github.com/coco64140/KyaraPal/releases/latest) · [**ZIP**](https://github.com/coco64140/KyaraPal/releases/latest) |

---

## Comparativa de las 3 ediciones

| Función | Extensión Chrome (MV3) | App Desktop (Windows & macOS) | App Android (APK) |
| :--- | :--- | :--- | :--- |
| **Instalación** | 1 clic en Chrome Web Store | Instalador `.exe` (Win) o `.dmg` (Mac) | APK directo (Android 8.0+) |
| **Cuentas simultáneas** | 1 por perfil | **Ilimitadas y aisladas** | 1 ligera por defecto + **Multicuenta opcional** (`MULTI_PROFILE`) |
| **Segundo plano** | Chrome puede suspender pestañas | **Anti-suspensión OS** + Tray | **Servicio en primer plano** (`dataSync`) con modo Eco y pausa de GPU |
| **Control** | Panel lateral + Cockpit + HUD | **Silencioso**, **Híbrido**, **Manual** + Mini-Modo | Interfaz nativa Compose + **Cockpit** completo + navegador **Kyara** |
| **Sinergia multicuenta** | No | **Caché compartida**, **Anti auto-undercut**, **Intercambios 1 a 1** | Sesiones y ajustes aislados por cuenta |
| **Discord `#drop`** | Enfoque Desktop | **Webhook / Relay `#drop`** + embeds | **Webhook / Relay `#drop`** + alertas locales Android |
| **Actualizaciones** | Vía Chrome Web Store | **Auto-updater integrado** | **Descarga e instalación APK en 1 toque** |

---

## Desarrollo

```bash
# Extensión Chrome
npm ci && npm run check && npm test && npm run build

# App Desktop
cd desktop && npm ci && npm run check && npm test && npm run build

# APK Android
node mobile/scripts/sync-extension.mjs
cd mobile && ./gradlew testDebugUnitTest assembleDebug
```

[Changelog](CHANGELOG.md) · [Contribuir](CONTRIBUTING.md) · [Privacidad](PRIVACY.md) · [Licencia MIT](LICENSE)

---

KyaraPal se basa en [Kyara Manager](https://github.com/H1B0B0/kyara-manager) de H1B0B0 y colaboradores, bajo licencia MIT.
