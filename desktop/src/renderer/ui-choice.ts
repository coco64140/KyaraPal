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
