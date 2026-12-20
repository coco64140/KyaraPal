import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Approval } from '../../src/lib/approvals';
import type { MarketDeal } from '../../src/types/kyara';
import type { AccountSnapshot } from '../src/shared/types';
import type { Clip } from '../src/main/opening-film';
import { TelegramRemote } from '../src/main/telegram';
import { atomicWriteJson, safeReadJson } from '../src/main/accounts';

const TOKEN = '123456:unit-fake-token-not-a-real-one';
const OWNER = 42;
let dir: string;
let remote: TelegramRemote;
let approvals: Approval[];
let calls: Array<{ method: string; body: Record<string, any> }>; // oxlint-disable-line no-explicit-any
let updates: Array<Record<string, unknown> & { update_id: number }>;
let fail: (method: string) => { error_code: number; description: string } | null;
const sendCommand = vi.fn<(accountId: string, command: object) => Promise<string | null>>();
let snap: AccountSnapshot;
let hasPicture: boolean;
let film: ((folder: string) => Clip[]) | null;
let patches: object[];
const findBargains = vi.fn<(accountId: string) => Promise<{ rows: MarketDeal[]; scanned: number }>>();
const cardPrices = vi.fn(async (): Promise<Record<number, { median: number | null; lowest: number | null; sales7d: number | null; recycle: number }>> => ({}));
let others: AccountSnapshot[];
let isTrading = false;
const transferChakra = vi.fn(async () => ({ ok: true, cardName: 'Alpha' }));
const goal = {
  name: 'Épsilon Zéro', chakra: 5000, listing: { id: 'L1', price: 3000 }, isOwned: false,
  plan: { characterId: 6, rarity: 'M' as const, marketPrice: 3000, best: 'market' as const, packs: [
    { packId: 'std', name: 'Standard', price: 100, usesFreePacks: false, perPack: 0.002, expectedPacks: 450, expectedCost: 45_000, chanceInBudget: 0.06, packsInBudget: 30 }
  ] }
};
const readGoal = vi.fn(async () => goal);
const runGoal = vi.fn(async () => ({ isFound: true, spent: 3000, opened: 0 }));
let known: Record<number, { median: number; lowest: number } | null>;
const quoteSale = vi.fn(async () => ({ quick: 450, best: 500, median: 480, lowest: 470 }));
const pauseAll = vi.fn();
const resumeAll = vi.fn();

const ask = (patch: Partial<Approval> = {}): Approval =>
  ({ kind: 'sell', characterId: 5, name: 'Epsilon', rarity: 'E', qty: 1, amount: 480, at: Date.now(), status: 'pending', ...patch });
const make = () => new TelegramRemote({
  readSaved: () => safeReadJson(path.join(dir, 'telegram.json'), {}),
  writeSaved: (data) => atomicWriteJson(path.join(dir, 'telegram.json'), data),
  removeSaved: () => fs.rmSync(path.join(dir, 'telegram.json'), { force: true }),
  readClip: async (file) => new Uint8Array(await fs.promises.readFile(file)),
  dropClipFolder: (file) => fs.rmSync(path.dirname(file), { recursive: true, force: true }),
  encrypt: (t) => Buffer.from(t).toString('base64'),
  decrypt: (t) => Buffer.from(t, 'base64').toString(),
  fetchImpl: async (url, init) => {
    const method = url.split('/').pop()!;
    const body = init.body instanceof FormData
      ? Object.fromEntries([...init.body].map(([k, v]) => [k, typeof v === 'string' ? (/^[{[\d]/.test(v) ? JSON.parse(v) : v) : v]))
      : JSON.parse(String(init.body));
    const error = fail(method);
    if (error) return Response.json({ ok: false, ...error });
    if (method === 'getUpdates') {
      await new Promise((r) => setTimeout(r, 5));
      return Response.json({ ok: true, result: updates.filter((u) => u.update_id >= body.offset) });
    }
    calls.push({ method, body });
    return Response.json({ ok: true, result: method === 'getMe' ? { username: 'unit_bot' } : { message_id: calls.length } });
  },
  getAccounts: () => [{ ...snap, approvals }, ...others],
  getCatalog: () => [
    { id: 5, name: 'Epsilon', series: 'Saga', rarity: 'E' },
    { id: 6, name: 'Épsilon Zéro', series: 'Saga', rarity: 'M' },
    { id: 7, name: 'Alpha', series: 'Saga', rarity: 'C' }
  ],
  getPrice: (id) => (id in known ? known[id] : { median: 480, lowest: 520 }),
  drawCard: async (_id, step) => (step === 0 || hasPicture ? new Uint8Array([step]) : null),
  filmOpening: async (_account, _card, id) => film?.(path.join(dir, id)) ?? null,
  patchSettings: (id, patch) => { patches.push(patch); Object.assign([snap, ...others].find((a) => a.account.id === id)!.settings, patch); },
  isAutoTradeOn: () => isTrading, setAutoTrade: (isOn) => { isTrading = isOn; },
  cardGoal: { read: readGoal, run: runGoal },
  chakraTransfer: { quotaLeft: () => 2800, cardFor: () => ({ id: 7, name: 'Alpha', series: 'Saga', rarity: 'C' }), send: transferChakra },
  findBargains, quoteSale, cardPrices, sendCommand, pauseAll, resumeAll, onStatus: () => {}, sendGapMs: 0
});
const push = (update: Record<string, unknown>) => { updates.push({ update_id: updates.length + 1, ...update }); };
const say = (text: string, id = OWNER, ageSec = 0) => push({ message: { date: Date.now() / 1_000 - ageSec, text, chat: { id, type: 'private' } } });
const press = (data: string, id = OWNER) => push({ callback_query: { id: 'q', from: { id }, data, message: { message_id: 99 } } });
const texts = (method: string) => calls.filter((c) => c.method === method).map((c) => String(c.body.text ?? c.body.caption ?? c.body.media?.caption));
const lastEdit = () => calls.filter((c) => c.method === 'editMessageText').at(-1)!.body;
const button = (label: string): string => calls.flatMap((c) => c.body.reply_markup?.inline_keyboard?.flat() ?? [])
  .filter((b: { text: string }) => b.text === label).at(-1).callback_data;
const pair = async () => {
  expect((await remote.connect(TOKEN)).ok).toBe(true);
  say(`/start ${remote.getStatus().link!.split('start=')[1]}`);
  await vi.waitFor(() => expect(remote.getStatus().state).toBe('linked'));
};

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'km-telegram-'));
  approvals = [];
  calls = [];
  updates = [];
  patches = [];
  known = {};
  others = [];
  isTrading = false;
  transferChakra.mockClear();
  fail = () => null;
  hasPicture = false;
  film = null;
  vi.clearAllMocks();
  sendCommand.mockResolvedValue(null);
  snap = {
    account: { id: 'a', name: 'Principal', mode: 'silent' }, settings: { masterEnabled: true }, needsLogin: false,
    bestPulls: [], pinnedCards: [], wishlist: [], ownedIds: [5], ownedCounts: { 5: 2 },
    dashboard: { duplicates: [{ characterId: 5, spare: 1 }], activeListings: [] }
  } as unknown as AccountSnapshot;
  remote = make();
});
afterEach(() => {
  remote.dispose();
  fs.rmSync(dir, { recursive: true, force: true });
});

