import type { RenaissanceSummary, WishlistItem } from '../../../src/types/kyara';
import type { AccountSnapshot, CatalogCard, CatalogPayload, DesktopConfig, DesktopConfigPatch, DesktopStatePayload } from '../shared/types';

const PREVIEW_CATALOG: CatalogCard[] = [
  { id: 101, name: 'Satoru Gojo', series: 'Jujutsu Kaisen', rarity: 'M', image: 'https://s4.anilist.co/file/anilistcdn/character/large/b127691-9zqh1xpIubn7.png' },
  { id: 102, name: 'Yuji Itadori', series: 'Jujutsu Kaisen', rarity: 'L' },
  { id: 103, name: 'Megumi Fushiguro', series: 'Jujutsu Kaisen', rarity: 'E' },
  { id: 104, name: 'Nobara Kugisaki', series: 'Jujutsu Kaisen', rarity: 'R' },
  { id: 201, name: 'Eren Yeager', series: 'Attack on Titan', rarity: 'M' },
  { id: 202, name: 'Mikasa Ackerman', series: 'Attack on Titan', rarity: 'L' },
  { id: 203, name: 'Levi Ackerman', series: 'Attack on Titan', rarity: 'L' },
  { id: 204, name: 'Armin Arlert', series: 'Attack on Titan', rarity: 'E' },
  { id: 205, name: 'Erwin Smith', series: 'Attack on Titan', rarity: 'R' },
  { id: 206, name: 'Hange Zoe', series: 'Attack on Titan', rarity: 'U' },
  { id: 301, name: 'Denji', series: 'Chainsaw Man', rarity: 'L' },
  { id: 302, name: 'Makima', series: 'Chainsaw Man', rarity: 'M' },
  { id: 303, name: 'Power', series: 'Chainsaw Man', rarity: 'E' },
  { id: 304, name: 'Aki Hayakawa', series: 'Chainsaw Man', rarity: 'R' },
  { id: 401, name: 'Monkey D. Luffy', series: 'One Piece', rarity: 'M' },
  { id: 402, name: 'Roronoa Zoro', series: 'One Piece', rarity: 'L' },
  { id: 403, name: 'Nami', series: 'One Piece', rarity: 'E' },
  { id: 404, name: 'Sanji', series: 'One Piece', rarity: 'R' }
];

