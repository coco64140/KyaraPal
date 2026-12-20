import QRCode from 'qrcode';
import { computeNetProceeds } from '../../../src/lib/analytics/fees';
import { normalizeSettings, type KyaraSettings } from '../../../src/types/settings';
import type { CardPrices, ExtensionCommand, SaleQuote } from '../../../src/types/messages';
import { chakra, plural } from '../shared/format';
import type { AccountSnapshot, CatalogCard, TelegramStatus } from '../shared/types';
import { listApprovals, requestLabel, type ApprovalRow } from '../renderer/approvals-report';
import { buildGoalReport, goalLabel } from '../renderer/goals-report';
import { buildDealsReport } from '../renderer/deals-report';
import { takeVisit, type Visit } from '../renderer/away-report';
import { bargainsReply, cardReply, findPotential, potentialReply, tag, confirmBargainReply, confirmWithdrawalReply, listWithdrawals, goalChoices, goalReply, goalSpares, listSpares, matchesReply, morningReply, RARITY, salesReply, stateReply, tradingReply, tradingSettingsReply, withdrawalsReply, type Bargains, type Button, type CardPrice, type Reply, type Spare, type Withdrawal } from './telegram-replies';
import { findCards, hasCriteria, listCardAccounts, parseCardCriteria, simplify, type CardCriteria } from '../renderer/card-report';
import { advise, digestReply, habitKey, habitPatch, habitReply, habitUndo, noteAnswer, snooze, type Habit } from './telegram-advice';
import { parsePhrase, type Phrase } from './telegram-phrases';
import type { Clip } from './opening-film';
import type { CardGoal, CardGoalResult } from '../../../src/lib/analytics/card-goal';

const API = 'https://api.telegram.org';
/** Telegram holds an empty request open this long, so an answer arrives at once. */
const POLL_SEC = 50;
/** A start order sent while the PC was off must not restart the pilots hours later. */
const STALE_ORDER_SEC = 10 * 60;
/** A sale is only confirmed while its price is fresh. */
const CONFIRM_MS = 10 * 60_000;
/** The price is checked again before buying, but the resale price aimed at gets old. */
const BARGAINS_MS = 60 * 60_000;
/** A login lost for less than this may only be a page reloading. */
const OFFLINE_MS = 60_000;
/** A request about a card still face down would give it away, but cannot wait for ever. */
const SECRET_MS = 60 * 60_000;
/** Without the film of the opening: what the button says under the card face down, blurred, less blurred. The next one shows it. */
const TURNS = ['Retourner la carte', 'Voir plus net', 'Révéler'];
/** The first four are the buttons under the chat. `old`: labels an older keyboard may still send. */
const COMMANDS = [
  { command: 'accueil', label: 'Accueil', old: ['Résumé', 'État', 'Pilotes'], description: 'Tes comptes, tes pilotes et les demandes en attente' },
  { command: 'ventes', label: 'Ventes', description: 'Tes annonces et tes dernières ventes' },
  { command: 'trading', label: 'Trading', description: 'Tes trades, les bonnes affaires et les réglages' },
  { command: 'carte', label: 'Chercher', old: ['Carte'], description: 'Chercher une carte par nom, rareté ou prix' },
  { command: 'demandes', label: 'À valider', old: ['Demandes'], description: 'Renvoyer les demandes qui attendent ta réponse' },
  { command: 'retirer', label: 'Retirer', description: 'Retirer une carte de la vente' },
  { command: 'analyse', label: 'Analyse', description: 'Tes cartes qui se vendent bien au-dessus de leur prix habituel' },
  { command: 'pause', label: 'Pause', description: 'Mettre tous les pilotes en pause' },
  { command: 'lancer', label: 'Lancer', description: 'Lancer tous les pilotes' }
];
const BUTTONS = COMMANDS.slice(0, 4);
const screenLabel = (command: string) => (command === 'aide' ? 'Aide' : COMMANDS.find((c) => c.command === command)?.label || command);
const HELP = [
  ...BUTTONS.map((c) => `${c.label} : ${c.description}`),
  '',
  "Tu peux aussi m'écrire normalement :",
  '- gojo, mythique, ou au-dessus de 1000 : je cherche',
  '- obtiens gojo sous 2000 : le pilote vise cette carte',
  '- vends gojo, ou vends mes doublons épiques',
  "- pause 2 heures, pause jusqu'à demain, ou reprends",
  "- combien j'ai de chakra, quoi de neuf, qu'est-ce que j'ai vendu, quoi valider",
  '',
  "Écris comme tu parles : je comprends des centaines de tournures, même avec des fautes.",
  '',
  'Je te demande toujours confirmation avant de dépenser ou de vendre.'
].join('\n');
/** Cards listed by a search with criteria, and cards priced live for it. */
const MAX_FOUND = 15;
const MAX_PRICED = 60;
const RARITY_ORDER = 'MLERUC';
const MENU = [{ command: 'accueil', description: COMMANDS[0].description }, ...COMMANDS.slice(1).map(({ command, description }) => ({ command, description }))];
/** Fixed buttons under the chat. Telegram sends their label as an ordinary message. */
const KEYBOARD = {
  keyboard: [BUTTONS.slice(0, 2), BUTTONS.slice(2)].map((row) => row.map((c) => ({ text: c.label }))),
  resize_keyboard: true,
  is_persistent: true,
  input_field_placeholder: "Nom d'une carte, ou un bouton"
};
const DONE = 'Déjà fait.';
/** From this many requests on, they come in one message with the bot's advice. */
const DIGEST_MIN = 3;
/** Telegram's limit for the text under a picture. */
const MAX_CAPTION = 1_024;
/** The pinned home is written again at most this often. */
const HOME_MS = 60_000;
const MORNING_HOUR = 8;
/** Copies listed in one go. */
const MAX_SPARES = 10;
const refresh = (data: string) => [{ text: 'Actualiser', callback_data: data }];
const OUTDATED = "Cette demande n'est plus d'actualité.";

/** The message sent for one request. `text` is what it shows now. */
interface SentRequest {
  id: string;
  messageId: number;
  text: string;
  isPhoto?: boolean;
}

/** The message that holds every request. Its id changes with its text, so an older button never accepts something unseen. */
interface Digest {
  id: string;
  messageId: number;
  text: string;
  at: number;
  /** Amount shown for each request, and whether the bot advised to accept it. */
  rows: Record<string, { amount: number; isYes: boolean }>;
}

/** What was already reported about an account, so that each event is told once. */
interface Watch {
  isOnline?: boolean;
  isStuck?: boolean;
  lastPullAt?: number;
  /** Purchases chosen here whose sale was announced: a new listing at a lower price is not told again. */
  listedDeals?: string[];
  /** The goal already announced as reached. */
  goalDone?: string;
}

/** A mythic the player discovers gesture by gesture: the opening of its booster, or else the card alone. */
interface Reveal {
  id: string;
  accountId: string;
  characterId: number;
  at: number;
  /** Shown while the card is hidden. */
  intro: string;
  /** Shown once the card is. */
  details: string;
  step: number;
  /** Filming was tried: without clips the card alone is shown. */
  isReady?: boolean;
  clips?: Clip[];
  /** Missing until it is sent. */
  messageId?: number;
}

interface Saved {
  token?: string;
  botName?: string;
  /** The only Telegram user obeyed. */
  chatId?: number;
  sent?: Record<string, SentRequest>;
  visit?: Visit;
  /** One look per account, since each home shows one. `visit` is the older look shared by all. */
  visits?: Record<string, Visit>;
  watch?: Record<string, Watch>;
  reveals?: Reveal[];
  digest?: Digest;
  /** Requests the player wants to see one by one. */
  singles?: string[];
  habits?: Record<string, Habit>;
  /** The pinned message kept up to date, and the look it reports from. */
  home?: { messageId: number; accountId: string; text: string; at: number; visit?: Visit };
  morning?: { day: string; visit?: Visit; isOff?: boolean };
  /** A pause with an end: only these accounts start again. */
  nap?: { until: number; accountIds: string[] };
}

interface Update {
  update_id: number;
  message?: { date: number; text?: string; chat: { id: number; type: string } };
  callback_query?: { id: string; data?: string; from: { id: number }; message?: { message_id: number; photo?: unknown[] } };
}

interface ApiReply<T> {
  ok?: boolean;
  result?: T;
  error_code?: number;
  description?: string;
  parameters?: { retry_after?: number };
}

export interface TelegramDeps {
  /** Where the link is kept: a JSON file on PC, the app's own storage on Android. */
  readSaved: () => unknown;
  writeSaved: (data: unknown) => void;
  removeSaved: () => void;
  /** The bytes of a clip filmed by filmOpening, and the folder of a reveal's clips thrown away. */
  readClip?: (file: string) => Promise<Uint8Array<ArrayBuffer> | null>;
  dropClipFolder?: (file: string) => void;
  /** The token gives full control of the bot: it is never stored in clear nor sent to the window. */
  encrypt: (text: string) => string;
  decrypt: (text: string) => string;
  fetchImpl: (url: string, init: RequestInit) => Promise<Response>;
  getAccounts: () => AccountSnapshot[];
  getCatalog: () => CatalogCard[];
  getPrice: (characterId: number) => CardPrice | null;
  /** The card as a JPEG: 0 is its back, each step is sharper. Null when its picture cannot be had. */
  drawCard: (characterId: number, step: number) => Promise<Uint8Array<ArrayBuffer> | null>;
  /** The opening of the booster that held the card, one clip per gesture, or null when it cannot be played again. */
  filmOpening: (accountId: string, characterId: number, revealId: string) => Promise<Clip[] | null>;
  /** Resolves to an error message, or null when the account carried the command out. */
  sendCommand: (accountId: string, command: ExtensionCommand) => Promise<string | null>;
  /** Undervalued offers, and how many listings were read. Rejects with a message for the player. */
  findBargains: (accountId: string) => Promise<Pick<Bargains, 'rows' | 'scanned'>>;
  /** Prices read from the live market for one copy, the last one included. Rejects with a message for the player. */
  quoteSale: (accountId: string, characterId: number) => Promise<SaleQuote>;
  /** Live prices of a few cards, read on the market. Cards Kyara knows nothing of are left out. */
  cardPrices: (accountId: string, characterIds: number[]) => Promise<Record<number, CardPrices>>;
  patchSettings: (accountId: string, patch: Partial<KyaraSettings>) => void;
  pauseAll: () => void;
  /** Card exchanges between the player's own accounts. */
  isAutoTradeOn: () => boolean;
  setAutoTrade: (isOn: boolean) => void;
  /** One card got for the least chakra: on the market or by boosters. */
  cardGoal?: {
    read: (accountId: string, characterId: number, budget: number) => Promise<CardGoal>;
    run: (accountId: string, characterId: number, budget: number, route: 'market' | 'packs', packId?: string) => Promise<CardGoalResult>;
  };
  /** Chakra sent between the player's accounts. */
  chakraTransfer?: {
    quotaLeft: () => number;
    /** What the receiver hands over in return. */
    cardFor: (toAccountId: string) => CatalogCard | null;
    send: (fromAccountId: string, toAccountId: string, amount: number) => Promise<{ ok: boolean; error?: string; cardName?: string }>;
  };
  resumeAll: () => void;
  onStatus: () => void;
  /** Between two messages: Telegram allows about one per second in a chat. */
  sendGapMs?: number;
}

class TelegramError extends Error {
  constructor(readonly code: number, message: string, readonly retryAfter = 0) {
    super(message);
  }
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done);
  });

/** A file for Telegram, with what its player needs to know about it. */
interface Media {
  type: 'photo' | 'video';
  bytes: Uint8Array<ArrayBuffer>;
  about: Record<string, unknown>;
}

/** Telegram takes a file only in a form, where every other value is text. */
function mediaForm(params: Record<string, unknown>, { type, bytes }: Media): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(params)) form.append(key, typeof value === 'string' ? value : JSON.stringify(value));
  const isVideo = type === 'video';
  form.append(type, new Blob([bytes], { type: isVideo ? 'video/mp4' : 'image/jpeg' }), isVideo ? 'ouverture.mp4' : 'carte.jpg');
  return form;
}

/** Random bytes as hex, or as base64url when a link carries them. Works in Node and in a browser. */
function randomText(bytes: number, form: 'hex' | 'base64url' = 'hex'): string {
  const data = globalThis.crypto.getRandomValues(new Uint8Array(bytes));
  if (form === 'hex') return [...data].map((b) => b.toString(16).padStart(2, '0')).join('');
  return btoa(String.fromCharCode(...data)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));
const slotOf = (row: ApprovalRow): string => `${row.accountId}|${row.kind === 'buy' ? 'buy' : 'stock'}|${row.characterId}`;