it('only obeys the player who opened the pairing link', async () => {
  expect((await remote.connect('bonjour')).ok).toBe(false);
  await remote.connect(TOKEN);
  say('/start', 666);
  say('/start devine', 666);
  say('/pause', 666);
  await vi.waitFor(() => expect(updates).toHaveLength(3));
  await new Promise((r) => setTimeout(r, 30));
  expect(remote.getStatus().state).toBe('pairing');

  say(`/start ${remote.getStatus().link!.split('start=')[1]}`);
  await vi.waitFor(() => expect(remote.getStatus().state).toBe('linked'));
  approvals = [ask()];
  await remote.sync();
  press(button('Accepter'), 666);
  say('/pause', 666);
  say('/pause');
  await vi.waitFor(() => expect(pauseAll).toHaveBeenCalled());
  expect(pauseAll).toHaveBeenCalledTimes(1);
  expect(sendCommand).not.toHaveBeenCalled();
  expect(fs.readFileSync(path.join(dir, 'telegram.json'), 'utf8')).not.toContain(TOKEN);
});

it('asks once per request, even after a restart, and takes the answer', async () => {
  await pair();
  approvals = [ask()];
  await vi.waitFor(() => expect(texts('sendMessage').filter((t) => t.includes('Epsilon'))).toHaveLength(1));
  remote.dispose();
  updates = [];
  remote = make();
  await remote.start();
  await remote.sync();
  expect(texts('sendMessage').filter((t) => t.includes('Epsilon'))).toHaveLength(1);

  press(button('Accepter'));
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toContain('Accepté.'));
  expect(sendCommand).toHaveBeenCalledExactlyOnceWith('a', { type: 'km:cmd:decide-approval', kind: 'sell', characterId: 5, amount: 480, decision: 'accept' });
});

it('never accepts an amount the player did not see', async () => {
  await pair();
  approvals = [ask({ kind: 'buy', amount: 150 })];
  await remote.sync();
  await vi.waitFor(() => expect(texts('sendMessage').some((t) => t.startsWith('Acheter'))).toBe(true));
  const seen = button('Accepter');
  approvals = [ask({ kind: 'buy', amount: 900 })];
  press(seen);
  await vi.waitFor(() => expect(texts('editMessageText').some((t) => t.includes('Pas fait'))).toBe(true));
  expect(sendCommand).not.toHaveBeenCalled();
});

it('shows why an answer failed and lets the player try again', async () => {
  await pair();
  approvals = [ask({ kind: 'buy' })];
  await remote.sync();
  await vi.waitFor(() => expect(texts('sendMessage').some((t) => t.startsWith('Acheter'))).toBe(true));
  sendCommand.mockResolvedValueOnce('Pas assez de chakra.');
  press(button('Accepter'));
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toContain('Pas fait : Pas assez de chakra.'));
  await remote.sync();
  expect(texts('editMessageText').at(-1)).toContain('Pas assez de chakra.');
  press(button('Accepter'));
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toContain('carte achetée'));
});

it('closes the message of a request answered on the PC', async () => {
  await pair();
  approvals = [ask()];
  await vi.waitFor(() => expect(texts('sendMessage').some((t) => t.includes('Epsilon'))).toBe(true));
  approvals = [ask({ status: 'refused' })];
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toContain('Refusé sur le PC.'));
  expect(calls.at(-1)!.body.reply_markup).toEqual({ inline_keyboard: [] });
});

it('ignores a start order that waited while the PC was off', async () => {
  await pair();
  say('/lancer', OWNER, 3_600);
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toContain('injoignable'));
  expect(resumeAll).not.toHaveBeenCalled();
  say('/lancer');
  await vi.waitFor(() => expect(resumeAll).toHaveBeenCalledTimes(1));
  say('/etat');
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toContain('Principal : pilote lancé'));
});

it('reports a revoked key and stops, without showing the key', async () => {
  fail = (method) => (method === 'getUpdates' ? { error_code: 401, description: 'Unauthorized' } : null);
  await remote.connect(TOKEN);
  await vi.waitFor(() => expect(remote.getStatus().error).toContain('refuse cette clé'));
  expect(JSON.stringify(remote.getStatus())).not.toContain(TOKEN);
});

it('/demandes sends the waiting requests again and removes the older messages', async () => {
  await pair();
  say('/demandes');
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toBe('Aucune demande en attente.'));
  approvals = [ask()];
  const requests = () => calls.filter((c) => c.method === 'sendMessage' && c.body.text.startsWith('Vendre'));
  await vi.waitFor(() => expect(requests()).toHaveLength(1));
  say('/demandes');
  await vi.waitFor(() => expect(requests()).toHaveLength(2));
  expect(calls.filter((c) => c.method === 'deleteMessage')).toHaveLength(1);
  press(button('Refuser'));
  await vi.waitFor(() => expect(sendCommand).toHaveBeenCalledWith('a', expect.objectContaining({ decision: 'refuse' })));
});

