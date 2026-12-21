/** Which interface the player sees. Both show the same accounts, settings and actions. */
export type UiChoice = 'classic' | 'new';

const KEY = 'kyarapal-ui';

/** Null until the player has chosen, so the new interface can be offered once. */
export function storedUi(): UiChoice | null {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'classic' || value === 'new' ? value : null;
  } catch {
    return null;
  }
}

export function saveUi(choice: UiChoice): void {
  try {
    localStorage.setItem(KEY, choice);
  } catch { /* kept for this session only */ }
  document.documentElement.dataset.ui = choice;
}

/** How the home screen of the new interface is laid out. Everything else stays the same. */
export type HomeStyle = 'vitrine' | 'calme' | 'widgets' | 'epure';

export const HOME_STYLES: Array<[HomeStyle, string]> = [['vitrine', 'Vitrine'], ['calme', 'Calme'], ['widgets', 'Widgets'], ['epure', 'Épuré']];

const HOME_KEY = 'kyarapal-home-style';

export function storedHomeStyle(): HomeStyle {
  try {
    const value = localStorage.getItem(HOME_KEY);
    return HOME_STYLES.some(([id]) => id === value) ? value as HomeStyle : 'vitrine';
  } catch {
    return 'vitrine';
  }
}

export function saveHomeStyle(style: HomeStyle): void {
  try {
    localStorage.setItem(HOME_KEY, style);
  } catch { /* kept for this session only */ }
}