/** Sends the pilot's requests to the player's own Telegram bot and takes the answers back. */
export class TelegramRemote {
  private saved: Saved;
  private token = '';
  private stopper: AbortController | null = null;
  private pairing: { code: string; link: string; qrSvg: string } | null = null;
  private pollError: string | null = null;
  private sendError: string | null = null;
  private isSyncing = false;
  private needsSync = false;
  private isFilming = false;
  /** The only sale waiting for "Confirmer": used once, so a double tap never lists two copies. */
  /** A chakra transfer waiting for its confirmation. */
  private transfer: { id: string; from: string; to: string; amount: number; at: number } | null = null;
  /** The ways offered by the last goal shown, until one is taken. */
  private goalRun: { id: string; accountId: string; card: CatalogCard; at: number; market: number | null; packBudget: number; paid?: string; free?: string } | null = null;
  private sale: { id: string; accountId: string; card: CatalogCard; options: Record<string, { price: number; hours: number }>; at: number } | null = null;
  /** Spare copies waiting for "Mettre en vente", used once. */
  private spares: { id: string; accountId: string; rows: Spare[]; at: number } | null = null;
  private isFollowing = false;
  /** Messages that show a picture, and the card on it: 0 when unknown. Their text is a caption. */
  private readonly photos = new Map<number, number>();
  /** The last list of listings shown to be taken back. */
  private withdrawals: { id: string; accountId: string; rows: Withdrawal[]; isDone?: boolean } | null = null;
  private bargains: Bargains | null = null;
  private isSearching = false;
  private isAnalysing = false;
  /** The look each home last reported from, so that a tap on it keeps the same report. */
  private shownVisits: Record<string, Visit | undefined> = {};
  /** Criteria waiting for the player to choose an account. */
  private criteria: CardCriteria | null = null;
  private readonly offlineSince = new Map<string, number>();
  /** Requests being answered: their message must not change meanwhile. */
  private readonly answering = new Set<string>();

  constructor(private readonly deps: TelegramDeps) {
    const saved = deps.readSaved();
    this.saved = saved && typeof saved === 'object' ? (saved as Saved) : {};
    if (this.saved.home) this.shownVisits[this.saved.home.accountId] = this.saved.home.visit;
  }

  async start(): Promise<void> {
    if (!this.saved.token) return;
    try {
      this.token = this.deps.decrypt(this.saved.token);
    } catch {
      this.setErrors({ poll: 'Clé du bot illisible sur cet appareil. Relie Telegram à nouveau.' });
      return;
    }
    if (!this.saved.chatId) await this.openPairing();
    this.run();
    // The menu of a bot linked by an older version lacks the newer commands.
    if (this.saved.chatId) await this.call('setMyCommands', { commands: MENU }).catch(() => {});
  }

  dispose(): void {
    this.stopper?.abort();
    this.stopper = null;
  }

  getStatus(): TelegramStatus {
    return {
      state: !this.saved.token ? 'off' : this.saved.chatId ? 'linked' : 'pairing',
      botName: this.saved.botName || null,
      link: this.pairing?.link || null,
      qrSvg: this.pairing?.qrSvg || null,
      error: this.pollError || this.sendError
    };
  }

  /** Checks the token, then waits for the player to open the bot with the link shown in the window. */
  async connect(rawToken: string): Promise<{ ok: boolean; message: string }> {
    const token = rawToken.trim();
    if (!/^\d+:[\w-]{20,}$/.test(token)) return { ok: false, message: "Ce n'est pas une clé de bot. Elle ressemble à 123456:ABC-DEF." };
    try {
      const me = await this.call<{ username: string }>('getMe', {}, { token });
      const encrypted = this.deps.encrypt(token);
      this.disconnect();
      this.saved = { token: encrypted, botName: me.username };
      this.token = token;
      this.save();
      await this.openPairing();
      this.run();
      return { ok: true, message: `Bot @${me.username} trouvé.` };
    } catch (err) {
      return { ok: false, message: messageOf(err) };
    }
  }

  disconnect(): void {
    this.dispose();
    for (const reveal of this.saved.reveals || []) this.dropClips(reveal);
    this.saved = {};
    this.token = '';
    this.pairing = null;
    this.pollError = null;
    this.sendError = null;
    this.deps.removeSaved();
    this.deps.onStatus();
  }

  /** Brings the messages in line with the requests: new ones are sent, changed ones edited, answered ones closed. */
  async sync(): Promise<void> {
    const signal = this.stopper?.signal;
    if (!this.saved.chatId || !signal || signal.aborted) return;
    if (this.isSyncing) {
      this.needsSync = true;
      return;
    }
    this.isSyncing = true;
    this.needsSync = false;
    try {
      await this.endNap();
      await this.reportEvents();
      const sent = (this.saved.sent ??= {});
      const { pending, decided } = listApprovals(this.deps.getAccounts());
      const open = new Set(pending.map(slotOf));
      for (const [slot, entry] of Object.entries(sent)) {
        if (open.has(slot) || this.answering.has(slot)) continue;
        const status = decided.find((d) => slotOf(d) === slot)?.status;
        await this.close(slot, entry, status === 'accepted' ? 'Accepté sur le PC.' : status === 'refused' ? 'Refusé sur le PC.' : OUTDATED);
      }
      const secrets = new Set((this.saved.reveals || []).filter((r) => Date.now() - r.at < SECRET_MS).map((r) => r.characterId));
      this.saved.singles = this.saved.singles?.filter((slot) => open.has(slot));
      const grouped = new Set(await this.syncDigest(pending.filter((row) => {
        const slot = slotOf(row);
        return !sent[slot] && !this.answering.has(slot) && !secrets.has(Number(row.characterId)) && !this.saved.singles?.includes(slot);
      })));
      let isFirst = true;
      // Oldest first, so that the newest request is the last message of the chat.
      for (const row of pending.reverse()) {
        if (signal.aborted) return;
        const slot = slotOf(row);
        const entry = sent[slot];
        const text = this.describe(row);
        if (grouped.has(slot) || this.answering.has(slot) || entry?.text === text || (!entry && secrets.has(Number(row.characterId)))) continue;
        if (entry) {
          await this.edit(entry, text, row);
        } else {
          if (!isFirst) await sleep(this.deps.sendGapMs ?? 1_100, signal);
          const id = randomText(6);
          // One sound for a whole batch.
          const message = await this.sendCard(text, Number(row.characterId), { reply_markup: this.buttons(id, row), disable_notification: !isFirst });
          isFirst = false;
          if (signal.aborted) return;
          sent[slot] = { id, messageId: message.message_id, text, ...(message.isPhoto ? { isPhoto: true } : {}) };
        }
        this.save();
      }
      await this.sendReveals();
      await this.sendMorning();
      await this.refreshHome();
      this.setErrors({ send: null });
    } catch (err) {
      // Tried again after the next poll.
      if (signal.aborted) return;
      const isBlocked = err instanceof TelegramError && err.code === 403;
      this.setErrors({ send: isBlocked ? 'Le bot est bloqué dans Telegram : débloque-le pour recevoir les demandes.' : messageOf(err) });
    } finally {
      this.isSyncing = false;
      if (this.needsSync) void this.sync();
    }
  }

  /** Keeps the single message of the requests in line with them. Returns the requests it holds. */
  private async syncDigest(rows: ApprovalRow[]): Promise<string[]> {
    const slots = rows.map(slotOf);
    if (this.isFollowing) return slots;
    const old = this.saved.digest;
    if (!rows.length || (!old && rows.length < DIGEST_MIN)) {
      if (old) {
        delete this.saved.digest;
        this.save();
        await this.show({ text: "Plus rien à valider ici : ces demandes ont reçu une réponse ou ne sont plus d'actualité." }, old.messageId).catch(() => {});
      }
      return [];
    }
    const advised = rows.map((row) => ({ row, advice: advise(row, this.deps.getPrice(Number(row.characterId))) }));
    const id = randomText(6);
    const reply = digestReply(id, advised, this.deps.getAccounts().length > 1);
    if (old?.text === reply.text) return slots;
    const isGrowing = !old || slots.some((slot) => !old.rows[slot]);
    const digest: Digest = {
      id, messageId: old?.messageId ?? 0, text: reply.text, at: isGrowing ? Date.now() : old.at,
      rows: Object.fromEntries(advised.map(({ row, advice }) => [slotOf(row), { amount: row.amount, isYes: advice.isYes }]))
    };
    if (isGrowing) {
      // New requests go to the bottom of the chat, with one sound an hour at most.
      const isQuiet = old !== undefined && Date.now() - old.at < 60 * 60_000;
      digest.messageId = (await this.send(reply.text, { reply_markup: { inline_keyboard: reply.buttons }, disable_notification: isQuiet })).message_id;
      if (old) await this.remove(old.messageId);
    } else {
      try {
        await this.show(reply, old.messageId);
      } catch (err) {
        if (!(err instanceof TelegramError) || err.code !== 400) throw err;
        // Deleted by the player: sent again at the next look.
        delete this.saved.digest;
        this.save();
        return slots;
      }
    }
    this.saved.digest = digest;
    this.save();
    return slots;
  }

  /** f: the advised requests are accepted, the others come one by one. F: all of them do. */
  private async settleDigest(isFollowed: boolean, id: string): Promise<string | void> {
    const digest = this.saved.digest;
    if (!digest || this.isFollowing) return DONE;
    if (digest.id !== id) return 'La liste vient de changer : relis-la.';
    if (!isFollowed) {
      this.saved.singles = [...(this.saved.singles || []), ...Object.keys(digest.rows)];
      delete this.saved.digest;
      this.save();
      await this.remove(digest.messageId);
      void this.sync();
      return;
    }
    this.isFollowing = true;
    // May take a while: the other messages must not wait for it.
    void this.follow(digest).catch((err) => console.warn('[KyaraPal] Demandes Telegram non traitées :', messageOf(err))).finally(() => {
      this.isFollowing = false;
      void this.sync();
    });
    return "C'est parti.";
  }

  private async follow(digest: Digest): Promise<void> {
    const chosen = Object.entries(digest.rows).filter(([, r]) => r.isYes);
    const failed: string[] = [];
    let done = 0;
    let habit: ApprovalRow | null = null;
    await this.show({ text: `J'accepte ${plural(chosen.length, 'demande')}…` }, digest.messageId).catch(() => {});
    for (const [slot, { amount }] of chosen) {
      // Read again each time: an answer may have come from the PC meanwhile.
      const row = listApprovals(this.deps.getAccounts()).pending.find((r) => slotOf(r) === slot);
      if (!row) continue;
      const failure = row.amount === amount ? await this.decide(row, true).catch(messageOf) : 'le montant a changé.';
      if (failure) {
        failed.push(`${row.name} : ${failure}`);
        continue;
      }
      done += 1;
      if (noteAnswer(this.saved.habits ??= {}, row, true)) habit = row;
    }
    const left = Object.values(digest.rows).some((r) => !r.isYes) || failed.length > 0;
    this.saved.singles = [...(this.saved.singles || []), ...Object.keys(digest.rows)];
    delete this.saved.digest;
    this.save();
    await this.show({
      text: [
        `${plural(done, 'demande acceptée', 'demandes acceptées')}. Les ventes se font au prochain passage du pilote.`,
        failed.length ? `Pas fait :\n${failed.join('\n')}` : '',
        left ? 'Les demandes restantes arrivent une par une.' : ''
      ].filter(Boolean).join('\n\n')
    }, digest.messageId).catch(() => {});
    if (habit) await this.offerHabit(habit);
  }

  private decide(row: ApprovalRow, isYes: boolean): Promise<string | null> {
    return this.deps.sendCommand(row.accountId, {
      type: 'km:cmd:decide-approval', kind: row.kind, characterId: row.characterId, amount: row.amount, decision: isYes ? 'accept' : 'refuse'
    });
  }

  private async offerHabit(row: ApprovalRow): Promise<void> {
    const key = habitKey(row);
    await this.reply(habitReply(key, this.saved.habits![key], this.nameIfMany(row.accountId)));
  }

  /** L: the pilot stops asking for this kind of request. N: it goes on. U: it asks again. */
  private async settleHabit(choice: string, key: string, threshold: number, messageId?: number): Promise<string | void> {
    const snap = this.snap(key.split(':')[0]);
    const habit = this.saved.habits?.[key];
    if (!snap) return;
    if (choice === 'U') {
      this.deps.patchSettings(snap.account.id, habitUndo(key, threshold, snap.settings));
      return this.reply({ text: "D'accord, le pilote te demandera à nouveau." }, messageId);
    }
    if (!habit || habit.yes <= 0) return DONE;
    if (choice === 'N') {
      snooze(habit);
      this.save();
      return this.reply({ text: "D'accord, je continue à te demander." }, messageId);
    }
    const { patch, undo, done } = habitPatch(key, habit, snap.settings);
    delete this.saved.habits![key];
    this.save();
    this.deps.patchSettings(snap.account.id, patch);
    return this.reply({ text: `${this.who(snap.account.id)}${done}`, buttons: [[{ text: 'Redemander à chaque fois', callback_data: undo }]] }, messageId);
  }

