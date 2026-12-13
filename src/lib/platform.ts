/** KyaraPal Desktop already shows the pilot and its tools around the site. */
export const isDesktopApp = (): boolean => chrome.runtime?.id === 'kyara-manager-desktop';
