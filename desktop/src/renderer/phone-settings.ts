import type { DesktopConfig, PhoneConfig } from '../shared/types';

type SwitchKey = { [K in keyof PhoneConfig]: PhoneConfig[K] extends boolean ? K : never }[keyof PhoneConfig];

const SWITCHES: Array<[SwitchKey, string, string]> = [
  ['backgroundServiceEnabled', 'Jouer en arrière-plan', "Le pilote continue quand l'appli est fermée ou l'écran éteint."],
  ['batteryEcoMode', 'Économiser la batterie', 'Le pilote passe moins souvent et laisse les mini-jeux quand le téléphone est en veille.'],
  ['keepWakeLock', 'Garder le téléphone réveillé', 'Il travaille plus longtemps à chaque passage. Sans effet en économie de batterie.'],
  ['localDropAlerts', 'Notifier les tirages rares', 'Mythiques et Légendaires tirées par le pilote.'],
  ['localMarketAlerts', 'Notifier les ventes et les achats', 'À chaque vente, achat ou échange.'],
  ['quickJsEngine', 'Même moteur que sur PC en arrière-plan (essai)', "Remplace le moteur simplifié du téléphone quand l'appli est fermée."]
];

/** What replaces the PC switches in the Android app: [label, hint, on, toggle]. */
export const phoneSwitches = ({ phone }: DesktopConfig): Array<[string, string, boolean, (next: boolean) => void]> =>
  phone ? SWITCHES.map(([key, label, hint]) => [label, hint, phone[key], (next) => void window.kyaraDesktop.updateConfig({ phone: { ...phone, [key]: next } })]) : [];

/** The phone's own pages and transfers: [label, button, hint, run]. */
export const phoneActions = ({ phone }: DesktopConfig, accountId: string): Array<[string, string, string, () => void]> => {
  const host = window.KyaraPalHost;
  if (!host || !phone) return [];
  return [
    ['Batterie', 'Régler', phone.isBatteryFree ? "Android laisse KyaraPal tourner en arrière-plan." : "Android peut arrêter le pilote : choisis « Sans restriction ».", () => host.openSystemSettings('battery')],
    ["Réglages Android de l'appli", 'Ouvrir', phone.canNotify ? 'Notifications autorisées.' : 'Les notifications sont bloquées : autorise-les ici.', () => host.openSystemSettings('app')],
    ['Transfert depuis le PC', 'Scanner un QR code', 'Copie comptes, réglages, favoris et envies. Sur le PC : Transfert vers le téléphone.', () => host.scanTransfer()],
    ['Copier ma configuration', 'Copier', "Réglages, cartes protégées et envies de ce compte, à coller sur un autre téléphone ou dans l'appli PC.", () => host.copyConfig(accountId)]
  ];
};