  /** Once a day, at the first look after 8: without a sound. */
  private async sendMorning(): Promise<void> {
    const now = new Date();
    const day = now.toDateString();
    const last = this.saved.morning;
    const accounts = this.deps.getAccounts();
    if (last?.isOff || last?.day === day || now.getHours() < MORNING_HOUR || !accounts.length) return;
    if (last?.visit) {
      const { text, buttons } = morningReply(accounts, last.visit);
      await this.send(text, { reply_markup: { inline_keyboard: buttons }, disable_notification: true });
    }
    this.saved.morning = { day, visit: takeVisit(accounts) };
    this.save();
  }

  /** Remembers the home shown last, pinned at the top of the chat, and drops the older one. */
  private async keepHome(messageId: number, accountId: string, text: string): Promise<void> {
    const old = this.saved.home;
    this.saved.home = { messageId, accountId, text, at: Date.now(), visit: this.shownVisits[accountId] };
    this.save();
    if (old?.messageId === messageId) return;
    if (old) await this.remove(old.messageId);
    await this.call('pinChatMessage', { chat_id: this.saved.chatId, message_id: messageId, disable_notification: true }).catch(() => {});
  }

  private async refreshHome(): Promise<void> {
    const home = this.saved.home;
    if (!home || Date.now() - home.at < HOME_MS || !this.snap(home.accountId)) return;
    const reply = this.home(home.accountId);
    if (reply.text === home.text) return;
    try {
      await this.show(reply, home.messageId);
      Object.assign(home, { text: reply.text, at: Date.now() });
    } catch (err) {
      if (!(err instanceof TelegramError) || err.code !== 400) throw err;
      delete this.saved.home;
    }
    this.save();
  }

  private remove(messageId: number): Promise<unknown> {
    return this.call('deleteMessage', { chat_id: this.saved.chatId, message_id: messageId }).catch(() => {});
  }

  private async endNap(): Promise<void> {
    const nap = this.saved.nap;
    if (!nap || Date.now() < nap.until) return;
    delete this.saved.nap;
    this.save();
    const asleep = this.deps.getAccounts().filter((a) => nap.accountIds.includes(a.account.id) && !a.settings.masterEnabled);
    for (const snap of asleep) this.deps.patchSettings(snap.account.id, { masterEnabled: true });
    if (asleep.length) await this.send(`La pause est finie : ${asleep.length > 1 ? 'les pilotes ont repris' : 'le pilote a repris'}.`, { disable_notification: true });
  }

  /** One message outside any request, such as a price alert. Lost if Telegram cannot be reached. */
  async alert(text: string): Promise<void> {
    if (!this.saved.chatId || !this.stopper) return;
    await this.send(text).catch((err) => console.warn('[KyaraPal] Alerte Telegram non envoyée :', messageOf(err)));
  }

  /** Logins lost, pilots stuck and mythics pulled since the last look. */
  private async reportEvents(): Promise<void> {
    const watched = (this.saved.watch ??= {});
    const now = Date.now();
    const accounts = this.deps.getAccounts();
    for (const snap of accounts) {
      const { id, name, mode } = snap.account;
      // `[Second] Pilote bloqué` among several accounts, `Principal : pilote bloqué` with one.
      const about = (text: string) => (accounts.length > 1 ? `[${name}] ${text[0].toUpperCase()}${text.slice(1)}` : `${name} : ${text}`);
      const watch = (watched[id] ??= { lastPullAt: now });
      const before = JSON.stringify(watch);
      if (snap.needsLogin) {
        const since = this.offlineSince.get(id) ?? now;
        this.offlineSince.set(id, since);
        if (watch.isOnline && now - since >= OFFLINE_MS) {
          if (mode !== 'manual') await this.send(about(`compte déconnecté. Le pilote ne peut plus jouer. Reconnecte-toi sur le PC.`));
          watch.isOnline = false;
        }
      } else {
        this.offlineSince.delete(id);
        watch.isOnline = true;
        const issue = snap.settings.masterEnabled ? snap.pilotIssue : null;
        if (issue && !watch.isStuck) await this.send(about(`${issue.isDown ? 'pilote bloqué' : 'une tâche échoue à chaque fois'}.\n${issue.message}`));
        watch.isStuck = Boolean(issue);
      }
      const invested = buildDealsReport([snap], now).rows.filter((r) => r.isInvest && (r.status === 'listed' || r.status === 'waiting'));
      const told = (watch.listedDeals || []).filter((dealId) => invested.some((r) => r.id === dealId));
      for (const row of invested) {
        if (row.status !== 'listed' || told.includes(row.id)) continue;
        await this.send(about(`${row.name} est en vente à ${chakra(row.price)}.\nAchetée ${chakra(row.paid)}, gain prévu ${row.gain > 0 ? '+' : ''}${chakra(row.gain)} après les frais.`), { disable_notification: true });
        told.push(row.id);
        watch.listedDeals = told;
        this.save();
      }
      if (watch.listedDeals) watch.listedDeals = told;
      await this.reportGoal(snap, watch);
      const mythics = snap.bestPulls
        .filter((p) => p.rarity === 'M' && Number(p.pulledAt) > (watch.lastPullAt ?? now))
        .sort((a, b) => Number(a.pulledAt) - Number(b.pulledAt));
      for (const pull of mythics) {
        const characterId = Number(pull.characterId);
        const card = this.deps.getCatalog().find((c) => Number(c.id) === characterId);
        const details = [
          pull.packName ? `Dans ${pull.packName}` : '',
          Number(pull.medianPrice) > 0 ? `Prix habituel ${chakra(Number(pull.medianPrice))}` : ''
        ].filter(Boolean).join('\n');
        const cardName = card?.name || pull.name || '';
        if (cardName && !cardName.startsWith('Carte #')) {
          (this.saved.reveals ??= []).push({
            id: randomText(6),
            accountId: id,
            characterId,
            at: now,
            intro: `${name} a tiré une Mythique !`,
            details: [cardName, card?.series || pull.series || '', details].filter(Boolean).join('\n'),
            step: 0
          });
        } else await this.send(`${name} a tiré une Mythique : carte inconnue\n${details}`);
        watch.lastPullAt = Number(pull.pulledAt);
        this.save();
      }
      if (JSON.stringify(watch) !== before) this.save();
    }
  }

  /** Tells once that a goal is reached. A card still face down is told after it was turned over. */
  private async reportGoal(snap: AccountSnapshot, watch: Watch): Promise<void> {
    const report = buildGoalReport(snap);
    if (!report) {
      delete watch.goalDone;
      return;
    }
    const { goal } = report;
    const label = goalLabel(goal);
    const isCard = goal.kind === 'card';
    if (!report.done || watch.goalDone === label || (isCard && this.hidesCard(snap, goal.characterId, watch))) return;
    const text = [
      `${this.who(snap.account.id)}Objectif atteint : ${isCard ? `${goal.name} est dans ta collection` : label.replace(/^./, (c) => c.toLowerCase())} !`,
      "Les autres achats automatiques restent en pause tant que tu n'as pas choisi la suite."
    ].join('\n');
    const reply_markup = { inline_keyboard: [[{ text: 'Reprendre les autres achats', callback_data: `Z:${snap.account.id}`, style: 'primary' }]] };
    await (isCard ? this.sendCard(text, goal.characterId, { reply_markup }) : this.send(text, { reply_markup }));
    watch.goalDone = label;
    this.save();
  }

  /** A mythic just pulled, whose surprise is kept until the player turns it over. */
  private hidesCard(snap: AccountSnapshot, characterId: number, watch: Watch): boolean {
    return Boolean(this.saved.reveals?.some((r) => r.characterId === characterId && Date.now() - r.at < SECRET_MS))
      || snap.bestPulls.some((p) => p.rarity === 'M' && Number(p.characterId) === characterId && Number(p.pulledAt) > (watch.lastPullAt ?? 0));
  }

  /** Sends the mythics not sent yet: the sealed booster, or the card face down. */
  private async sendReveals(): Promise<void> {
    for (const reveal of this.saved.reveals || []) {
      if (reveal.messageId) continue;
      if (!reveal.isReady) {
        void this.film(reveal);
        continue;
      }
      const media = await this.stepMedia(reveal, 0);
      if (!media) {
        // Its clips were deleted: the card alone is left.
        reveal.clips = undefined;
        this.needsSync = true;
        continue;
      }
      const hint = reveal.clips ? "Le booster t'attend : ouvre-le quand tu veux." : 'Elle est face cachée : retourne-la quand tu veux.';
      const message = await this.call<{ message_id: number }>(media.type === 'video' ? 'sendVideo' : 'sendPhoto', {
        chat_id: this.saved.chatId, caption: `${reveal.intro}\n${hint}`, ...media.about, reply_markup: this.turnButtons(reveal)
      }, { media });
      reveal.messageId = message.message_id;
      this.save();
    }
  }

  /** Takes most of a minute, so nothing waits for it. One at a time. */
  private async film(reveal: Reveal): Promise<void> {
    if (this.isFilming) return;
    this.isFilming = true;
    try {
      const clips = await this.deps.filmOpening(reveal.accountId, reveal.characterId, reveal.id);
      if (clips?.length) reveal.clips = clips;
    } catch (err) {
      console.warn('[KyaraPal] Ouverture non filmée :', messageOf(err));
    } finally {
      this.isFilming = false;
    }
    // Unlinked meanwhile.
    if (!this.saved.reveals?.includes(reveal)) return this.dropClips(reveal);
    reveal.isReady = true;
    this.save();
    void this.sync();
  }

  private async stepMedia(reveal: Reveal, step: number): Promise<Media | null> {
    const clip = reveal.clips?.[step];
    if (!clip) {
      const photo = await this.deps.drawCard(reveal.characterId, step);
      return photo && { type: 'photo', bytes: photo, about: {} };
    }
    const bytes = (await this.deps.readClip?.(clip.file).catch(() => null)) ?? null;
    return bytes && { type: 'video', bytes, about: { width: clip.width, height: clip.height, duration: clip.seconds, supports_streaming: true } };
  }

  private turnButtons({ id, step, clips }: Reveal) {
    const next = { text: clips ? clips[step + 1].label : TURNS[step], callback_data: `t:${id}:${step}` };
    // Like on Kyara, once the booster is open.
    const canSkip = clips && step > 0 && step < clips.length - 2;
    return { inline_keyboard: [[next], ...(canSkip ? [[{ text: 'Tout révéler', callback_data: `t:${id}:${step}:${clips.length - 1}` }]] : [])] };
  }

  /** Shows the next step in the same message. The card is only named with the last one. */
  private async turnCard(reveal: Reveal, step: number): Promise<void> {
    const last = reveal.clips ? reveal.clips.length - 1 : TURNS.length;
    const media = await this.stepMedia(reveal, step);
    // Without a picture there is nothing to sharpen: the card is named at once.
    const isShown = !media || step >= last;
    const caption = isShown ? reveal.details : reveal.intro;
    const target = {
      chat_id: this.saved.chatId,
      message_id: reveal.messageId,
      reply_markup: isShown ? { inline_keyboard: [[{ text: 'Voir la carte', callback_data: `v:${reveal.characterId}` }]] } : this.turnButtons({ ...reveal, step })
    };
    if (media) await this.call('editMessageMedia', { ...target, media: { type: media.type, media: `attach://${media.type}`, caption, ...media.about } }, { media });
    else await this.call('editMessageCaption', { ...target, caption });
    // Only now: after a failure the same button still works.
    reveal.step = step;
    if (isShown) {
      this.saved.reveals = this.saved.reveals?.filter((r) => r !== reveal);
      this.dropClips(reveal);
    }
    this.save();
  }

  private async openPairing(): Promise<void> {
    const code = randomText(24, 'base64url');
    const link = `https://t.me/${this.saved.botName}?start=${code}`;
    const qrSvg = await QRCode.toString(link, { type: 'svg', margin: 2, width: 280, color: { dark: '#0B0A0F', light: '#FFFFFF' } });
    this.pairing = { code, link, qrSvg };
    this.deps.onStatus();
  }

  private run(): void {
    this.dispose();
    this.stopper = new AbortController();
    void this.poll(this.stopper.signal);
  }

  private async poll(signal: AbortSignal): Promise<void> {
    let offset = 0;
    let failures = 0;
    void this.sync();
    while (!signal.aborted) {
      try {
        const params = { offset, timeout: POLL_SEC, allowed_updates: ['message', 'callback_query'] };
        const updates = await this.call<Update[]>('getUpdates', params, { signal, timeoutMs: (POLL_SEC + 15) * 1_000 });
        failures = 0;
        this.setErrors({ poll: null });
        for (const update of updates) {
          if (signal.aborted) return;
          offset = update.update_id + 1;
          try {
            await this.handle(update);
          } catch (err) {
            console.warn('[KyaraPal] Message Telegram non traité :', messageOf(err));
          }
        }
        void this.sync();
      } catch (err) {
        if (signal.aborted) return;
        this.setErrors({ poll: messageOf(err) });
        const { code, retryAfter } = err instanceof TelegramError ? err : { code: 0, retryAfter: 0 };
        // A revoked token never works again.
        if (code === 401) return;
        await sleep(Math.max(retryAfter, Math.min(60, 5 * 2 ** failures++)) * 1_000, signal);
      }
    }
  }