function makeAccount(
  id: string,
  name: string,
  pseudo: string,
  opts: {
    chakra: number;
    pity: number;
    ownedIds: number[];
    ownedCounts: Record<number, number>;
    dryRun?: boolean;
    market?: boolean;
    needsLogin?: boolean;
    full?: boolean;
  }
): AccountSnapshot {
  const now = Date.now();
  return {
    account: { id, name, mode: 'silent', createdAt: now - 86400000 },
    settings: {
      masterEnabled: !opts.needsLogin && !opts.full,
      autoBoosterEnabled: true,
      autoSellEnabled: true,
      autoGamesEnabled: true,
      autoMarketEnabled: Boolean(opts.market),
      dryRun: Boolean(opts.dryRun)
    },
    dashboard: opts.needsLogin
      ? { authenticated: false, updatedAt: now }
      : {
          authenticated: true,
          updatedAt: now - 45000,
          me: {
            id,
            pseudo,
            chakra: opts.chakra,
            chakraHeld: 420,
            freePacks: opts.full ? 10 : 4,
            freePacksMax: 10,
            nextFreeAt: opts.full ? null : new Date(now + 4 * 60000 + 20_000).toISOString(),
            bonusPacks: 2,
            pity: opts.pity,
            goldenIn: 1,
            boostersOpened: 420 + opts.pity,
            renaissance: 1
          },
          collectionStats: {
            uniqueOwned: opts.ownedIds.length,
            catalogSize: PREVIEW_CATALOG.length,
            completionPct: Math.round((opts.ownedIds.length / PREVIEW_CATALOG.length) * 1000) / 10,
            sellableDuplicatesCount: 8,
            sellableNetTotal: 340
          },
          activeListings: [
            { id: `${id}-1`, characterId: 301, name: 'Denji', rarity: 'L', price: 330, endsAt: new Date(now + 2_400_000).toISOString() },
            { id: `${id}-2`, characterId: 403, name: 'Nami', rarity: 'E', price: 62, endsAt: new Date(now + 45 * 3_600_000).toISOString() },
            ...new Array(4).fill({})
          ],
          duplicates: Object.entries(opts.ownedCounts).map(([cid, qty]) => ({
            characterId: Number(cid),
            spare: Math.max(0, qty - 1)
          })),
          deals: [{}, {}, {}],
          renaissance: {
            overallPct: 68, ready: false, estimatedRemainingCost: 6420, boostersOpened: 860, boostersTarget: 1500, blockingListingsCount: 4,
            byRarity: Object.fromEntries((['C', 'U', 'R', 'E', 'L', 'M'] as const).map((rarity, i) => [rarity, {
              rarity, owned: [1432, 1210, 690, 120, 14, 2][i], target: [1432, 1432, 1432, 505, 70, 10][i],
              remainingForTarget: [0, 222, 742, 385, 56, 8][i], estimatedCostChakra: [0, 888, 4452, 6930, 6720, 4080][i]
            }])) as unknown as RenaissanceSummary['byRarity']
          },
          seriesProgress: [
            { series: 'Attack on Titan', owned: 4, total: 6, missingCount: 2, completionPct: 66.7, estimatedCostToComplete: 260 },
            { series: 'Chainsaw Man', owned: 2, total: 4, missingCount: 2, completionPct: 50, estimatedCostToComplete: 1905 }
          ],
          goalSeries: {
            series: 'Attack on Titan', owned: 4, total: 6, missingCount: 2, completionPct: 66.7, estimatedCostToComplete: 2260,
            missingCards: [
              { characterId: 206, name: 'Hange Zoe', rarity: 'U', estimatedPrice: 6 },
              { characterId: 203, name: 'Levi Ackerman', rarity: 'L', estimatedPrice: 2254 }
            ]
          },
          arcade: {
            balance: 45,
            today: 24,
            dayCap: 60,
            week: 180,
            weekCap: 350
          },
          boosters: {
            all: ['Pack du jour', 'Shonen Legends', 'Mecha Horizon', 'Dark Fantasy', 'Isekai Reborn'].map((packName, i) => ({
              packId: i ? `p-${i}` : 'daily', name: packName, canOpenNow: true, usesFreePacks: i > 0
            }))
          },
          claimableMissions: 2
        },
    bestPulls: opts.needsLogin
      ? []
      : id === 'acc-2'
        ? [
            {
              characterId: 201,
              name: 'Eren Yeager',
              rarity: 'M',
              medianPrice: 2450,
              packName: 'Pack Titans',
              pulledAt: now - 2400000
            },
            {
              characterId: 203,
              name: 'Levi Ackerman',
              rarity: 'L',
              medianPrice: 410,
              packName: 'Pack Titans',
              pulledAt: now - 6100000
            }
          ]
        : [
            {
              characterId: 101,
              name: 'Satoru Gojo',
              rarity: 'M',
              medianPrice: 3650,
              packName: 'Pack Éveil',
              pulledAt: now - 3600000,
              image: 'https://s4.anilist.co/file/anilistcdn/character/large/b127691-9zqh1xpIubn7.png'
            },
            {
              characterId: 302,
              name: 'Makima',
              rarity: 'M',
              medianPrice: 1890,
              packName: 'Pack Chaîne',
              pulledAt: now - 5200000
            },
            {
              characterId: 102,
              name: 'Yuji Itadori',
              rarity: 'L',
              medianPrice: 240,
              packName: 'Pack Éveil',
              pulledAt: now - 7200000
            },
            {
              characterId: 103,
              name: 'Megumi Fushiguro',
              rarity: 'E',
              medianPrice: 68,
              packName: 'Pack Classique',
              pulledAt: now - 14400000
            }
          ],
    journal: opts.needsLogin
      ? []
      : [
          { ts: now - 90000, type: 'open', message: 'Booster « Pack Éveil » ×1 ouvert : 1 nouveau(x) perso(s) (M×1 L×1 E×2)' },
          { ts: now - 140000, type: 'sold', message: 'Carte vendue : Satoru Gojo pour 950 ◆ (net +902 ◆)', details: { characterId: 101, price: 950 } },
          { ts: now - 210000, type: 'recycle', message: 'Recyclage Turbo groupé terminé : 9 carte(s) recyclée(s) (+215 ◆ générés)' },
          { ts: now - 280000, type: 'open', message: 'Booster « Pack Classique » ×1 ouvert : 1 nouveau(x) perso(s) (L×1 R×3)' },
          { ts: now - 300000, type: 'buy', message: 'Achat auto : Armin Arlert [E] pour 40 ◆', details: { price: 40 } },
          { ts: now - 320000, type: 'warn', message: 'Échec mise en vente Denji : Trop d\'annonces actives' },
          { ts: now - 360000, type: 'info', message: 'Salle de Jeux : +8 tickets Arcade récupérés automatiquement.' },
          { ts: now - 540000, type: 'info', message: 'Cycle terminé — prochaine vérification dans 2 min.' }
        ],
    cumulativeStats: opts.needsLogin
      ? null
      : {
          chakraFromSales: id === 'acc-1' ? 2840 : 1490,
          chakraFromRecycle: id === 'acc-1' ? 580 : 390,
          cardsSold: id === 'acc-1' ? 29 : 16,
          cardsRecycled: id === 'acc-1' ? 42 : 31,
          boostersOpenedCount: 420 + opts.pity,
          mythicsPulledCount: id === 'acc-1' ? 2 : 1,
          legendariesPulledCount: id === 'acc-1' ? 9 : 5,
          hourlyHistory: Array.from({ length: 18 }, (_, i) => {
            const hourTs = Math.floor((now - (17 - i) * 3_600_000) / 3_600_000) * 3_600_000;
            const salesChakra = ((i * 53 + (id === 'acc-1' ? 90 : 40)) % 220) + (i === 15 ? 420 : 0);
            const recycleChakra = ((i * 29 + 15) % 85) + 10;
            return { hourTs, salesChakra, recycleChakra, totalChakra: salesChakra + recycleChakra };
          })
        },
    deals: id === 'acc-1'
      ? [
          { id: 'd1', characterId: 202, name: 'Mikasa Ackerman', rarity: 'L', paid: 180, target: 279, at: now - 3_600_000, isRisky: true },
          { id: 'd5', characterId: 206, name: 'Historia Reiss', rarity: 'E', paid: 0, target: 92, at: now - 5_400_000, isLone: true },
          { id: 'd2', characterId: 204, name: 'Armin Arlert', rarity: 'E', paid: 40, target: 66, at: now - 90_000_000, soldAt: now - 7_200_000, soldFor: 68 },
          { id: 'd3', characterId: 205, name: 'Erwin Smith', rarity: 'R', paid: 24, target: 35, at: now - 180_000_000, soldAt: now - 86_400_000, soldFor: 22 }
        ]
      : id === 'acc-2'
        ? [{ id: 'd4', characterId: 301, name: 'Denji', rarity: 'L', paid: 210, target: 320, at: now - 10_800_000 }]
        : [],
    approvals: id === 'acc-1'
      ? [
          { kind: 'sell', characterId: 102, name: 'Yuji Itadori', rarity: 'L', qty: 1, amount: 240, at: now - 60_000, status: 'pending' },
          { kind: 'buy', characterId: 203, name: 'Levi Ackerman', rarity: 'L', qty: 1, amount: 2100, target: 2900, at: now - 120_000, status: 'pending' },
          { kind: 'recycle', characterId: 204, name: 'Armin Arlert', rarity: 'E', qty: 2, amount: 24, at: now - 86_400_000, status: 'refused' }
        ]
      : [],
    buySpent: { day: new Date().toDateString(), amount: 320 },
    spent: { total: id === 'acc-1' ? 1240 : 2100, last24h: id === 'acc-1' ? 320 : 0 },
    restUntil: id === 'acc-1' ? { 204: now + 6 * 86_400_000 } : {},
    advent: id === 'acc-2'
      ? { adventId: 'avent-2026', endsAt: now + 864_000_000, notifiedChoiceKey: `avent-2026:${new Date().getDate()}` }
      : { adventId: 'avent-2026', endsAt: now + 864_000_000, nextAt: now + 30_000_000 },
    pinnedCards: [],
    wishlist: [],
    ownedIds: opts.ownedIds,
    ownedCounts: opts.ownedCounts,
    url: 'https://kyara.games/',
    loading: false,
    busy: false,
    gamesTabOpen: false,
    needsLogin: Boolean(opts.needsLogin),
    lastError: null,
    pilotIssue: opts.market ? { since: now - 25 * 60_000, message: 'Kyara est injoignable. Vérifie ta connexion internet.', isDown: true } : null
  };
}