it('/ventes lists what is on the market and the latest sales', async () => {
  Object.assign(snap.dashboard!, { activeListings: [{ characterId: 5, name: 'Epsilon', price: 480, endsAt: new Date(Date.now() + 5.5 * 3_600_000).toISOString() }] });
  snap.journal = [{ ts: Date.now(), type: 'sold', message: 'Carte vendue : Alpha pour 10 ◆ (net +9 ◆)' }];
  await pair();
  say('/ventes');
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toMatch(/Epsilon : 480\s◆, encore 5 h[^]*Alpha pour 10 ◆/));
});

it('/trading shows the trades and flips a switch once, even after two taps', async () => {
  snap.deals = [
    { id: 'd', characterId: 5, name: 'Epsilon', paid: 100, target: 300, at: Date.now(), isRisky: true },
    { id: 'l', characterId: 7, name: 'Alpha', paid: 0, target: 90, at: Date.now(), isLone: true }
  ];
  await pair();
  say('Trading');
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toMatch(/Trades risqués : éteints\.[^]*Epsilon : rachetée 100\s◆, à vendre à 300\s◆, gain prévu \+179\s◆/));
  expect(texts('sendMessage').at(-1)).toMatch(/Alpha : à vendre à 90\s◆, pas rachetée/);
  press(button('Réglages'));
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toContain("Avant d'allumer"));
  const turnOn = button('Allumer les trades risqués');
  press(turnOn, 666);
  press(turnOn);
  press(turnOn);
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toMatch(/Trades risqués : allumés, 300\s◆ au plus par carte, 25 % de bénéfice minimum/));
  await new Promise((r) => setTimeout(r, 30));
  expect(patches).toEqual([{ tradingEnabled: true }]);
  expect(button('Éteindre les trades risqués')).toBe('x:a:r:0');
  press(button('Retour au trading'));
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toMatch(/Gain prévu aujourd'hui : \+179\s◆ \(minimum de 50\s◆ atteint, objectif 500\s◆\)/));
});

it('/trading finds undervalued cards once it is on, and buys the chosen one only once', async () => {
  const offer = (characterId: number, name: string, over = {}) =>
    ({ listingId: `l${characterId}`, characterId, name, rarity: 'E', buyPrice: 40, refMedian: 100, discountPct: 60, sales7d: 12, targetResalePrice: 90, flipProfit: 41, isMissing: true, ...over }) as MarketDeal;
  findBargains.mockResolvedValue({ rows: [offer(5, 'Epsilon'), offer(7, 'Alpha', { discountPct: 30 })], scanned: 812 });
  await pair();
  say('/trading');
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toContain('Trades risqués : éteints'));
  expect(() => button('Chercher des bonnes affaires')).toThrow();
  press(button('Réglages'));
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toContain("Avant d'allumer"));
  press(button('Allumer les trades risqués'));
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toContain('Trades risqués : allumés'));
  press(button('Retour au trading'));
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toContain('Trades risqués : allumés.'));
  expect(lastEdit().reply_markup.inline_keyboard[0][0].text).toBe('Chercher des bonnes affaires');

  const search = button('Chercher des bonnes affaires');
  press(search);
  press(search);
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toMatch(/Seulement 1\soffre à moitié prix sur 812\sannonces lues[^]*1\. Epsilon, Épique\n40\s◆ au lieu de 100\s◆ \(-60 %\)[^]*2\. Alpha/));
  const pick = lastEdit().reply_markup.inline_keyboard[0][0].callback_data;
  press(pick);
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toMatch(/Acheter Epsilon à 40\s◆ \?[^]*dès que Kyara autorise sa revente/));
  expect(sendCommand).not.toHaveBeenCalled();
  const buy = lastEdit().reply_markup.inline_keyboard[0][1].callback_data;
  press(buy, 666);
  press(buy);
  press(buy);
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toMatch(/^Epsilon achetée à 40\s◆/));
  press(button('Voir les autres offres'));
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toMatch(/:\n\n2\. Alpha/));
  press(pick);
  await new Promise((r) => setTimeout(r, 30));
  expect(sendCommand).toHaveBeenCalledExactlyOnceWith('a', { type: 'km:cmd:invest', listingId: 'l5', characterId: 5, name: 'Epsilon', rarity: 'E', price: 40, target: 90 });

  sendCommand.mockRejectedValueOnce(new Error('Délai dépassé.'));
  press(lastEdit().reply_markup.inline_keyboard[0][0].callback_data);
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toContain('Acheter Alpha'));
  press(lastEdit().reply_markup.inline_keyboard[0][1].callback_data);
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toBe('Achat de Alpha non confirmé : Délai dépassé. Vérifie avec /trading.'));
});

it('tells once when a card chosen here goes on sale, even after a restart or a lower price', async () => {
  const deal = { id: 'd', characterId: 5, name: 'Epsilon', paid: 100, target: 300, at: Date.now(), isInvest: true };
  snap.deals = [deal, { ...deal, id: 'pilot', characterId: 7, name: 'Alpha', isInvest: undefined }];
  Object.assign(snap.dashboard!, { activeListings: [{ characterId: 7, price: 90 }] });
  await pair();
  await remote.sync();
  const told = () => texts('sendMessage').filter((t) => t.includes('est en vente'));
  expect(told()).toEqual([]);
  Object.assign(snap.dashboard!, { activeListings: [{ characterId: 5, price: 300 }] });
  await vi.waitFor(() => expect(told()).toHaveLength(1));
  expect(told()[0]).toMatch(/^Principal : Epsilon est en vente à 300\s◆\.\nAchetée 100\s◆, gain prévu \+179\s◆/);
  remote.dispose();
  updates = [];
  remote = make();
  await remote.start();
  Object.assign(snap.dashboard!, { activeListings: [] });
  await remote.sync();
  Object.assign(snap.dashboard!, { activeListings: [{ characterId: 5, price: 250 }] });
  await remote.sync();
  await new Promise((r) => setTimeout(r, 30));
  expect(told()).toHaveLength(1);
});