  private async handle(update: Update): Promise<void> {
    const { message, callback_query: press } = update;
    // Anyone can write to a bot: only the player who paired it is obeyed.
    if (press) {
      if (!this.saved.chatId || press.from.id !== this.saved.chatId) return;
      const shown = press.message;
      if (shown?.photo && !this.photos.has(shown.message_id)) this.photos.set(shown.message_id, 0);
      await this.press(press.id, press.data || '', shown?.message_id);
      return;
    }
    if (!message?.text || message.chat.type !== 'private') return;
    const text = message.text.trim();
    const pressed = COMMANDS.find((c) => c.label === text || c.old?.includes(text));
    const [command, arg = ''] = pressed ? [`/${pressed.command}`] : text.split(/\s+(.*)/s);
    if (!this.saved.chatId) {
      if (command !== '/start' || !this.pairing || arg !== this.pairing.code) return;
      this.saved.chatId = message.chat.id;
      this.saved.visit = takeVisit(this.deps.getAccounts());
      this.pairing = null;
      this.save();
      this.deps.onStatus();
      await this.send(`KyaraPal est relié. Les demandes du pilote arriveront ici, avec un bouton pour répondre.\n\n${HELP}`);
      await this.call('setMyCommands', { commands: MENU });
      return;
    }
    if (message.chat.id !== this.saved.chatId) return;
    const phrase = command.startsWith('/') ? null : parsePhrase(text);
    if (phrase) return this.obey(phrase, message.date, text);
    if (command === '/pause') {
      delete this.saved.nap;
      this.deps.pauseAll();
      await this.reply(this.allPilots(false));
    } else if (command === '/lancer') {
      if (Date.now() / 1_000 - message.date > STALE_ORDER_SEC) {
        await this.send("Le PC était injoignable quand tu as envoyé /lancer. Rien n'a changé : renvoie-le si tu le veux toujours.");
      } else {
        delete this.saved.nap;
        this.deps.resumeAll();
        await this.reply(this.allPilots(true));
      }
    } else if (command === '/accueil' || command === '/etat' || command === '/pilotes') {
      await this.view('e', 'Accueil : quel compte ?', (id) => this.showState(id));
    } else if (command === '/demandes') {
      await this.resendRequests();
    } else if (command === '/ventes') {
      await this.view('u', 'Ventes : quel compte ?', (id) => this.reply(this.sales(id)));
    } else if (command === '/trading') {
      await this.view('z', 'Trading : quel compte ?', (id) => this.reply(this.trading(id)));
    } else if (command === '/analyse') {
      await this.view('P', 'Analyser la collection de quel compte ?', (id) => { this.startAnalysis(id); });
    } else if (command === '/retirer') {
      await this.view('W', 'Retirer une carte de la vente : quel compte ?', (id) => this.offerWithdrawals(id));
    } else if (command === '/carte' && !arg) {
      await this.send([
        'Écris ce que tu cherches :',
        '- un nom, ou une partie du nom : gojo',
        '- une rareté : mythique',
        '- un prix : au-dessus de 1000, sous 500, entre 200 et 800',
        '',
        'Tu peux combiner : légendaire au-dessus de 800. Les critères cherchent dans ta collection.'
      ].join('\n'));
    } else if (command === '/carte' || !command.startsWith('/')) {
      await this.searchCard(command === '/carte' ? arg : text);
    } else {
      await this.send(HELP);
    }
  }

  /** An order in plain words. Whatever spends or sells opens the usual confirmation. */
  private async obey(phrase: Phrase, sentAt: number, raw = ''): Promise<void> {
    // A card named like a phrase ("Point", "Ma Chao") stays a search.
    const isCardName = this.deps.getCatalog().some((c) => simplify(c.name) === simplify(raw));
    if (isCardName && (phrase.kind === 'command' || phrase.kind === 'unknown')) return this.searchCard(raw);
    if (phrase.kind === 'unknown' && findCards(this.deps.getCatalog(), this.deps.getAccounts(), raw).length) return this.searchCard(raw);
    if (phrase.kind === 'command') return this.openScreen(phrase.command, sentAt);
    if (phrase.kind === 'search') return this.searchCard(phrase.query);
    if (phrase.kind === 'unknown') {
      return this.reply({
        text: "Je n'ai pas bien compris. Tu voulais peut-être :",
        buttons: [phrase.suggestions.map((command) => ({ text: screenLabel(command), callback_data: `A:${command}` }))]
      });
    }
    const accounts = this.deps.getAccounts();
    if (phrase.kind === 'home') return this.view('e', 'Accueil : quel compte ?', (id) => this.showState(id));
    if (phrase.kind === 'stop-goal') return this.view('Z', "Arrêter l'objectif de quel compte ?", async (id) => { await this.stopGoal(id); });
    if (phrase.kind === 'pause-unclear') return this.reply({ text: "Je n'ai pas compris jusqu'à quand. Essaie : pause 2 heures, pause jusqu'à 18h, ou pause jusqu'à demain." });
    if (phrase.kind === 'resume' || (phrase.kind === 'pause' && !phrase.until)) {
      const text = phrase.kind === 'resume' ? '/lancer' : '/pause';
      return this.handle({ update_id: 0, message: { date: sentAt, text, chat: { id: this.saved.chatId!, type: 'private' } } });
    }
    if (phrase.kind === 'pause') {
      const awake = accounts.filter((a) => a.account.mode !== 'manual' && a.settings.masterEnabled).map((a) => a.account.id);
      // A pause already running with an end keeps its accounts, with the new end.
      const accountIds = [...new Set([...awake, ...(this.saved.nap?.accountIds || [])])];
      if (!accountIds.length) return this.reply({ text: 'Aucun pilote ne tourne : rien à mettre en pause.' });
      this.saved.nap = { until: phrase.until!, accountIds };
      this.save();
      for (const id of awake) this.deps.patchSettings(id, { masterEnabled: false });
      const end = new Date(phrase.until!).toLocaleString('fr-FR', { weekday: 'long', hour: '2-digit', minute: '2-digit' });
      return this.reply({ text: `${accountIds.length > 1 ? 'Pilotes' : 'Pilote'} en pause jusqu'à ${end}.`, buttons: [[{ text: 'Reprendre maintenant', callback_data: 'g:1' }]] });
    }
    if (phrase.kind === 'sell-spares') {
      const rest = phrase.rarities.join('');
      if (accounts.length > 1) return this.reply(this.choose('Vendre les doublons de quel compte ?', 'D', `:${rest}`));
      return this.offerSpares(accounts[0]?.account.id, rest);
    }
    const found = findCards(this.deps.getCatalog(), accounts, phrase.name);
    if (!found.length) return this.reply({ text: `Aucune carte ne correspond à « ${phrase.name.slice(0, 40)} ». Essaie une partie du nom.` });
    if (phrase.kind === 'sell') {
      const isOwned = found.length === 1 && accounts.length === 1 && listCardAccounts(Number(found[0].id), accounts)[0].owned > 0;
      if (isOwned) {
        await this.quoteSale(accounts[0].account.id, found[0]);
        return;
      }
      return this.reply(found.length === 1 ? this.describeCard(found[0]) : matchesReply(found));
    }
    if (found.length === 1) return this.askGoal(undefined, found[0], phrase.max || 0);
    const { text, buttons = [] } = matchesReply(found);
    return this.reply({ text, buttons: buttons.map((row, i) => row.map((b) => ({ ...b, callback_data: `Q::${found[i].id}:${phrase.max || 0}` }))) });
  }

  /** A screen asked for in plain words, or from a suggestion button. */
  private async openScreen(command: string, sentAt = Math.floor(Date.now() / 1_000)): Promise<void> {
    if (command === 'aide') {
      await this.send(HELP);
      return;
    }
    if (command === 'merci') {
      await this.send('Avec plaisir. Je reste là si tu as besoin.');
      return;
    }
    if (command === 'bonjour') {
      await this.send(`Salut ! Que veux-tu faire ?\n\n${HELP}`);
      return;
    }
    return this.handle({ update_id: 0, message: { date: sentAt, text: `/${command}`, chat: { id: this.saved.chatId!, type: 'private' } } });
  }

  /** Without a price, the market and the boosters are compared first. */
  private async askGoal(accountId: string | undefined, card: CatalogCard, max: number, messageId?: number): Promise<void> {
    if (!accountId && this.deps.getAccounts().length > 1) return this.reply(this.choose(`${card.name} : pour quel compte ?`, 'Q', `:${card.id}:${max}`), messageId);
    const snap = this.snap(accountId);
    if (!snap) return;
    const id = snap.account.id;
    const characterId = Number(card.id);
    if ((snap.ownedIds || []).some((owned) => Number(owned) === characterId)) {
      return this.reply({ text: this.header(snap, `Tu as déjà ${card.name}.`), buttons: [[{ text: 'Voir la carte', callback_data: `C:${id}:${card.id}` }]], photo: characterId }, messageId);
    }
    const price = this.deps.getPrice(characterId);
    const budget = max || price?.median || price?.lowest || 0;
    if (!max && this.deps.cardGoal && !snap.needsLogin) {
      await this.planGoal(id, card, messageId);
      return;
    }
    if (!budget) return this.reply({ text: `Je ne connais pas le prix de ${card.name}. Écris ton maximum : obtiens ${card.name} sous 2000.` }, messageId);
    const { goal } = snap.settings;
    await this.reply({
      text: this.header(snap, [
        `Objectif : obtenir ${card.name}, ${RARITY[card.rarity] || card.rarity}, pour ${chakra(budget)} au plus ?`,
        price?.median ? `Son prix habituel est ${chakra(price.median)}.` : '',
        "Le pilote l'achète seul dès qu'elle est en vente à ce prix, sans toucher à ta réserve, et ouvre les boosters gratuits qui peuvent la donner. Les autres achats automatiques attendent, sauf les rachats à revendre.",
        goal ? `Il remplace ton objectif actuel : ${goalLabel(goal).replace(/^./, (c) => c.toLowerCase())}.` : ''
      ].filter(Boolean).join('\n')),
      buttons: [[{ text: 'Annuler', callback_data: `C:${id}:${card.id}` }, { text: "C'est mon objectif", callback_data: `V:${id}:${card.id}:${budget}`, style: 'success' }]],
      photo: characterId
    }, messageId);
  }

  private async setGoal(accountId: string, card: CatalogCard, budget: number, messageId?: number): Promise<void> {
    const snap = this.deps.getAccounts().find((a) => a.account.id === accountId);
    if (!snap || !Number.isInteger(budget) || budget <= 0) return;
    this.deps.patchSettings(accountId, { goal: { kind: 'card', characterId: Number(card.id), name: card.name, budget } });
    const isOff = !snap.settings.masterEnabled;
    await this.reply({
      text: `${this.who(accountId)}Objectif noté : ${card.name}, ${chakra(budget)} au plus. Je te préviens dès que tu l'as.${isOff ? "\nLe pilote est en pause : lance-le pour qu'il la cherche." : ''}`,
      buttons: [[{ text: "Arrêter l'objectif", callback_data: `Z:${accountId}` }, ...(isOff ? [{ text: 'Lancer le pilote', callback_data: `G:${accountId}:1` }] : [])]]
    }, messageId);
  }

  private async stopGoal(accountId: string, messageId?: number): Promise<string | void> {
    const snap = this.snap(accountId);
    if (!snap) return;
    if (!snap.settings.goal) {
      if (messageId) return DONE;
      return this.reply({ text: this.header(snap, 'Aucun objectif en cours. Écris par exemple : obtiens gojo sous 2000.') });
    }
    this.deps.patchSettings(snap.account.id, { goal: null });
    await this.reply({ text: `${this.who(snap.account.id)}Objectif arrêté. Les autres achats automatiques reprennent selon tes réglages.` }, messageId);
  }

  /** `rest`: letters of the rarities wanted, or `g` for the copies that bring the goal closer. */
  private async offerSpares(accountId: string | undefined, rest: string, messageId?: number): Promise<void> {
    const snap = this.snap(accountId);
    if (!snap) return;
    const all = rest === 'g' ? goalSpares(snap) : listSpares(snap, rest.split(''));
    const rows = all.slice(0, MAX_SPARES);
    if (!rows.length) return this.reply({ text: this.header(snap, 'Aucun doublon à vendre : les cartes protégées, en vente ou sans prix connu sont laissées de côté.') }, messageId);
    this.spares = { id: randomText(6), accountId: snap.account.id, rows, at: Date.now() };
    const net = rows.reduce((sum, r) => sum + computeNetProceeds(r.price), 0);
    await this.reply({
      text: this.header(snap, [
        `Mettre en vente ${plural(rows.length, 'doublon')} ?${all.length > rows.length ? ` Ce sont les ${rows.length} plus chers sur ${all.length}.` : ''}`,
        rows.map((r) => `• ${r.name}, ${RARITY[r.rarity] || r.rarity} : ${chakra(r.price)}`).join('\n'),
        `Tu recevras ${chakra(net)} si tout part, frais déduits. Un exemplaire de chaque, tu gardes le tien.`
      ].join('\n\n')),
      buttons: [[{ text: 'Annuler', callback_data: `e:${snap.account.id}` }, { text: 'Mettre en vente', callback_data: `m:${this.spares.id}`, style: 'success' }]]
    }, messageId);
  }