/** Installs an in-browser preview shim for ?preview=onboarding|single|multi when running Vite dev outside Electron. */
export function installDevPreviewIfNeeded(): void {
  if (typeof window === 'undefined' || (window as Partial<Window>).kyaraDesktop) return;
  const params = new URLSearchParams(window.location.search);
  const mode = params.get('preview') || 'multi';

  const accounts: AccountSnapshot[] =
    mode === 'onboarding'
      ? [makeAccount('acc-1', 'Compte 1', '', { chakra: 0, pity: 0, ownedIds: [], ownedCounts: {}, needsLogin: true })]
      : mode === 'single'
        ? [
            makeAccount('acc-1', 'Compte Principal', 'Etienne', {
              chakra: 1480,
              pity: 234,
              ownedIds: [101, 102, 103, 201, 202, 204, 205, 301, 303, 401],
              ownedCounts: { 102: 3, 204: 2 }
            })
          ]
        : [
            makeAccount('acc-1', 'Main Account', 'Etienne', {
              chakra: 1480,
              pity: 242,
              ownedIds: [101, 102, 103, 201, 202, 204, 205, 301, 303, 401],
              ownedCounts: { 102: 3, 204: 2 }
            }),
            makeAccount('acc-2', 'Smurf Farm', 'EtienneAlt', {
              chakra: 640,
              pity: 112,
              ownedIds: [104, 203, 301, 302, 402],
              ownedCounts: { 104: 2, 301: 2 },
              market: true
            }),
            makeAccount('acc-3', 'Compte 3', 'Reserve', { chakra: 210, pity: 40, ownedIds: [104], ownedCounts: {}, full: true }),
            makeAccount('acc-4', 'Compte 4', '', { chakra: 0, pity: 0, ownedIds: [], ownedCounts: {}, needsLogin: true })
          ];

  const state: DesktopStatePayload = {
    appVersion: '1.2.0-preview',
    miniMode: mode === 'mini',
    accounts,
    config: {
      preventSleep: true,
      minimizeToTray: true,
      autoInstallUpdates: true,
      launchAtLogin: false,
      selectedAccountId: accounts[0]?.account.id || null,
      autoTrade: {
        enabled: true,
        allowGifts: true,
        rarities: ['C', 'U', 'R', 'E', 'L', 'M'],
        safeGiftLimit48h: 2800,
        minCounterChakra: 1,
        maxTradesPerCycle: 6
      }
    },
    updater: { status: 'idle', currentVersion: '1.2.0-preview' },
    sharedHub: { hits: 148, misses: 19, entries: 82, sisterListingsTracked: 9, selfUndercutPrevented: 4 },
    telegram: { state: 'off', botName: null, link: null, qrSvg: null, error: null },
    autoTradeStatus: {
      running: false,
      lastRunAt: Date.now() - 120000,
      lastMessage: 'Prêt : 1 échange 1-pour-1 et 2 dons ciblés (1 ◆) disponibles.',
      quotaUsed48h: 420,
      quotaLimit48h: 2800,
      pendingSwaps: 1,
      pendingGifts: 2,
      deferredByQuota: 0,
      completedTotal: 3
    }
  };

  const listeners = new Set<(p: DesktopStatePayload) => void>();
  const emit = () => listeners.forEach((fn) => fn(structuredClone(state)));

  window.kyaraDesktop = {
    getState: async () => structuredClone(state),
    getCatalog: async (): Promise<CatalogPayload> => ({ updatedAt: Date.now(), items: PREVIEW_CATALOG }),
    runAutoTrades: async () => {
      state.autoTradeStatus = {
        ...state.autoTradeStatus!,
        lastRunAt: Date.now(),
        lastMessage: '2 échange(s) exécuté(s) avec succès.'
      };
      emit();
      return state.autoTradeStatus;
    },
    sendChakra: async (fromId, toId, amount) => {
      const chakraOf = (id: string) => state.accounts.find((a) => a.account.id === id)?.dashboard?.me;
      const [from, to] = [chakraOf(fromId), chakraOf(toId)];
      if (from) from.chakra = Number(from.chakra) - amount + 1;
      if (to) to.chakra = Number(to.chakra) + amount - 1;
      emit();
      return { ok: true };
    },
    createAccount: async (name: string) => ({ id: 'acc-new', name, mode: 'hybrid', createdAt: Date.now() }),
    updateAccount: async (id, patch) => {
      const target = state.accounts.find((a) => a.account.id === id);
      if (target) { target.account = { ...target.account, ...patch }; emit(); }
      return target?.account ?? null;
    },
    deleteAccount: async () => true,
    selectAccount: async (id: string) => { state.config.selectedAccountId = id; emit(); },
    updateConfig: async (patch: DesktopConfigPatch) => {
      // Shallow merge is enough for the preview; the main process normalizes nested configs.
      state.config = { ...state.config, ...patch } as DesktopConfig;
      emit();
      return state.config;
    },
    patchAccountSettings: async (accountId: string, patch: Record<string, unknown>) => {
      const target = state.accounts.find((a) => a.account.id === accountId);
      if (target) { target.settings = { ...target.settings, ...patch }; emit(); }
    },
    sendAccountCommand: async (id: string, command: Record<string, unknown>) => {
      if (command.type === 'km:cmd:card-prices') {
        const ids = command.characterIds as number[];
        return { ok: true, prices: Object.fromEntries(ids.map((c) => [c, { median: (c % 100) * 15, lowest: (c % 100) * 14, sales7d: c % 5 === 0 ? 0 : 9, recycle: 15 }])) };
      }
      const cid = Number(command.characterId);
      state.accounts = state.accounts.map((a) => {
        if (a.account.id !== id) return a;
        if (command.type === 'km:cmd:toggle-pin') return { ...a, pinnedCards: a.pinnedCards.includes(cid) ? a.pinnedCards.filter((x) => x !== cid) : [...a.pinnedCards, cid] };
        if (command.type === 'km:cmd:wishlist-add') return { ...a, wishlist: [...a.wishlist, command as Partial<WishlistItem>] };
        if (command.type === 'km:cmd:wishlist-remove') return { ...a, wishlist: a.wishlist.filter((w) => w.characterId !== cid) };
        return a;
      });
      emit();
      return { ok: true };
    },
    navigateAccount: async () => {},
    reloadAccount: async () => {},
    pauseAllAccounts: async () => { state.accounts.forEach((a) => { a.settings.masterEnabled = false; }); emit(); },
    resumeAllAccounts: async () => { state.accounts.forEach((a) => { a.settings.masterEnabled = true; }); emit(); },
    setViewportBounds: async () => {},
    setCockpitDrawer: async () => {},
    checkUpdates: async () => state.updater,
    installUpdateNow: async () => false,
    openExternal: async () => {},
    testDiscordWebhook: async () => ({ ok: true, message: 'Test OK (preview)' }),
    connectTelegram: async () => {
      state.telegram = { state: 'linked', botName: 'apercu_bot', link: null, qrSvg: null, error: null };
      emit();
      return { ok: true, message: '' };
    },
    disconnectTelegram: async () => {
      state.telegram = { state: 'off', botName: null, link: null, qrSvg: null, error: null };
      emit();
    },
    setMiniMode: async (enabled: boolean) => { state.miniMode = Boolean(enabled); emit(); return Boolean(state.miniMode); },
    importExtensionConfig: async () => ({ ok: true, message: 'Importé en preview.' }),
    exportBackup: async () => ({ ok: false, message: 'Indisponible en preview.' }),
    importBackup: async () => ({ ok: false, message: 'Indisponible en preview.' }),
    getPriceHistory: async (characterId: number) => ({
      available: true,
      points: Array.from({ length: 60 }, (_, i) => ({
        at: Date.now() - (60 - i) * 43_200_000,
        median7d: Math.round(300 + characterId / 10 + Math.sin(i / 7) * 40 + i),
        lowestFixed: i % 9 === 4 ? null : Math.round(270 + Math.sin(i / 3) * 45 + i),
        sales7d: 12
      })),
      alert: null
    }),
    setPriceAlert: async () => null,
    buildMobileTransferQr: async () => ({
      ok: true,
      chunks: ['KM-SYNC1:preview'],
      qrSvgs: ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#fff"/><rect x="16" y="16" width="32" height="32" fill="#0b0a0f"/><rect x="72" y="16" width="32" height="32" fill="#0b0a0f"/><rect x="16" y="72" width="32" height="32" fill="#0b0a0f"/></svg>'],
      code: 'KM-SYNC1:preview',
      summary: { accounts: state.accounts.length, pinned: 2, wishlist: 3, includesDiscord: true, bytes: 42 }
    }),
    onStateChanged: (cb: (p: DesktopStatePayload) => void) => { listeners.add(cb); return () => listeners.delete(cb); },
    onUpdaterChanged: () => () => {}
  };
}