it('tells why the search for undervalued cards failed', async () => {
  snap.settings.tradingEnabled = true;
  findBargains.mockRejectedValue(new Error('Le marché est illisible.'));
  await pair();
  press('b:a');
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toBe('Recherche impossible : Le marché est illisible.'));
});

it('/retirer takes a card off the market once, after a confirmation, and protects it first', async () => {
  Object.assign(snap.dashboard!, { activeListings: [{ id: 'l5', characterId: 5, name: 'Epsilon', price: 480 }, { id: 'l7', characterId: 7, name: 'Alpha', price: 90 }] });
  await pair();
  say('Retirer');
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toBe('Quelle carte retirer de la vente ?'));
  const labels = calls.at(-1)!.body.reply_markup.inline_keyboard.flat().map((b: { text: string }) => b.text.replace(/\s/g, ' '));
  expect(labels).toEqual(['Alpha, 90 ◆, seul exemplaire', 'Epsilon, 480 ◆', 'Retour aux ventes']);
  press(calls.at(-1)!.body.reply_markup.inline_keyboard[0][0].callback_data);
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toContain('Retirer Alpha de la vente'));
  expect(sendCommand).not.toHaveBeenCalled();
  const confirm = button('Retirer et protéger');
  press(confirm, 666);
  press(confirm);
  press(confirm);
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toContain("Alpha n'est plus en vente, et elle est protégée"));
  await new Promise((r) => setTimeout(r, 30));
  expect(sendCommand.mock.calls).toEqual([
    ['a', { type: 'km:cmd:toggle-pin', characterId: 7 }],
    ['a', { type: 'km:cmd:cancel-listing', listingId: 'l7', name: 'Alpha' }]
  ]);
});

it('/retirer does nothing for a card sold in the meantime', async () => {
  Object.assign(snap.dashboard!, { activeListings: [{ id: 'l7', characterId: 7, name: 'Alpha', price: 90 }] });
  await pair();
  say('/retirer');
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toBe('Quelle carte retirer de la vente ?'));
  press(calls.at(-1)!.body.reply_markup.inline_keyboard[0][0].callback_data);
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toContain('Retirer Alpha de la vente'));
  Object.assign(snap.dashboard!, { activeListings: [] });
  press(button('Retirer et protéger'));
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toContain("Alpha n'est plus en vente. Renvoie /retirer"));
  expect(sendCommand).not.toHaveBeenCalled();
});

it('finds a card without accents and lists it for sale once, after a confirmation', async () => {
  await pair();
  say('epsilon');
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toBe('Laquelle ?'));
  press(button('Epsilon, Épique'));
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toMatch(/Principal : 2\sexemplaires/));
  press(button('Vendre'));
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toMatch(/^Vendre Epsilon \?\nPrix habituel 480\s◆, la moins chère en vente 470\s◆\.\n\nMeilleur prix : 500\s◆, annonce de 48 h/));
  expect(texts('editMessageText').at(-1)).not.toContain('dernier exemplaire');
  expect(sendCommand).not.toHaveBeenCalled();
  const confirm = button('Meilleur prix, 500 ◆'.replace(/ ◆/, '\u00a0◆'));
  press(confirm);
  press(confirm);
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toContain('est en vente à'));
  await new Promise((r) => setTimeout(r, 30));
  expect(sendCommand).toHaveBeenCalledExactlyOnceWith('a', { type: 'km:cmd:single-sell', characterId: 5, price: 500, durationHours: 48, allowLast: true });
});

it('protects a card, and a second tap does not undo it', async () => {
  await pair();
  sendCommand.mockImplementation(async () => { snap.pinnedCards = [5]; return null; });
  say('/carte epsilon');
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toBe('Laquelle ?'));
  press(button('Epsilon, Épique'));
  await vi.waitFor(() => expect(texts('editMessageText')).toHaveLength(1));
  const protect = lastEdit().reply_markup.inline_keyboard[0][1].callback_data;
  press(protect);
  press(protect);
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toContain('protégée'));
  await new Promise((r) => setTimeout(r, 30));
  expect(sendCommand).toHaveBeenCalledTimes(1);
});

it('tells once about a mythic, a stuck pilot and a login lost for a minute', async () => {
  snap.bestPulls = [{ characterId: 6, name: 'Vieille Mythique', rarity: 'M', pulledAt: Date.now() - 60_000 }];
  await pair();
  await remote.sync();
  const count = (text: string) => [...texts('sendMessage'), ...texts('sendPhoto')].filter((t) => t.includes(text)).length;
  snap.bestPulls = [{ characterId: 6, name: 'Épsilon Zéro', series: 'Saga', rarity: 'M', pulledAt: Date.now() + 1_000 }, ...snap.bestPulls];
  snap.pilotIssue = { since: Date.now(), message: 'La page Kyara ne répond pas.', isDown: true };
  await vi.waitFor(() => expect(count('pilote bloqué')).toBe(1));
  await vi.waitFor(() => expect(count('a tiré une Mythique !')).toBe(1));
  snap.needsLogin = true;
  await remote.sync();
  expect(count('déconnecté')).toBe(0);
  const later = Date.now() + 61_000;
  const clock = vi.spyOn(Date, 'now').mockReturnValue(later);
  try {
    await vi.waitFor(() => expect(count('déconnecté')).toBe(1));
    await remote.sync();
  } finally {
    clock.mockRestore();
  }
  expect([count('déconnecté'), count('pilote bloqué'), count('a tiré une Mythique !'), count('Vieille Mythique')]).toEqual([1, 1, 1, 0]);
});

it('offers a button for each command, and obeys it like the command', async () => {
  await pair();
  await vi.waitFor(() => expect(calls.some((c) => c.method === 'setMyCommands')).toBe(true));
  const { keyboard } = calls.find((c) => c.method === 'sendMessage')!.body.reply_markup;
  const labels = keyboard.flat().map((b: { text: string }) => b.text);
  const commands = calls.find((c) => c.method === 'setMyCommands')!.body.commands;
  expect(labels).toEqual(['Accueil', 'Ventes', 'Trading', 'Chercher']);
  expect(commands.map((c: { command: string }) => c.command)).toContain('pause');
  expect(Object.keys(commands[0])).toEqual(['command', 'description']);
  say('Accueil');
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toContain('Principal : pilote lancé'));
  press(button('Mettre le pilote en pause'));
  await vi.waitFor(() => expect(patches).toEqual([{ masterEnabled: false }]));
  expect(texts('editMessageText').at(-1)).toContain('Principal : pilote en pause');
  say('État');
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toContain('Principal : pilote en pause'));
});