  private async sellSpares(id: string, messageId?: number): Promise<string | void> {
    const spares = this.spares?.id === id ? this.spares : null;
    if (!spares) return DONE;
    this.spares = null;
    if (Date.now() - spares.at > CONFIRM_MS) return this.reply({ text: "Trop tard pour confirmer : rien n'a été mis en vente, les prix ont pu changer." }, messageId);
    const who = this.who(spares.accountId);
    await this.reply({ text: `${who}Mise en vente de ${plural(spares.rows.length, 'doublon')}…` }, messageId).catch(() => {});
    // May take a while: the other messages must not wait for it.
    void (async () => {
      const failed: string[] = [];
      for (const { characterId, name, price } of spares.rows) {
        const failure = await this.deps.sendCommand(spares.accountId, { type: 'km:cmd:single-sell', characterId, price, durationHours: 48 }).catch(messageOf);
        if (failure) failed.push(`${name} : ${failure}`);
      }
      await this.reply({
        text: [
          `${who}${plural(spares.rows.length - failed.length, 'carte mise', 'cartes mises')} en vente.`,
          failed.length ? `Pas fait :\n${failed.join('\n')}` : ''
        ].filter(Boolean).join('\n\n'),
        buttons: [[{ text: 'Voir mes ventes', callback_data: `u:${spares.accountId}` }]]
      }, messageId);
    })().catch((err) => console.warn('[KyaraPal] Ventes Telegram non terminées :', messageOf(err)));
  }

  /** Sends the waiting requests again at the bottom of the chat, and removes their older messages. */
  private async resendRequests(): Promise<void> {
    if (!listApprovals(this.deps.getAccounts()).pending.length) {
      await this.send('Aucune demande en attente.');
      return;
    }
    if (this.isFollowing) return;
    const old = [...Object.values(this.saved.sent || {}), ...(this.saved.digest ? [this.saved.digest] : [])];
    this.saved.sent = {};
    delete this.saved.digest;
    delete this.saved.singles;
    this.save();
    for (const entry of old) await this.remove(entry.messageId);
    await this.sync();
  }

  private async searchCard(query: string): Promise<void> {
    const catalog = this.deps.getCatalog();
    const criteria = parseCardCriteria(query);
    if (catalog.length && hasCriteria(criteria)) {
      this.criteria = criteria;
      return this.view('S', 'Chercher dans la collection de quel compte ?', (id) => this.searchByCriteria(criteria, id));
    }
    const found = findCards(catalog, this.deps.getAccounts(), query);
    if (!catalog.length) await this.send("Le catalogue n'est pas encore chargé. Réessaie dans quelques minutes.");
    else if (!found.length) await this.send(`Aucune carte ne correspond à « ${query.slice(0, 40)} ». Essaie une partie du nom, sans te soucier des accents.`);
    else await this.reply(found.length === 1 ? this.describeCard(found[0]) : matchesReply(found));
  }

  /**
   * With several accounts, a view first asks which one: a button per account, whose code is `data:accountId`.
   * With one, the view opens at once.
   */
  private async view(data: string, question: string, open: (accountId: string) => Promise<void> | void): Promise<void> {
    const accounts = this.deps.getAccounts();
    if (accounts.length > 1) await this.reply(this.choose(question, data));
    else if (accounts[0]) await open(accounts[0].account.id);
  }

  /** A button per account. `rest`: what follows the account in the code. */
  private choose(question: string, data: string, rest = ''): Reply {
    return { text: question, buttons: [this.deps.getAccounts().map((a) => ({ text: a.account.name, callback_data: `${data}:${a.account.id}${rest}` }))] };
  }

  /** Under a view of one account, a button to see the same view for each other account. */
  private switchRow(data: string, accountId: string, rest = ''): Button[][] {
    const others = this.deps.getAccounts().filter((a) => a.account.id !== accountId);
    return others.length ? [others.map((a) => ({ text: `Voir ${a.account.name}`, callback_data: `${data}:${a.account.id}${rest}` }))] : [];
  }

  /** The account asked for. Buttons sent before the choice of account carry none: the first one then. */
  private snap(accountId?: string): AccountSnapshot | undefined {
    const accounts = this.deps.getAccounts();
    return accounts.find((a) => a.account.id === accountId) ?? (accountId ? undefined : accounts[0]);
  }

  /** `[Second]` above a view once there are several accounts. */
  private header(snap: AccountSnapshot, text: string): string {
    return this.deps.getAccounts().length > 1 ? `[${snap.account.name}]\n${text}` : text;
  }

  /** Since the account's last look, then its next look starts from now. */
  private async showState(accountId: string, messageId?: number): Promise<void> {
    const snap = this.snap(accountId);
    if (!snap) return;
    const visits = this.saved.visits ??= {};
    this.shownVisits[snap.account.id] = visits[snap.account.id] ?? this.saved.visit;
    const reply = this.home(snap.account.id);
    const shownId = await this.show(reply, messageId);
    visits[snap.account.id] = takeVisit([snap]);
    await this.keepHome(shownId, snap.account.id, reply.text);
  }

  /**
   * The home of one account: where it stands, a button to start or pause its pilot, and its requests waiting.
   * `wanted`: the pilot state just asked for, shown before the snapshot catches up.
   */
  private home(accountId: string, wanted?: boolean): Reply {
    const snap = this.snap(accountId);
    if (!snap) return { text: 'Compte introuvable.' };
    const isOn = wanted ?? Boolean(snap.settings.masterEnabled);
    const shown = wanted === undefined ? snap : { ...snap, settings: { ...snap.settings, masterEnabled: isOn } };
    const waiting = listApprovals([snap]).pending.length;
    const id = snap.account.id;
    return {
      text: stateReply([shown], this.shownVisits[id]),
      buttons: [
        ...(waiting ? [[{ text: `Voir ${waiting > 1 ? `les ${waiting} demandes` : 'la demande'}`, callback_data: 'd', style: 'primary' as const }]] : []),
        ...(snap.account.mode === 'manual' ? [] : [[{ text: isOn ? 'Mettre le pilote en pause' : 'Lancer le pilote', callback_data: `G:${id}:${isOn ? 0 : 1}` }]]),
        ...(goalSpares(shown).length ? [[{ text: 'Vendre ces doublons', callback_data: `D:${id}:g` }]] : []),
        ...(snap.settings.goal ? [[{ text: "Arrêter l'objectif", callback_data: `Z:${id}` }]] : []),
        ...(this.deps.chakraTransfer && this.deps.getAccounts().length > 1 ? [[{ text: 'Envoyer du chakra à un autre compte', callback_data: `K:${id}` }]] : []),
        ...this.switchRow('e', id),
        refresh(`e:${id}`)
      ]
    };
  }

  /** After a pause or a start of every pilot. With several accounts, a button opens each home. */
  private allPilots(isOn: boolean): Reply {
    const accounts = this.deps.getAccounts();
    if (accounts.length === 1) return this.home(accounts[0].account.id, accounts[0].account.mode === 'manual' ? undefined : isOn);
    return this.choose(isOn ? 'Tous les pilotes sont lancés.' : 'Tous les pilotes sont en pause.', 'e');
  }

  /**
   * Sending chakra, one screen per step: the receiver, then the amount, then the confirmation.
   * `to` and `amount` are missing until chosen.
   */
  private chakraStep(fromId: string, toId?: string, amount = 0): Reply {
    const transfer = this.deps.chakraTransfer;
    const accounts = this.deps.getAccounts();
    const from = this.snap(fromId);
    if (!transfer || !from) return { text: 'Compte introuvable.' };
    const back = [{ text: 'Retour', callback_data: `e:${from.account.id}` }];
    const others = accounts.filter((a) => a.account.id !== from.account.id);
    const to = toId ? others.find((a) => a.account.id === toId) : others.length === 1 ? others[0] : undefined;
    if (!to) {
      return { text: `Envoyer du chakra de ${from.account.name} à quel compte ?`, buttons: [...others.map((a) => [{ text: a.account.name, callback_data: `K:${from.account.id}:${a.account.id}` }]), back] };
    }
    const held = Number(from.dashboard?.me?.chakra ?? 0);
    const quota = transfer.quotaLeft();
    const max = Math.floor(Math.min(held, quota));
    const card = transfer.cardFor(to.account.id);
    const route = `${from.account.name} vers ${to.account.name}`;
    if (!card) return { text: `${to.account.name} n'a aucun doublon libre à donner en échange : Kyara n'a pas de don de chakra seul, il faut une carte en retour.`, buttons: [back] };
    if (max < 1) {
      return { text: `${route} : rien à envoyer. ${from.account.name} a ${chakra(held)}, et il reste ${chakra(quota)} sur le plafond Kyara de 48 h.`, buttons: [back] };
    }
    if (!amount) {
      const amounts = [...new Set([500, 1000, 2000].filter((n) => n < max).concat(max))];
      return {
        text: [
          `${route}`,
          `${from.account.name} a ${chakra(held)}. Plafond Kyara des dons : encore ${chakra(quota)} sur 48 h.`,
          'Combien envoyer ?'
        ].join('\n'),
        buttons: [
          amounts.map((n) => ({ text: n === max && max !== 500 && max !== 1000 && max !== 2000 ? `Max, ${chakra(n)}` : chakra(n), callback_data: `K:${from.account.id}:${to.account.id}:${n}` })),
          back
        ]
      };
    }
    if (amount > max) return { text: `Plus possible : ${chakra(max)} au plus pour le moment.`, buttons: [[{ text: 'Choisir un autre montant', callback_data: `K:${from.account.id}:${to.account.id}` }], back] };
    this.transfer = { id: randomText(6), from: from.account.id, to: to.account.id, amount, at: Date.now() };
    return {
      text: [
        `Envoyer ${chakra(amount)} de ${from.account.name} à ${to.account.name} ?`,
        `Kyara n'a pas de don de chakra seul : ${to.account.name} cède en échange un doublon, ${card.name} (${RARITY[card.rarity] || card.rarity}).`,
        `Compté dans le plafond Kyara des dons, il restera ${chakra(quota - amount)} sur 48 h.`
      ].join('\n'),
      buttons: [[{ text: 'Annuler', callback_data: `e:${from.account.id}` }, { style: 'success', text: 'Envoyer', callback_data: `J:${this.transfer.id}` }]]
    };
  }

  private async sendChakra(id: string, messageId?: number): Promise<string | void> {
    const transfer = this.transfer?.id === id ? this.transfer : null;
    // A second tap must not send twice.
    if (!transfer || !this.deps.chakraTransfer) return DONE;
    this.transfer = null;
    const name = (accountId: string) => this.snap(accountId)?.account.name ?? 'Compte';
    const route = `${chakra(transfer.amount)} de ${name(transfer.from)} à ${name(transfer.to)}`;
    if (Date.now() - transfer.at > CONFIRM_MS) return this.reply({ text: `Trop tard pour confirmer : ${route} n'a pas été envoyé.` }, messageId);
    await this.reply({ text: `Envoi de ${route}…` }, messageId).catch(() => {});
    const result = await this.deps.chakraTransfer.send(transfer.from, transfer.to, transfer.amount);
    await this.reply({
      text: result.ok ? `Envoyé : ${route}, contre ${result.cardName}.` : `Rien n'a été envoyé : ${result.error}`,
      buttons: [[transfer.from, transfer.to].map((a) => ({ text: `Voir ${name(a)}`, callback_data: `e:${a}` }))]
    }, messageId);
  }