it('sends a mythic face down, and the player turns it over step by step', async () => {
  hasPicture = true;
  await pair();
  const turned = () => calls.filter((c) => c.method === 'editMessageMedia');
  const sides = () => Promise.all(turned().map(async (c) => new Uint8Array(await c.body.photo.arrayBuffer())[0]));
  approvals = [ask({ characterId: 6, name: 'Épsilon Zéro', rarity: 'M' })];
  snap.bestPulls = [{ characterId: 6, name: 'Épsilon Zéro', series: 'Saga', packName: 'Pack Saga', rarity: 'M', medianPrice: 900, pulledAt: Date.now() + 1_000 }];
  await vi.waitFor(() => expect(texts('sendPhoto')).toHaveLength(1));

  const first = button('Retourner la carte');
  fail = (method) => (method === 'editMessageMedia' ? { error_code: 500, description: 'down' } : null);
  press(first);
  await vi.waitFor(() => expect(calls.filter((c) => c.method === 'answerCallbackQuery')).toHaveLength(1));
  await remote.sync();
  fail = () => null;
  press(first);
  press(first);
  await vi.waitFor(() => expect(turned()).toHaveLength(1));
  const second = button('Voir plus net');

  // A restart keeps the card where it was, without sending it again.
  remote.dispose();
  updates = [];
  remote = make();
  await remote.start();
  await remote.sync();
  expect(texts('sendPhoto')).toHaveLength(1);
  press(second);
  await vi.waitFor(() => expect(turned()).toHaveLength(2));
  // Nothing, not even the request about this card, names it before the last turn.
  expect(JSON.stringify(calls)).not.toMatch(/Zéro|Saga/);

  press(button('Révéler'));
  await vi.waitFor(() => expect(texts('editMessageMedia').at(-1)).toMatch(/^Épsilon Zéro\nSaga\nDans Pack Saga\nPrix habituel 900/));
  expect(await sides()).toEqual([1, 2, 3]);
  expect(turned().every((c) => c.body.message_id === turned()[0].body.message_id)).toBe(true);
  const see = button('Voir la carte');
  await vi.waitFor(() => expect(texts('sendPhoto').some((t) => t.includes('Épsilon Zéro, Mythique'))).toBe(true));
  const before = texts('sendPhoto').length;
  press(see);
  await vi.waitFor(() => expect(texts('sendPhoto').length).toBe(before + 1));
});

it('opens the booster of a mythic again, one clip per gesture, and can jump to the end', async () => {
  await pair();
  let folder = '';
  film = (to) => {
    fs.mkdirSync(folder = to);
    return ['', 'Déchirer le booster', 'Retourner la carte', 'Carte suivante', 'Voir le bilan'].map((label, i) => {
      const file = path.join(to, `${i}.mp4`);
      fs.writeFileSync(file, Buffer.from([i]));
      return { label, file, seconds: i + 1, width: 72, height: 128 };
    });
  };
  const turned = () => calls.filter((c) => c.method === 'editMessageMedia');
  snap.bestPulls = [{ characterId: 6, name: 'Épsilon Zéro', series: 'Saga', rarity: 'M', pulledAt: Date.now() + 1_000 }];
  await vi.waitFor(() => expect(texts('sendVideo')).toHaveLength(1));
  expect(JSON.stringify(calls.at(-1)!.body.reply_markup)).not.toContain('Tout révéler');
  press(button('Déchirer le booster'));
  await vi.waitFor(() => expect(turned()).toHaveLength(1));
  expect(turned()[0].body.media).toMatchObject({ type: 'video', media: 'attach://video', duration: 2, width: 72, height: 128 });
  press(button('Retourner la carte'));
  press(button('Tout révéler'));
  await vi.waitFor(() => expect(turned()).toHaveLength(2));
  expect(JSON.stringify(calls)).not.toMatch(/Zéro|Saga/);
  press(button('Tout révéler'));
  await vi.waitFor(() => expect(texts('editMessageMedia').at(-1)).toBe('Épsilon Zéro\nSaga'));
  expect(new Uint8Array(await turned().at(-1)!.body.video.arrayBuffer())[0]).toBe(4);
  await vi.waitFor(() => expect(fs.existsSync(folder)).toBe(false));
  expect([texts('sendPhoto'), texts('sendVideo')].map((t) => t.length)).toEqual([0, 1]);
});

it('names a mythic at the first turn when its picture cannot be had', async () => {
  hasPicture = false;
  await pair();
  snap.bestPulls = [{ characterId: 6, name: 'Épsilon Zéro', series: 'Saga', rarity: 'M', pulledAt: Date.now() + 1_000 }];
  await vi.waitFor(() => expect(texts('sendPhoto')).toHaveLength(1));
  press(button('Retourner la carte'));
  await vi.waitFor(() => expect(texts('editMessageCaption')).toEqual(['Épsilon Zéro\nSaga']));
});

it('/etat counts the boosters left before a sure mythic, once Kyara gave the counter', async () => {
  await pair();
  say('/etat');
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toContain('Principal : pilote lancé'));
  expect(texts('sendMessage').at(-1)).not.toContain('Mythique');
  snap.dashboard = { ...snap.dashboard, authenticated: true, me: { chakra: 100, pity: 242 } } as unknown as AccountSnapshot['dashboard'];
  say('/etat');
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toMatch(/Mythique garantie dans 8\sboosters au plus/));
});

it('tells when a tap changed nothing, refreshes in place, and pauses with one tap', async () => {
  await pair();
  const notes = () => calls.filter((c) => c.method === 'answerCallbackQuery').map((c) => c.body.text);
  say('/etat');
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toContain('Principal : pilote lancé'));
  snap.settings.masterEnabled = false;
  press(button('Actualiser'));
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toContain('Principal : pilote en pause'));
  expect(notes().at(-1)).toBe('À jour.');

  say('Pause');
  await vi.waitFor(() => expect(pauseAll).toHaveBeenCalledTimes(1));
  press(button('Lancer le pilote'));
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toContain('Principal : pilote lancé'));
  expect(patches.at(-1)).toEqual({ masterEnabled: true });

  approvals = [ask()];
  await vi.waitFor(() => expect(texts('sendMessage').some((t) => t.startsWith('Vendre'))).toBe(true));
  const accept = button('Accepter');
  press(accept);
  press(accept);
  await vi.waitFor(() => expect(notes().at(-1)).toBe('Demande déjà traitée.'));
  expect(texts('editMessageText').some((t) => t.endsWith('\n\nAcceptation en cours…'))).toBe(true);
  expect(sendCommand).toHaveBeenCalledTimes(1);
});

it('sells the last copy of a card at the market price, quickly if asked', async () => {
  snap.ownedIds = [6];
  snap.ownedCounts = { 6: 1 };
  await pair();
  say('zéro');
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toContain('Épsilon Zéro, Mythique'));
  press(button('Vendre'));
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toContain("C'est ton dernier exemplaire"));
  expect(quoteSale).toHaveBeenCalledWith('a', 6);
  press(lastEdit().reply_markup.inline_keyboard[1][0].callback_data);
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toMatch(/pendant 12 h/));
  expect(sendCommand).toHaveBeenCalledExactlyOnceWith('a', { type: 'km:cmd:single-sell', characterId: 6, price: 450, durationHours: 12, allowLast: true });

  quoteSale.mockRejectedValueOnce(new Error('Carte protégée : enlève la protection pour la vendre.'));
  say('zéro');
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toContain('Épsilon Zéro, Mythique'));
  press(button('Vendre'));
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toBe('Épsilon Zéro ne peut pas être vendue : Carte protégée : enlève la protection pour la vendre.'));
});

it('finds the cards of the collection by rarity and price, reading missing prices on the market', async () => {
  snap.ownedIds = [5, 6, 7];
  known = { 6: null };
  cardPrices.mockResolvedValue({ 6: { median: 1500, lowest: 1400, sales7d: 1, recycle: 1 } });
  await pair();
  say('mythique au dessus de 1000');
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toMatch(/^1\scarte de ta collection \(mythiques, au-dessus de 1\s000\s◆\)\./));
  expect(cardPrices).toHaveBeenCalledWith('a', [6]);
  expect(lastEdit().reply_markup.inline_keyboard.flat().map((b: { text: string }) => b.text.replace(/\s/g, ' '))).toEqual(['Épsilon Zéro, Mythique, 1 500 ◆']);
  say('sous 500');
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toMatch(/^2\scartes de ta collection \(sous 500\s◆\)/));
  say('légendaire');
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toBe('Aucune carte de ta collection ne correspond (légendaires).'));
});

it('points out the legendaries and mythics on sale well above their usual price', async () => {
  snap.ownedIds = [5, 6, 7];
  cardPrices.mockResolvedValue({ 6: { median: 280, lowest: 500, sales7d: 3, recycle: 1 } });
  await pair();
  say('Trading');
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toContain('Trades risqués'));
  press(button('Analyser ma collection'));
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toMatch(/^1 carte se vend bien au-dessus de son prix habituel \(1\scarte analysée\)[^]*1\. Épsilon Zéro, Mythique\nEn vente dès 500\s◆, prix habituel 280\s◆ \(\+79 %\), 3\sventes en 7 jours\nÀ vendre vers 499\s◆/));
  expect(cardPrices).toHaveBeenCalledWith('a', [6]);
  cardPrices.mockResolvedValue({ 6: { median: 480, lowest: 500, sales7d: 3, recycle: 1 } });
  say('/analyse');
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toMatch(/^Aucune de tes légendaires ou mythiques/));
});

it('puts the account first in every message once there are several', async () => {
  others = [{
    ...snap, account: { id: 'b', name: 'Second', mode: 'silent' }, settings: { masterEnabled: false },
    approvals: [ask({ characterId: 7, name: 'Alpha', rarity: 'C' })],
    dashboard: { duplicates: [], activeListings: [{ characterId: 7, name: 'Alpha', price: 90 }] }
  } as unknown as AccountSnapshot];
  await pair();
  await vi.waitFor(() => expect(texts('sendMessage').some((t) => t.startsWith('[Second] Vendre'))).toBe(true));
  expect(texts('sendMessage').join('\n')).not.toContain('Compte :');
  const picker = () => calls.filter((c) => c.method === 'sendMessage').at(-1)!.body.reply_markup.inline_keyboard;
  say('/ventes');
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toBe('Ventes : quel compte ?'));
  expect(picker()).toEqual([[{ text: 'Principal', callback_data: 'u:a' }, { text: 'Second', callback_data: 'u:b' }]]);
  press('u:b');
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toMatch(/^\[Second\]\nEn vente \(1\) :\nAlpha : 90\s◆/));
  press(button('Voir Principal'));
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toMatch(/^\[Principal\]\nAucune carte en vente\./));

  say('Pilotes');
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toBe('Accueil : quel compte ?'));
  press('e:b');
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toMatch(/^Second : pilote en pause/));
  const start = button('Lancer le pilote');
  press(start);
  press(start);
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toMatch(/^Second : pilote lancé/));
  await new Promise((r) => setTimeout(r, 30));
  expect(patches).toEqual([{ masterEnabled: true }]);
  expect(button('Mettre le pilote en pause')).toBe('G:b:0');
  others[0].settings.masterEnabled = false;

  say('Trading');
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toBe('Trading : quel compte ?'));
  press('z:b');
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toMatch(/^\[Second\]\nRachats auto/));
  press(button('Réglages'));
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toContain('Échanges entre tes comptes : éteints'));
  expect(texts('editMessageText').at(-1)).not.toContain('[Principal]');
  const exchanges = button('Allumer les échanges entre comptes');
  press(exchanges);
  press(exchanges);
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toContain('Échanges entre tes comptes : allumés'));
  expect(isTrading).toBe(true);
  expect(button('Éteindre les échanges entre comptes')).toBe('X:b:0');

  // Each account's collection is analysed alone.
  snap.ownedIds = [6];
  others[0] = { ...others[0], ownedIds: [] } as unknown as AccountSnapshot;
  cardPrices.mockResolvedValue({ 6: { median: 280, lowest: 500, sales7d: 3, recycle: 1 } });
  say('/analyse');
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toBe('Analyser la collection de quel compte ?'));
  press('P:b');
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toMatch(/^\[Second\]\nTu n'as aucune légendaire/));
  press('P:a');
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toMatch(/^\[Principal\]\n1 carte se vend/));
  expect(cardPrices).toHaveBeenLastCalledWith('a', [6]);
  expect(button('1. Épsilon Zéro, 499\u00a0◆')).toBe('C:a:6');

  // Chakra from one account to the other, confirmed once.
  snap.dashboard = { ...snap.dashboard, me: { chakra: 1500 } } as unknown as AccountSnapshot['dashboard'];
  say('Accueil');
  press('e:a');
  await vi.waitFor(() => expect(button('Envoyer du chakra à un autre compte')).toBe('K:a'));
  press('K:a');
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toMatch(/^Principal vers Second\nPrincipal a 1\s500\s◆[^]*encore 2\s800\s◆/));
  expect(lastEdit().reply_markup.inline_keyboard[0].map((b: { callback_data: string }) => b.callback_data)).toEqual(['K:a:b:500', 'K:a:b:1000', 'K:a:b:1500']);
  press('K:a:b:1000');
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toMatch(/^Envoyer 1\s000\s◆ de Principal à Second \?\n[^]*Alpha \(Commune\)/));
  const send = button('Envoyer');
  press(send);
  press(send);
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toMatch(/^Envoyé : 1\s000\s◆ de Principal à Second, contre Alpha\./));
  expect(transferChakra).toHaveBeenCalledExactlyOnceWith('a', 'b', 1000);
});