  /** Market against boosters for one card, with a button for each way that fits the chakra held. */
  private async planGoal(accountId: string, card: CatalogCard, messageId?: number): Promise<string | void> {
    const snap = this.snap(accountId);
    if (!snap || !this.deps.cardGoal) return;
    const id = snap.account.id;
    const back = [{ text: 'Voir la carte', callback_data: `C:${id}:${card.id}` }];
    messageId = await this.wait(`${card.name} : je compare le marché et les boosters…`, messageId);
    let goal: CardGoal;
    try {
      goal = await this.deps.cardGoal.read(id, Number(card.id), Math.max(1, Number(snap.dashboard?.me?.chakra) || 1));
      // Boosters never cost more than buying it.
      if (goal.listing && goal.listing.price < goal.chakra) goal = await this.deps.cardGoal.read(id, Number(card.id), goal.listing.price);
    } catch (err) {
      return this.reply({ text: `Calcul impossible : ${messageOf(err)}`, buttons: [back] }, messageId);
    }
    const packBudget = goal.listing ? Math.min(goal.chakra, goal.listing.price) : goal.chakra;
    const { market, paid, free } = goal.isOwned ? { market: null, paid: null, free: null } : goalChoices(goal);
    const runId = randomText(6);
    this.goalRun = { id: runId, accountId: id, card, at: Date.now(), market, packBudget, paid: paid?.packId, free: free?.packId };
    const buttons: Button[][] = [];
    if (market !== null) buttons.push([{ text: `Acheter à ${chakra(market)}`, callback_data: `B:${runId}:m` }]);
    if (paid) buttons.push([{ text: `Ouvrir ${paid.name} (jusqu'à ${chakra(paid.packsInBudget * paid.price)})`, callback_data: `B:${runId}:p` }]);
    if (free) buttons.push([{ text: `Ouvrir ${free.name} avec mes packs gratuits`, callback_data: `B:${runId}:f` }]);
    // The cheapest way first.
    if (goal.plan.best === 'packs' && market !== null) buttons.push(buttons.shift()!);
    const target = goal.listing?.price ?? this.deps.getPrice(Number(card.id))?.median;
    const aim = target && !goal.isOwned ? [[{ text: `En faire mon objectif, ${chakra(target)} au plus`, callback_data: `Q:${id}:${card.id}:${target}` }]] : [];
    await this.reply({ text: this.header(snap, goalReply(goal, card.rarity, packBudget)), buttons: [...buttons, ...aim, back] }, messageId);
  }

  /** Takes the way pressed, once. Opening boosters may take minutes: nothing waits for it. */
  private async runGoal(runId: string, way: string, messageId?: number): Promise<string | void> {
    const run = this.goalRun?.id === runId ? this.goalRun : null;
    if (!run || !this.deps.cardGoal) return DONE;
    this.goalRun = null;
    const { accountId, card } = run;
    const back = [[{ text: 'Voir la carte', callback_data: `C:${accountId}:${card.id}` }]];
    if (Date.now() - run.at > CONFIRM_MS) return this.reply({ text: `Trop tard : rien n'a été fait pour ${card.name}. Relance le calcul, les prix ont pu changer.`, buttons: back }, messageId);
    const packId = way === 'p' ? run.paid : way === 'f' ? run.free : undefined;
    const isMarket = way === 'm' && run.market !== null;
    if (!isMarket && !packId) return DONE;
    const budget = isMarket ? run.market! : run.packBudget;
    await this.reply({ text: isMarket ? `Achat de ${card.name}…` : `Ouverture de boosters pour ${card.name}…` }, messageId).catch(() => {});
    void this.deps.cardGoal.run(accountId, Number(card.id), budget, isMarket ? 'market' : 'packs', packId)
      .then((r) => r.isFound
        ? `Objectif atteint : ${card.name} est à toi pour ${chakra(r.spent)}${r.opened ? ` (${plural(r.opened, 'booster ouvert', 'boosters ouverts')})` : ''}.`
        : `Pas encore de ${card.name} : ${plural(r.opened, 'booster ouvert', 'boosters ouverts')}, ${chakra(r.spent)} dépensés. ${r.stop ?? ''}`.trim())
      .catch((err) => `Rien n'a été fait : ${messageOf(err)}`)
      .then((text) => this.reply({ text, buttons: back }, messageId))
      .catch((err) => console.warn('[KyaraPal] Objectif Telegram non envoyé :', messageOf(err)));
  }

  private sales(accountId?: string): Reply {
    const snap = this.snap(accountId);
    if (!snap) return { text: 'Compte introuvable.' };
    const id = snap.account.id;
    const canWithdraw = listWithdrawals([snap]).length > 0;
    return {
      text: this.header(snap, salesReply([snap])),
      buttons: [...(canWithdraw ? [[{ text: 'Retirer une carte de la vente', callback_data: `W:${id}` }]] : []), ...this.switchRow('u', id), refresh(`u:${id}`)]
    };
  }

  private trading(accountId?: string): Reply {
    const snap = this.snap(accountId);
    if (!snap) return { text: 'Compte introuvable.' };
    const id = snap.account.id;
    const reply = tradingReply([snap]);
    return {
      text: this.header(snap, reply.text),
      buttons: [
        ...(reply.buttons || []),
        [{ text: 'Analyser ma collection', callback_data: `P:${id}` }],
        [{ text: 'Réglages', callback_data: `R:${id}` }, ...refresh(`z:${id}`)],
        ...this.switchRow('z', id)
      ]
    };
  }

  /** `wantsExchanges`: the state just asked for, shown before the config is read back. */
  private tradingSettings(accountId?: string, wantsExchanges?: boolean): Reply {
    const snap = this.snap(accountId);
    if (!snap) return { text: 'Compte introuvable.' };
    // Exchanges need two accounts at least.
    const exchanges = this.deps.getAccounts().length > 1 ? wantsExchanges ?? this.deps.isAutoTradeOn() : undefined;
    const reply = tradingSettingsReply([snap], exchanges, `z:${snap.account.id}`);
    return { text: this.header(snap, reply.text), buttons: reply.buttons };
  }

  /** The player's cards that meet the criteria, dearest first. Missing prices are read on the market. */
  private async searchByCriteria(c: CardCriteria, accountId: string, pickedId?: number): Promise<void> {
    const snap = this.snap(accountId);
    if (!snap) return;
    const owned = new Set((snap.ownedIds || []).map(Number));
    const cards = this.deps.getCatalog()
      .filter((card) => owned.has(Number(card.id)) && (!c.rarities.length || c.rarities.includes(card.rarity)))
      .filter((card) => { const name = simplify(card.name); return c.words.every((w) => name.includes(w)); })
      .sort((a, b) => RARITY_ORDER.indexOf(a.rarity) - RARITY_ORDER.indexOf(b.rarity));
    const label = [
      c.rarities.map((r) => (RARITY[r] || r).toLowerCase() + 's').join(' ou '),
      c.min !== null && c.max !== null ? `entre ${chakra(c.min)} et ${chakra(c.max)}`
        : c.min !== null ? `au-dessus de ${chakra(c.min)}` : c.max !== null ? `sous ${chakra(c.max)}` : ''
    ].filter(Boolean).join(', ');
    if (!cards.length) {
      await this.reply({ text: this.header(snap, `Aucune carte de ta collection ne correspond (${label}).`) }, pickedId);
      return;
    }

    const messageId = await this.wait('Je regarde les prix…', pickedId);
    const prices = new Map<number, number | null>();
    for (const card of cards) {
      const known = this.deps.getPrice(Number(card.id));
      prices.set(Number(card.id), known?.median ?? known?.lowest ?? null);
    }
    // shortcut: the rarest cards are priced first, past MAX_PRICED the others keep their recorded price.
    const missing = cards.map((card) => Number(card.id)).filter((id) => prices.get(id) === null).slice(0, MAX_PRICED);
    if (missing.length && !snap.needsLogin) {
      const live = await this.deps.cardPrices(snap.account.id, missing).catch(() => ({} as Record<number, CardPrices>));
      for (const [id, p] of Object.entries(live)) prices.set(Number(id), p.median ?? p.lowest ?? null);
    }
    const isPriced = c.min !== null || c.max !== null;
    const unpriced = isPriced ? cards.filter((card) => prices.get(Number(card.id)) === null).length : 0;
    const found = cards
      .filter((card) => {
        const price = prices.get(Number(card.id));
        if (!isPriced) return true;
        return price != null && (c.min === null || price >= c.min) && (c.max === null || price <= c.max);
      })
      .sort((a, b) => (prices.get(Number(b.id)) ?? -1) - (prices.get(Number(a.id)) ?? -1));
    const priceOf = (card: CatalogCard) => { const p = prices.get(Number(card.id)); return p != null ? chakra(p) : 'prix inconnu'; };
    await this.reply({
      text: this.header(snap, [
        found.length
          ? `${plural(found.length, 'carte')} de ta collection (${label}).${found.length > MAX_FOUND ? ` Voici les ${MAX_FOUND} plus chères.` : ''}`
          : `Aucune carte de ta collection ne correspond (${label}).`,
        unpriced ? `${plural(unpriced, 'carte')} sans prix connu, laissée${unpriced > 1 ? 's' : ''} de côté.` : '',
        found.length ? 'Touche une carte pour la voir ou la vendre.' : ''
      ].filter(Boolean).join('\n')),
      buttons: found.slice(0, MAX_FOUND).map((card) => [{
        text: `${card.name}, ${RARITY[card.rarity] || card.rarity}, ${priceOf(card)}`,
        callback_data: `C:${snap.account.id}:${card.id}`
      }])
    }, messageId);
  }

  /** Takes a while: the other messages must not wait for it. */
  private startAnalysis(accountId: string, messageId?: number): string {
    if (this.isAnalysing) return 'Analyse déjà en cours.';
    void this.analyseCollection(accountId, messageId).catch((err) => console.warn('[KyaraPal] Analyse Telegram non envoyée :', messageOf(err)));
    return 'Analyse lancée.';
  }

  /** The account's legendaries and mythics, priced live, the rarest first. */
  private async analyseCollection(accountId: string, pickedId?: number): Promise<void> {
    if (this.isAnalysing) return;
    const snap = this.snap(accountId);
    if (!snap) return;
    if (snap.needsLogin) {
      await this.reply({ text: this.header(snap, "Ce compte est déconnecté : reconnecte-le sur KyaraPal pour lancer l'analyse.") }, pickedId);
      return;
    }
    const pinned = new Set(snap.pinnedCards.map(Number));
    const owned = new Set((snap.ownedIds || []).map(Number).filter((id) => !pinned.has(id)));
    // shortcut: past MAX_PRICED cards the commonest legendaries are not analysed, raise it if collections grow.
    const cards = this.deps.getCatalog()
      .filter((c) => (c.rarity === 'M' || c.rarity === 'L') && owned.has(Number(c.id)))
      .sort((a, b) => RARITY_ORDER.indexOf(a.rarity) - RARITY_ORDER.indexOf(b.rarity))
      .slice(0, MAX_PRICED);
    if (!cards.length) {
      await this.reply({ text: this.header(snap, "Tu n'as aucune légendaire ou mythique à vendre (les cartes protégées sont laissées de côté).") }, pickedId);
      return;
    }
    this.isAnalysing = true;
    try {
      const waiting = this.header(snap, `J'analyse ${plural(cards.length, 'carte')} sur le marché, ça prend un moment…`);
      const messageId = pickedId ?? (await this.call<{ message_id: number }>('sendMessage', { chat_id: this.saved.chatId, text: waiting })).message_id;
      if (pickedId) await this.reply({ text: waiting }, pickedId);
      let reply: Reply;
      try {
        const prices = await this.deps.cardPrices(snap.account.id, cards.map((c) => Number(c.id)));
        reply = potentialReply(findPotential(cards, prices), Object.keys(prices).length, snap.account.id);
      } catch (err) {
        reply = { text: `Analyse impossible : ${messageOf(err)}` };
      }
      await this.reply({ ...reply, text: this.header(snap, reply.text) }, messageId);
    } finally {
      this.isAnalysing = false;
    }
  }

  /** With several accounts and none given, asks which one first. */
  private describeCard(card: CatalogCard, accountId?: string): Reply {
    const accounts = this.deps.getAccounts();
    if (accounts.length > 1 && !accountId) return this.choose(`${card.name} : quel compte ?`, 'C', `:${card.id}`);
    const snap = this.snap(accountId);
    if (!snap) return { text: 'Compte introuvable.' };
    const reply = cardReply(card, [snap], this.deps.getPrice(Number(card.id)));
    const goal = this.deps.cardGoal && !snap.needsLogin ? [[{ text: 'Obtenir cette carte au moins cher', callback_data: `O:${snap.account.id}:${card.id}` }]] : [];
    return { ...reply, buttons: [...(reply.buttons || []), ...goal, ...this.switchRow('C', snap.account.id, `:${card.id}`)] };
  }

  /** Shows the reply in place of the message pressed, or as a new message. */
  private async reply(reply: Reply, messageId?: number): Promise<void> {
    await this.show(reply, messageId);
  }

  /** Same, and returns the message that shows it: a new one when the text is too long to go under a picture. */
  private async show({ text, buttons = [], photo }: Reply, messageId?: number): Promise<number> {
    const reply_markup = { inline_keyboard: buttons };
    if (!messageId) {
      const extra = buttons.length ? { reply_markup } : {};
      return (photo ? await this.sendCard(text, photo, extra) : await this.send(text, extra)).message_id;
    }
    const target = { chat_id: this.saved.chatId, message_id: messageId, reply_markup };
    const bytes = photo && this.photos.get(messageId) !== photo && text.length <= MAX_CAPTION ? await this.picture(photo) : null;
    try {
      if (bytes) {
        await this.call('editMessageMedia', { ...target, media: { type: 'photo', media: 'attach://photo', caption: text } }, { media: { type: 'photo', bytes, about: {} } });
        this.photos.set(messageId, photo!);
      } else if (!this.photos.has(messageId)) await this.call('editMessageText', { ...target, text: text.slice(0, 4_000) });
      else if (text.length <= MAX_CAPTION) await this.call('editMessageCaption', { ...target, caption: text });
      else {
        const sent = await this.send(text, { reply_markup });
        await this.remove(messageId);
        return sent.message_id;
      }
    } catch (err) {
      // Refreshed while nothing changed.
      if (!(err instanceof TelegramError && err.code === 400 && err.message.includes('not modified'))) throw err;
    }
    return messageId;
  }