it('weighs the market against boosters for a card, and buys it once', async () => {
  snap.dashboard = { ...snap.dashboard, me: { chakra: 5000 } } as unknown as AccountSnapshot['dashboard'];
  await pair();
  press('C:a:6');
  await vi.waitFor(() => expect(button('Obtenir cette carte au moins cher')).toBe('O:a:6'));
  press('O:a:6');
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toContain("Le moins cher : l'acheter"));
  // A second pass with the market price as the boosters' budget.
  expect(readGoal.mock.calls).toEqual([['a', 6, 5000], ['a', 6, 3000]]);
  const text = texts('editMessageText').at(-1);
  expect(text).toContain('Standard : 0,2 % par booster, 450 boosters en moyenne');
  expect(text).toContain('La pitié Mythique est comptée.');
  const buy = lastEdit().reply_markup.inline_keyboard.flat().find((b: { callback_data: string }) => b.callback_data.endsWith(':m')).callback_data;
  expect(lastEdit().reply_markup.inline_keyboard[0][0].callback_data).toBe(buy);
  press(buy);
  press(buy);
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toContain('Objectif atteint : Épsilon Zéro est à toi'));
  expect(runGoal).toHaveBeenCalledTimes(1);
  expect(runGoal).toHaveBeenCalledWith('a', 6, 3000, 'market', undefined);
});

const three = () => [
  ask({ characterId: 5, name: 'Epsilon', amount: 480 }),
  ask({ characterId: 7, name: 'Alpha', rarity: 'C', amount: 500 }),
  ask({ characterId: 6, name: 'Épsilon Zéro', rarity: 'M', amount: 9_000 })
];

it('groups the requests in one message, and follows its own advice once', async () => {
  await pair();
  approvals = three();
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toMatch(/^3\sdemandes à valider\. Je conseille d'en accepter 2 : tu recevrais environ [^]*À accepter :[^]*À regarder :\n• Épsilon Zéro \(Mythique\)[^\n]*une Mythique mérite ton avis/));
  sendCommand.mockImplementation(async (_id, command) => {
    approvals = approvals.filter((a) => a.characterId !== (command as { characterId: number }).characterId);
    return null;
  });
  const follow = button('Accepter les 2 conseillées');
  press(follow, 666);
  press(follow);
  press(follow);
  await vi.waitFor(() => expect(texts('editMessageText').some((t) => t.startsWith('2\u00a0demandes acceptées') || t.startsWith('2 demandes acceptées'))).toBe(true));
  // The one left comes alone, with its own buttons.
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toContain('Épsilon Zéro, Mythique'));
  expect(sendCommand.mock.calls.map(([, c]) => c)).toMatchObject([{ characterId: 7, decision: 'accept' }, { characterId: 5, decision: 'accept' }].sort((a, b) => a.characterId - b.characterId).map((c) => expect.objectContaining(c)));
});

it('refuses the advice of a list that changed since, and can show the requests one by one', async () => {
  await pair();
  approvals = three();
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toContain('à valider'));
  const old = button('Accepter les 2 conseillées');
  approvals = [ask({ characterId: 5, name: 'Epsilon', amount: 470 }), ...approvals.slice(1)];
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toMatch(/470/));
  press(old);
  await vi.waitFor(() => expect(calls.filter((c) => c.method === 'answerCallbackQuery').at(-1)?.body.text).toContain('vient de changer'));
  expect(sendCommand).not.toHaveBeenCalled();
  press(button('Voir une par une'));
  await vi.waitFor(() => expect(texts('sendMessage').filter((t) => t.startsWith('Vendre'))).toHaveLength(3));
});

it('offers to stop asking after three yes in a row, and can be undone', async () => {
  snap.settings.askBeforeSellRarities = ['E', 'L'];
  await pair();
  for (const amount of [480, 481, 482]) {
    approvals = [ask({ amount })];
    await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toContain(String(amount)));
    const yes = button('Accepter');
    const closed = () => texts('editMessageText').filter((t) => t.includes('Accepté.')).length;
    const before = closed();
    sendCommand.mockImplementationOnce(async () => { approvals = []; return null; });
    press(yes);
    await vi.waitFor(() => expect(closed()).toBe(before + 1));
  }
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toContain('vendre les cartes épiques seul'));
  expect(patches).toEqual([]);
  const yes = button('Oui, fais-le seul');
  press(yes);
  press(yes);
  await vi.waitFor(() => expect(patches).toEqual([{ askBeforeSellRarities: ['L'] }]));
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toContain("C'est noté"));
  press(button('Redemander à chaque fois'));
  await vi.waitFor(() => expect(patches.at(-1)).toEqual({ askBeforeSellRarities: ['L', 'E'] }));
});

it('takes a goal in plain words, after a confirmation, then says once that it is reached', async () => {
  await pair();
  say('Obtiens épsilon zéro sous 2000 !');
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toMatch(/^Objectif : obtenir Épsilon Zéro, Mythique, pour 2\s000\s◆ au plus \?/));
  expect(patches).toEqual([]);
  press(button("C'est mon objectif"));
  await vi.waitFor(() => expect(patches).toEqual([{ goal: { kind: 'card', characterId: 6, name: 'Épsilon Zéro', budget: 2_000 } }]));
  snap.dashboard = { ...snap.dashboard, me: { chakra: 1_200 } } as unknown as AccountSnapshot['dashboard'];
  say('mon objectif');
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toContain('Objectif : obtenir Épsilon Zéro, 50 %'));
  snap.ownedIds = [5, 6];
  await remote.sync();
  await remote.sync();
  await vi.waitFor(() => expect(texts('sendMessage').filter((t) => t.includes('est dans ta collection'))).toHaveLength(1));
  press(button('Reprendre les autres achats'));
  await vi.waitFor(() => expect(patches.at(-1)).toEqual({ goal: null }));
});

it('pauses until the time asked, then starts only the pilots it stopped', async () => {
  await pair();
  say('pause 2 heures');
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toContain("en pause jusqu'à"));
  expect(patches).toEqual([{ masterEnabled: false }]);
  await remote.sync();
  expect(patches).toHaveLength(1);
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 2 * 3_600_000 + 1);
  try {
    await vi.waitFor(() => expect(patches.at(-1)).toEqual({ masterEnabled: true }));
  } finally {
    clock.mockRestore();
  }
  say('pause bientôt');
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toContain("Je n'ai pas compris"));
});

it('lists the spare copies asked for, once, after a confirmation', async () => {
  Object.assign(snap.dashboard!, { duplicates: [
    { characterId: 5, name: 'Epsilon', rarity: 'E', spare: 1, prices: { recommended: 480 } },
    { characterId: 7, name: 'Alpha', rarity: 'C', spare: 2, prices: { recommended: 10 } }
  ] });
  await pair();
  say('vends mes doublons épiques');
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toMatch(/^Mettre en vente 1\sdoublon \?\s+• Epsilon, Épique : 480/));
  expect(sendCommand).not.toHaveBeenCalled();
  const sell = button('Mettre en vente');
  press(sell);
  press(sell);
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toMatch(/^1\scarte mise en vente/));
  expect(sendCommand).toHaveBeenCalledExactlyOnceWith('a', { type: 'km:cmd:single-sell', characterId: 5, price: 480, durationHours: 48 });
});

it('shows the card with a request, in colour, and answers under the picture', async () => {
  hasPicture = true;
  await pair();
  approvals = [ask()];
  await vi.waitFor(() => expect(texts('sendPhoto')).toHaveLength(1));
  const row = calls.find((c) => c.method === 'sendPhoto')!.body.reply_markup.inline_keyboard[0];
  expect(row.map((b: { style: string }) => b.style)).toEqual(['danger', 'success']);
  press(button('Accepter'));
  await vi.waitFor(() => expect(texts('editMessageCaption').at(-1)).toContain('Accepté.'));
  // A text becomes a card, then stays a caption.
  press('C:a:5');
  await vi.waitFor(() => expect(texts('editMessageMedia').at(-1)).toContain('Epsilon, Épique'));
  press('q:a:5');
  await vi.waitFor(() => expect(texts('editMessageCaption').at(-1)).toContain('Meilleur prix'));
  expect(texts('editMessageText')).toEqual([]);
});

it('keeps a single pinned home, up to date', async () => {
  await pair();
  say('Accueil');
  await vi.waitFor(() => expect(calls.filter((c) => c.method === 'pinChatMessage')).toHaveLength(1));
  const { message_id } = calls.find((c) => c.method === 'pinChatMessage')!.body;
  snap.settings.masterEnabled = false;
  await remote.sync();
  expect(texts('editMessageText')).toEqual([]);
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 61_000);
  try {
    await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toContain('pilote en pause'));
  } finally {
    clock.mockRestore();
  }
  expect(lastEdit().message_id).toBe(message_id);
  say('Accueil');
  await vi.waitFor(() => expect(calls.filter((c) => c.method === 'deleteMessage').map((c) => c.body.message_id)).toEqual([message_id]));
});

it('sends one silent summary a day, unless the player stops it', async () => {
  await pair();
  const file = path.join(dir, 'telegram.json');
  const restart = async (morning: object) => {
    remote.dispose();
    atomicWriteJson(file, { ...safeReadJson<Record<string, unknown>>(file, {}), morning });
    updates = [];
    remote = make();
    await remote.start();
    await remote.sync();
    await remote.sync();
  };
  const summaries = () => calls.filter((c) => c.method === 'sendMessage' && String(c.body.text).startsWith('Ton résumé'));
  const hours = vi.spyOn(Date.prototype, 'getHours').mockReturnValue(9);
  try {
    await restart({ day: 'hier', visit: { at: Date.now() - 86_400_000, accounts: {} } });
    await vi.waitFor(() => expect(summaries()).toHaveLength(1));
    expect(summaries()[0].body.disable_notification).toBe(true);
    press(button('Ne plus recevoir ce résumé'));
    await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toContain('Tu ne recevras plus'));
    await remote.sync();
    expect(summaries()).toHaveLength(1);
  } finally {
    hours.mockRestore();
  }
});