  /** Something to read while the answer is prepared, in the message it will replace. */
  private async wait(text: string, messageId?: number): Promise<number> {
    if (!messageId) return (await this.call<{ message_id: number }>('sendMessage', { chat_id: this.saved.chatId, text })).message_id;
    await this.reply({ text }, messageId).catch(() => {});
    return messageId;
  }

  private picture(characterId: number): Promise<Uint8Array<ArrayBuffer> | null> {
    return this.deps.drawCard(characterId, TURNS.length).catch(() => null);
  }

  /** A message with the card's picture, or the text alone when it cannot be had. */
  private async sendCard(text: string, characterId: number, extra: Record<string, unknown>): Promise<{ message_id: number; isPhoto?: boolean }> {
    const bytes = text.length <= MAX_CAPTION ? await this.picture(characterId) : null;
    if (!bytes) return this.send(text, extra);
    try {
      const params = { chat_id: this.saved.chatId, caption: text, reply_markup: KEYBOARD, ...extra };
      const { message_id } = await this.call<{ message_id: number }>('sendPhoto', params, { media: { type: 'photo', bytes, about: {} } });
      this.photos.set(message_id, characterId);
      return { message_id, isPhoto: true };
    } catch (err) {
      // Only when Telegram refuses the picture: after a lost connection the message may have arrived.
      if (!(err instanceof TelegramError) || err.code !== 400) throw err;
      return this.send(text, extra);
    }
  }

  /** Stops the spinner of the button, with a short note when the tap changed nothing. Failing here changes nothing to the answer itself. */
  private async press(pressId: string, data: string, messageId?: number): Promise<void> {
    let isAcked = false;
    const ack = (text?: string) => {
      if (isAcked) return;
      isAcked = true;
      void this.call('answerCallbackQuery', { callback_query_id: pressId, ...(text ? { text } : {}) }).catch(() => {});
    };
    // A long answer must not leave the button spinning.
    const timer = setTimeout(ack, 800);
    try {
      ack((await this.onPress(data, messageId)) || undefined);
    } finally {
      clearTimeout(timer);
      ack();
    }
  }

  /** Resolves to the note shown on top of the chat, if any. */
  private async onPress(data: string, messageId?: number): Promise<string | void> {
    const [choice, ...args] = data.split(':');
    // Another screen takes the place of the home: it must not be written over.
    if (messageId && messageId === this.saved.home?.messageId && !['e', 'G', 'd'].includes(choice)) delete this.saved.home;
    if (choice === 'f' || choice === 'F') return this.settleDigest(choice === 'f', args[0]);
    if (choice === 'L' || choice === 'N' || choice === 'U') return this.settleHabit(choice, args.slice(0, 3).join(':'), Number(args[3]) || 0, messageId);
    if (choice === 'A') return this.openScreen(args[0]);
    if (choice === 'D') return this.offerSpares(args[0], args[1] || '', messageId);
    if (choice === 'm') return this.sellSpares(args[0], messageId);
    if (choice === 'Z') return this.stopGoal(args[0], messageId);
    if (choice === 'M') {
      const isOn = args[0] === '1';
      this.saved.morning = isOn ? { day: new Date().toDateString(), visit: takeVisit(this.deps.getAccounts()) } : { day: '', isOff: true };
      this.save();
      return this.reply({
        text: isOn ? 'Tu recevras ton résumé chaque matin, sans sonnerie.' : 'Tu ne recevras plus le résumé du matin.',
        buttons: [[{ text: isOn ? 'Ne plus recevoir ce résumé' : 'Le recevoir à nouveau', callback_data: `M:${isOn ? 0 : 1}` }]]
      }, messageId);
    }
    if (choice === 'a' || choice === 'r') return this.answer(choice, args[0], args[1]);
    if (choice === 'y' || choice === 'n') return this.settleSale(choice === 'y', args[0], args[1] || 'b', messageId);
    if (choice === 'w' || choice === 'k' || choice === 'l') return this.withdraw(choice, args[0], Number(args[1]), messageId);
    if (choice === 'x') return this.switchTrading(args[0], args[1], args[2] === '1', messageId);
    if (choice === 'b') {
      if (this.isSearching) return 'Recherche déjà en cours.';
      // Takes a while: the other messages must not wait for it.
      void this.searchBargains(args[0]).catch((err) => console.warn('[KyaraPal] Recherche Telegram non envoyée :', messageOf(err)));
      return 'Recherche lancée.';
    }
    if (choice === 'i' || choice === 'o' || choice === 'h') return this.invest(choice, args[0], Number(args[1]), messageId);
    if (choice === 'd') return this.resendRequests();
    if (choice === 'P') {
      if (!args[0] && this.deps.getAccounts().length > 1) return this.reply(this.choose('Analyser la collection de quel compte ?', 'P'), messageId);
      const id = this.snap(args[0])?.account.id;
      return id ? this.startAnalysis(id, messageId) : undefined;
    }
    if (choice === 'S') {
      if (!this.criteria) return 'Recherche expirée : écris-la à nouveau.';
      void this.searchByCriteria(this.criteria, args[0], messageId).catch((err) => console.warn('[KyaraPal] Recherche Telegram non envoyée :', messageOf(err)));
      return;
    }
    if (choice === 'W') return this.offerWithdrawals(args[0], messageId);
    if (choice === 'K') return this.reply(this.chakraStep(args[0], args[1], Number(args[2]) || 0), messageId);
    if (choice === 'J') return this.sendChakra(args[0], messageId);
    if (choice === 'B') return this.runGoal(args[0], args[1], messageId);
    if (choice === 'e') {
      const id = this.snap(args[0])?.account.id;
      return id ? this.showState(id, messageId).then(() => 'À jour.') : undefined;
    }
    if (choice === 'u') return this.reply(this.sales(args[0]), messageId).then(() => 'À jour.');
    if (choice === 'z') return this.reply(this.trading(args[0]), messageId);
    if (choice === 'R') return this.reply(this.tradingSettings(args[0]), messageId);
    if (choice === 'g') {
      const isOn = args[0] === '1';
      delete this.saved.nap;
      if (isOn) this.deps.resumeAll();
      else this.deps.pauseAll();
      await this.reply(this.allPilots(isOn), messageId);
      return isOn ? 'Pilotes lancés.' : 'Pilotes en pause.';
    }
    if (choice === 'X') {
      // `X:accountId:1`, or `X:1` from an older message.
      const [accountId, wanted] = args.length > 1 ? args : [undefined, args[0]];
      const isOn = wanted === '1';
      if (this.deps.isAutoTradeOn() === isOn) return DONE;
      this.deps.setAutoTrade(isOn);
      await this.reply(this.tradingSettings(accountId, isOn), messageId);
      return isOn ? 'Échanges allumés.' : 'Échanges éteints.';
    }
    if (choice === 'G') {
      const snap = this.deps.getAccounts().find((a) => a.account.id === args[0]);
      const isOn = args[1] === '1';
      if (!snap || snap.account.mode === 'manual') return;
      if (Boolean(snap.settings.masterEnabled) === isOn) return DONE;
      this.deps.patchSettings(snap.account.id, { masterEnabled: isOn });
      // The settings may reach the snapshot a moment later: the wanted state is shown at once.
      await this.reply(this.home(snap.account.id, isOn), messageId);
      return `${snap.account.name} : pilote ${isOn ? 'lancé' : 'en pause'}.`;
    }
    if (choice === 't') {
      const reveal = this.saved.reveals?.find((r) => r.id === args[0]);
      // A second tap must not skip a step.
      if (reveal && String(reveal.step) === args[1]) return this.turnCard(reveal, Number(args[2] ?? reveal.step + 1));
      return;
    }
    const [accountId, cardId, value] = choice === 'c' || choice === 'v' ? ['', args[0], ''] : args;
    const card = this.deps.getCatalog().find((c) => Number(c.id) === Number(cardId));
    if (!card) return 'Carte introuvable.';
    if (choice === 'q') return this.quoteSale(accountId, card, messageId);
    if (choice === 'Q') return this.askGoal(args[0] || undefined, card, Number(value) || 0, messageId);
    if (choice === 'V') return this.setGoal(accountId, card, Number(value), messageId);
    if (choice === 'O') return this.planGoal(accountId, card, messageId);
    if (choice === 's') return this.askSale(accountId, card, Number(value), messageId);
    if (choice === 'p') return this.protect(accountId, card, value === '1', messageId);
    if (choice === 'c') return this.reply(this.describeCard(card), messageId);
    if (choice === 'C') return this.reply(this.describeCard(card, accountId), messageId);
    // Under a photo, which cannot become a text.
    if (choice === 'v') return this.reply(this.describeCard(card));
  }

  /** The button carries the wanted state: a second tap changes nothing. */
  private async switchTrading(accountId: string, kind: string, isOn: boolean, messageId?: number): Promise<string | void> {
    const snap = this.deps.getAccounts().find((a) => a.account.id === accountId);
    if (!snap) return;
    const key = kind === 'r' ? 'tradingEnabled' : 'autoMarketEnabled';
    if (Boolean(normalizeSettings(snap.settings)[key]) === isOn) return DONE;
    this.deps.patchSettings(accountId, { [key]: isOn });
    await this.reply(this.tradingSettings(accountId), messageId);
  }

  private async searchBargains(accountId: string): Promise<void> {
    if (this.isSearching || !this.deps.getAccounts().some((a) => a.account.id === accountId)) return;
    this.isSearching = true;
    try {
      const { message_id: messageId } = await this.call<{ message_id: number }>('sendMessage', { chat_id: this.saved.chatId, text: 'Je cherche des cartes sous-évaluées sur le marché…' });
      let reply: Reply;
      try {
        this.bargains = { id: randomText(6), accountId, at: Date.now(), ...(await this.deps.findBargains(accountId)) };
        reply = bargainsReply(this.bargains, this.nameIfMany(accountId));
      } catch (err) {
        reply = { text: `Recherche impossible : ${messageOf(err)}` };
      }
      await this.reply(reply, messageId);
    } finally {
      this.isSearching = false;
    }
  }

  /** i: an offer is chosen. h: back to the list. o: it is bought, then resold by the pilot. */
  private async invest(choice: 'i' | 'o' | 'h', listId: string, index: number, messageId?: number): Promise<string | void> {
    const list = this.bargains?.id === listId && Date.now() - this.bargains.at < BARGAINS_MS ? this.bargains : null;
    const snap = this.deps.getAccounts().find((a) => a.account.id === list?.accountId);
    if (!list || !snap) return this.reply({ text: "Cette liste n'est plus à jour. Renvoie /trading pour chercher à nouveau." }, messageId);
    if (choice === 'h') return this.reply(bargainsReply(list, this.nameIfMany(list.accountId)), messageId);
    const row = list.rows[index];
    // A second tap on the same button: never two purchases.
    if (!row || row.isTaken) return DONE;
    if (choice === 'i') return this.reply(confirmBargainReply(list, index, snap, this.deps.getAccounts().length > 1), messageId);

    row.isTaken = true;
    const who = this.who(list.accountId);
    await this.reply({ text: `${who}Achat de ${row.name}…` }, messageId).catch(() => {});
    const { listingId, characterId, name, rarity, buyPrice, targetResalePrice } = row;
    const failure = await this.deps
      .sendCommand(list.accountId, { type: 'km:cmd:invest', listingId, characterId, name, rarity, price: buyPrice, target: targetResalePrice! })
      .catch(messageOf);
    await this.reply({
      text: failure
        ? `${who}Achat de ${name} non confirmé : ${failure} Vérifie avec /trading.`
        : `${who}${name} achetée à ${chakra(buyPrice)}. Revente visée ${chakra(targetResalePrice!)} : suis-la avec /trading.`,
      buttons: list.rows.some((r) => !r.isTaken) ? [[{ text: 'Voir les autres offres', callback_data: `h:${listId}` }]] : []
    }, messageId);
  }

  private async offerWithdrawals(accountId?: string, messageId?: number): Promise<void> {
    const snap = this.snap(accountId);
    if (!snap) return;
    const list = { id: randomText(6), accountId: snap.account.id, rows: listWithdrawals([snap]) };
    this.withdrawals = list;
    const reply = withdrawalsReply(list.rows, list.id, false, `u:${snap.account.id}`);
    await this.reply({ ...reply, text: this.header(snap, reply.text) }, messageId);
  }

  /** w: a listing is chosen. l: it stays. k: it is taken down, and its card protected from the pilot. */
  private async withdraw(choice: 'w' | 'k' | 'l', listId: string, index: number, messageId?: number): Promise<string | void> {
    const list = this.withdrawals?.id === listId ? this.withdrawals : null;
    // A second tap on the same button: the first result must stay on screen.
    if (list?.isDone) return DONE;
    if (choice === 'l') return this.offerWithdrawals(list?.accountId, messageId);
    const row = list?.rows[index];
    const snap = this.deps.getAccounts().find((a) => a.account.id === row?.accountId);
    if (!list || !row || !snap) return this.reply({ text: "Cette liste n'est plus à jour. Renvoie /retirer." }, messageId);
    if (choice === 'w') return this.reply(confirmWithdrawalReply(row, listId, index, this.deps.getAccounts().length > 1), messageId);

    list.isDone = true;
    if (!listWithdrawals([snap]).some((r) => r.listingId === row.listingId)) {
      return this.reply({ text: `${row.name} n'est plus en vente. Renvoie /retirer pour voir les annonces du moment.` }, messageId);
    }
    const who = this.who(row.accountId);
    await this.reply({ text: `${who}Retrait de ${row.name}…` }, messageId).catch(() => {});
    // Protected first: the pilot must not list it again in between.
    const isPinned = snap.pinnedCards.some((id) => Number(id) === row.characterId);
    const failure = (isPinned ? null : await this.deps.sendCommand(row.accountId, { type: 'km:cmd:toggle-pin', characterId: row.characterId }))
      ?? (await this.deps.sendCommand(row.accountId, { type: 'km:cmd:cancel-listing', listingId: row.listingId, name: row.name }));
    await this.reply({
      text: failure
        ? `${who}Retrait de ${row.name} non confirmé : ${failure} Vérifie avec /ventes.`
        : `${who}${row.name} n'est plus en vente, et elle est protégée.`,
      buttons: failure ? [] : [[{ text: 'Voir la carte', callback_data: `C:${row.accountId}:${row.characterId}` }]]
    }, messageId);
  }

  private async askSale(accountId: string, card: CatalogCard, price: number, messageId?: number): Promise<void> {
    const accounts = this.deps.getAccounts();
    const account = accounts.find((a) => a.account.id === accountId)?.account;
    if (!account || !Number.isInteger(price) || price <= 0) return;
    const id = randomText(6);
    this.sale = { id, accountId, card, options: { b: { price, hours: 12 } }, at: Date.now() };
    await this.reply({
      text: [
        `${tag(account.name, accounts.length > 1)}Mettre ${card.name} en vente à ${chakra(price)} ?`,
        `Tu recevras ${chakra(computeNetProceeds(price))} une fois les frais déduits. L'annonce dure 12 heures.`
      ].filter(Boolean).join('\n'),
      buttons: [[{ text: 'Annuler', callback_data: `n:${id}` }, { style: 'success', text: 'Mettre en vente', callback_data: `y:${id}` }]]
    }, messageId);
  }

  /** The market's prices for a copy, then a choice between selling at the best price or quickly. */
  private async quoteSale(accountId: string, card: CatalogCard, messageId?: number): Promise<string | void> {
    const accounts = this.deps.getAccounts();
    const row = listCardAccounts(Number(card.id), accounts).find((r) => r.accountId === accountId);
    if (!row) return;
    messageId = await this.wait(`Je regarde le marché pour ${card.name}…`, messageId);
    let quote: SaleQuote;
    try {
      quote = await this.deps.quoteSale(accountId, Number(card.id));
    } catch (err) {
      return this.reply({ text: `${card.name} ne peut pas être vendue : ${messageOf(err)}`, buttons: [[{ text: 'Voir la carte', callback_data: `C:${accountId}:${card.id}` }]] }, messageId);
    }
    const id = randomText(6);
    const options = { b: { price: quote.best, hours: 48 }, ...(quote.quick < quote.best ? { q: { price: quote.quick, hours: 12 } } : {}) };
    this.sale = { id, accountId, card, options, at: Date.now() };
    const market = [quote.median && `prix habituel ${chakra(quote.median)}`, quote.lowest && `la moins chère en vente ${chakra(quote.lowest)}`].filter(Boolean).join(', ');
    const line = (label: string, { price, hours }: { price: number; hours: number }) =>
      `${label} : ${chakra(price)}, annonce de ${hours} h. Tu recevras ${chakra(computeNetProceeds(price))}.`;
    await this.reply({
      text: [
        `${tag(row.accountName, accounts.length > 1)}Vendre ${card.name} ?`,
        row.owned - row.listed.length <= 1 ? "C'est ton dernier exemplaire : une fois vendue, elle quitte ta collection." : '',
        market ? market[0].toUpperCase() + market.slice(1) + '.' : '',
        '',
        line('Meilleur prix', options.b),
        options.q ? line('Vente rapide', options.q) : ''
      ].filter((l, i) => l || i === 3).join('\n'),
      buttons: [
        [{ style: 'success', text: `Meilleur prix, ${chakra(options.b.price)}`, callback_data: `y:${id}:b` }],
        ...(options.q ? [[{ text: `Vente rapide, ${chakra(options.q.price)}`, callback_data: `y:${id}:q` }]] : []),
        [{ text: 'Annuler', callback_data: `n:${id}` }]
      ]
    }, messageId);
  }

  private async settleSale(isConfirmed: boolean, id: string, kind: string, messageId?: number): Promise<string | void> {
    const sale = this.sale?.id === id ? this.sale : null;
    if (sale) this.sale = null;
    if (!sale || Date.now() - sale.at > CONFIRM_MS) {
      // A second tap on the same button lands here too: the first result must stay on screen.
      if (!sale) return DONE;
      return this.reply({ text: "Trop tard pour confirmer cette vente : rien n'a été mis en vente.", buttons: [[{ text: 'Voir la carte', callback_data: `C:${sale.accountId}:${sale.card.id}` }]] }, messageId);
    }
    const option = sale.options[kind];
    if (!isConfirmed || !option) return this.reply(this.describeCard(sale.card, sale.accountId), messageId);
    const { price, hours } = option;
    const who = this.who(sale.accountId);
    await this.reply({ text: `${who}Mise en vente de ${sale.card.name}…` }, messageId).catch(() => {});
    const failure = await this.deps.sendCommand(sale.accountId, { type: 'km:cmd:single-sell', characterId: Number(sale.card.id), price, durationHours: hours, allowLast: true });
    await this.reply({
      text: failure ? `${who}${sale.card.name} n'est pas en vente : ${failure}` : `${who}${sale.card.name} est en vente à ${chakra(price)} pendant ${hours} h. Si elle ne part pas, touche Vendre à nouveau sur sa fiche.`,
      buttons: [[{ text: 'Voir la carte', callback_data: `C:${sale.accountId}:${sale.card.id}` }]]
    }, messageId);
  }

  private async protect(accountId: string, card: CatalogCard, isWanted: boolean, messageId?: number): Promise<string | void> {
    const snap = this.deps.getAccounts().find((a) => a.account.id === accountId);
    if (!snap) return;
    const characterId = Number(card.id);
    // The command flips the protection: a second tap must not undo the first.
    const isPinned = snap.pinnedCards.some((id) => Number(id) === characterId);
    if (isPinned === isWanted) return DONE;
    const failure = await this.deps.sendCommand(accountId, { type: 'km:cmd:toggle-pin', characterId });
    if (failure) await this.send(`${card.name} : ${failure}`);
    else await this.reply(this.describeCard(card, accountId), messageId);
  }

  private async answer(choice: 'a' | 'r', id: string, amount: string): Promise<string | void> {
    const [slot, entry] = Object.entries(this.saved.sent || {}).find(([, e]) => e.id === id) || [];
    if (!slot || !entry) return 'Demande déjà traitée.';
    const row = listApprovals(this.deps.getAccounts()).pending.find((r) => slotOf(r) === slot);
    if (!row) return this.close(slot, entry, OUTDATED);
    this.answering.add(slot);
    try {
      // Without its buttons meanwhile: the player sees the tap was taken, and cannot tap again.
      const request = this.describe(row);
      await this.edit(entry, `${request}\n\n${choice === 'a' ? 'Acceptation' : 'Refus'} en cours…`);
      entry.text = request;
      // The button carries the amount the player saw: another one is never accepted unseen.
      const failure = String(row.amount) === amount
        ? await this.decide(row, choice === 'a')
        : 'le montant vient de changer, vérifie-le.';
      if (failure) {
        await this.edit(entry, `${request}\n\nPas fait : ${failure}`, row);
        // The next sync compares the request alone, and so leaves the reason on screen.
        entry.text = request;
        this.save();
      } else {
        await this.close(slot, entry, choice === 'r' ? 'Refusé.' : row.kind === 'buy' ? 'Accepté, carte achetée.' : 'Accepté. Le pilote le fait à son prochain passage.');
        const isTime = noteAnswer(this.saved.habits ??= {}, row, choice === 'a');
        this.save();
        if (isTime) await this.offerHabit(row);
      }
    } finally {
      this.answering.delete(slot);
    }
  }

  private describe(row: ApprovalRow): string {
    return [
      `${tag(row.accountName, this.deps.getAccounts().length > 1)}${requestLabel(row)}`,
      `${row.name}, ${RARITY[row.rarity] || row.rarity}`,
      row.target ? `Ton exemplaire est mis en vente à ${chakra(row.target)} ou plus` : ''
    ].filter(Boolean).join('\n');
  }

  /** `[Second] ` once there are several accounts, else nothing. */
  private who(accountId: string): string {
    const name = this.nameIfMany(accountId);
    return name ? `[${name}] ` : '';
  }

  private nameIfMany(accountId: string): string | undefined {
    const accounts = this.deps.getAccounts();
    return accounts.length > 1 ? accounts.find((a) => a.account.id === accountId)?.account.name : undefined;
  }


  private buttons(id: string, row: ApprovalRow) {
    return {
      inline_keyboard: [[
        { style: 'danger', text: 'Refuser', callback_data: `r:${id}:${row.amount}` },
        { style: 'success', text: 'Accepter', callback_data: `a:${id}:${row.amount}` }
      ]]
    };
  }

  private send(text: string, extra: Record<string, unknown> = {}): Promise<{ message_id: number }> {
    return this.call('sendMessage', { chat_id: this.saved.chatId, text: text.slice(0, 4_000), reply_markup: KEYBOARD, ...extra });
  }

  /** Without a row, the buttons go away. */
  private async edit(entry: SentRequest, text: string, row?: ApprovalRow): Promise<void> {
    try {
      await this.call(entry.isPhoto ? 'editMessageCaption' : 'editMessageText', {
        chat_id: this.saved.chatId,
        message_id: entry.messageId,
        ...(entry.isPhoto ? { caption: text } : { text }),
        reply_markup: row ? this.buttons(entry.id, row) : { inline_keyboard: [] }
      });
    } catch (err) {
      // 400: the player deleted the message, or it already reads like this.
      if (!(err instanceof TelegramError) || err.code !== 400) throw err;
    }
    entry.text = text;
  }

  private async close(slot: string, entry: SentRequest, outcome: string): Promise<void> {
    await this.edit(entry, `${entry.text.split('\n\n')[0]}\n\n${outcome}`);
    delete this.saved.sent?.[slot];
    this.save();
  }

  private setErrors(next: { poll?: string | null; send?: string | null }): void {
    const before = this.pollError || this.sendError;
    if (next.poll !== undefined) this.pollError = next.poll;
    if (next.send !== undefined) this.sendError = next.send;
    if ((this.pollError || this.sendError) !== before) this.deps.onStatus();
  }

  private save(): void {
    if (this.saved.token) this.deps.writeSaved(this.saved);
  }

  /** The clips of one reveal have a folder of their own. */
  private dropClips(reveal: Reveal): void {
    if (reveal.clips?.length) this.deps.dropClipFolder?.(reveal.clips[0].file);
  }

  private async call<T>(
    method: string,
    params: Record<string, unknown>,
    opts: { token?: string; signal?: AbortSignal; timeoutMs?: number; media?: Media | null } = {}
  ): Promise<T> {
    const signals = [AbortSignal.timeout(opts.timeoutMs ?? (opts.media ? 90_000 : 20_000))];
    if (opts.signal) signals.push(opts.signal);
    let body: ApiReply<T>;
    try {
      const res = await this.deps.fetchImpl(`${API}/bot${opts.token ?? this.token}/${method}`, {
        method: 'POST',
        ...(opts.media ? { body: mediaForm(params, opts.media) } : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(params) }),
        signal: AbortSignal.any(signals)
      });
      body = (await res.json()) as ApiReply<T>;
    } catch {
      // The original error may quote the address, which contains the token.
      throw new TelegramError(0, 'Telegram est injoignable. Vérifie ta connexion internet.');
    }
    if (body.ok) return body.result as T;
    const code = Number(body.error_code) || 0;
    throw new TelegramError(
      code,
      code === 401 || (code === 404 && method === 'getMe') ? 'Telegram refuse cette clé. Vérifie-la dans BotFather.'
        : code === 409 ? 'Ce bot est déjà utilisé par un autre programme. Crée un bot réservé à KyaraPal.'
        : `Telegram a répondu : ${body.description || 'erreur inconnue'}`,
      Number(body.parameters?.retry_after) || 0
    );
  }
}
