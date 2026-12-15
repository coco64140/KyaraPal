import QRCode from 'qrcode';
import { computeNetProceeds } from '../../../src/lib/analytics/fees';
import { normalizeSettings, type KyaraSettings } from '../../../src/types/settings';
import type { CardPrices, ExtensionCommand, SaleQuote } from '../../../src/types/messages';
import { chakra, plural } from '../shared/format';
import type { AccountSnapshot, CatalogCard, TelegramStatus } from '../shared/types';
import { listApprovals, requestLabel, type ApprovalRow } from '../renderer/approvals-report';
import { buildDealsReport } from '../renderer/deals-report';
import { takeVisit, type Visit } from '../renderer/away-report';
import { bargainsReply, cardReply, findPotential, potentialReply, tag, confirmBargainReply, confirmWithdrawalReply, listWithdrawals, matchesReply, RARITY, salesReply, stateReply, tradingReply, withdrawalsReply, type Bargains, type CardPrice, type Reply, type Withdrawal } from './telegram-replies';
import { findCards, hasCriteria, listCardAccounts, parseCardCriteria, simplify, type CardCriteria } from '../renderer/card-report';
import type { Clip } from './opening-film';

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
/** The first six are the buttons under the chat. `old`: the label an older keyboard may still send. */
const COMMANDS = [
  { command: 'etat', label: 'Résumé', old: 'État', description: 'Où en sont tes comptes' },
  { command: 'demandes', label: 'À valider', old: 'Demandes', description: 'Les demandes du pilote qui attendent ta réponse' },
  { command: 'ventes', label: 'Ventes', description: 'Tes annonces et tes dernières ventes' },
  { command: 'trading', label: 'Trading', description: 'Tes trades, et des cartes sous-évaluées à acheter' },
  { command: 'carte', label: 'Chercher', old: 'Carte', description: 'Chercher une carte par nom, rareté ou prix' },
  { command: 'pilotes', label: 'Pilotes', description: 'Lancer ou mettre en pause les pilotes' },
  { command: 'retirer', label: 'Retirer', description: 'Retirer une carte de la vente' },
  { command: 'analyse', label: 'Analyse', description: 'Tes légendaires et mythiques qui se vendent bien au-dessus de leur prix habituel' },
  { command: 'pause', label: 'Pause', description: 'Mettre tous les pilotes en pause' },
  { command: 'lancer', label: 'Lancer', description: 'Lancer tous les pilotes' }
];
const BUTTONS = COMMANDS.slice(0, 6);
const HELP = [
  'Les boutons sous la discussion :',
  ...BUTTONS.map((c) => `${c.label} : ${c.description}`),
  '',
  "Écris le nom d'une carte pour la chercher, même sans les accents.",
  'Ou des critères, dans ta collection : mythique, au-dessus de 1000, légendaire sous 500…'
].join('\n');
/** Cards listed by a search with criteria, and cards priced live for it. */
const MAX_FOUND = 15;
const MAX_PRICED = 60;
const RARITY_ORDER = 'MLERUC';
const MENU = COMMANDS.map(({ command, description }) => ({ command, description }));
/** Fixed buttons under the chat. Telegram sends their label as an ordinary message. */
const KEYBOARD = {
  // Three per row: four labels get cut on a phone.
  keyboard: [BUTTONS.slice(0, 3), BUTTONS.slice(3)].map((row) => row.map((c) => ({ text: c.label }))),
  resize_keyboard: true,
  is_persistent: true,
  input_field_placeholder: "Nom d'une carte, ou un bouton"
};
const DONE = 'Déjà fait.';
const refresh = (data: string) => [{ text: 'Actualiser', callback_data: data }];
const pilotsReply = (isOn: boolean): Reply => isOn
  ? { text: 'Les pilotes sont lancés.', buttons: [[{ text: 'Mettre en pause', callback_data: 'g:0' }]] }
  : { text: 'Tous les pilotes sont en pause.', buttons: [[{ text: 'Relancer', callback_data: 'g:1' }]] };
const OUTDATED = "Cette demande n'est plus d'actualité.";

/** The message sent for one request. `text` is what it shows now. */
interface SentRequest {
  id: string;
  messageId: number;
  text: string;
}

/** What was already reported about an account, so that each event is told once. */
interface Watch {
  isOnline?: boolean;
  isStuck?: boolean;
  lastPullAt?: number;
  /** Purchases chosen here whose sale was announced: a new listing at a lower price is not told again. */
  listedDeals?: string[];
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
  watch?: Record<string, Watch>;
  reveals?: Reveal[];
}

interface Update {
  update_id: number;
  message?: { date: number; text?: string; chat: { id: number; type: string } };
  callback_query?: { id: string; data?: string; from: { id: number }; message?: { message_id: number } };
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
  private sale: { id: string; accountId: string; card: CatalogCard; options: Record<string, { price: number; hours: number }>; at: number } | null = null;
  /** The last list of listings shown to be taken back. */
  private withdrawals: { id: string; rows: Withdrawal[]; isDone?: boolean } | null = null;
  private bargains: Bargains | null = null;
  private isSearching = false;
  private isAnalysing = false;
  private readonly offlineSince = new Map<string, number>();
  /** Requests being answered: their message must not change meanwhile. */
  private readonly answering = new Set<string>();

  constructor(private readonly deps: TelegramDeps) {
    const saved = deps.readSaved();
    this.saved = saved && typeof saved === 'object' ? (saved as Saved) : {};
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
      let isFirst = true;
      // Oldest first, so that the newest request is the last message of the chat.
      for (const row of pending.reverse()) {
        if (signal.aborted) return;
        const slot = slotOf(row);
        const entry = sent[slot];
        const text = this.describe(row);
        if (this.answering.has(slot) || entry?.text === text || (!entry && secrets.has(Number(row.characterId)))) continue;
        if (entry) {
          await this.edit(entry, text, row);
        } else {
          if (!isFirst) await sleep(this.deps.sendGapMs ?? 1_100, signal);
          const id = randomText(6);
          // One sound for a whole batch.
          const message = await this.send(text, { reply_markup: this.buttons(id, row), disable_notification: !isFirst });
          isFirst = false;
          if (signal.aborted) return;
          sent[slot] = { id, messageId: message.message_id, text };
        }
        this.save();
      }
      await this.sendReveals();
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
        await this.send(about(`${row.name} est en vente à ${chakra(row.price)}.\nAchetée ${chakra(row.paid)}, gain prévu ${row.gain > 0 ? '+' : ''}${chakra(row.gain)} après les frais.`));
        told.push(row.id);
        watch.listedDeals = told;
        this.save();
      }
      if (watch.listedDeals) watch.listedDeals = told;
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
      if (this.saved.chatId && press.from.id === this.saved.chatId) await this.press(press.id, press.data || '', press.message?.message_id);
      return;
    }
    if (!message?.text || message.chat.type !== 'private') return;
    const text = message.text.trim();
    const pressed = COMMANDS.find((c) => c.label === text || c.old === text);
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
    if (command === '/pause') {
      this.deps.pauseAll();
      await this.reply(this.pilots(() => false));
    } else if (command === '/lancer') {
      if (Date.now() / 1_000 - message.date > STALE_ORDER_SEC) {
        await this.send("Le PC était injoignable quand tu as envoyé /lancer. Rien n'a changé : renvoie-le si tu le veux toujours.");
      } else {
        this.deps.resumeAll();
        await this.reply(this.pilots(() => true));
      }
    } else if (command === '/pilotes') {
      await this.reply(this.pilots());
    } else if (command === '/etat') {
      await this.showState();
    } else if (command === '/demandes') {
      await this.resendRequests();
    } else if (command === '/ventes') {
      await this.reply(this.sales());
    } else if (command === '/trading') {
      await this.reply(this.trading());
    } else if (command === '/analyse') {
      void this.analyseCollection().catch((err) => console.warn('[KyaraPal] Analyse Telegram non envoyée :', messageOf(err)));
    } else if (command === '/retirer') {
      await this.offerWithdrawals();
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

  /** Sends the waiting requests again at the bottom of the chat, and removes their older messages. */
  private async resendRequests(): Promise<void> {
    if (!listApprovals(this.deps.getAccounts()).pending.length) {
      await this.send('Aucune demande en attente.');
      return;
    }
    const old = Object.values(this.saved.sent || {});
    this.saved.sent = {};
    this.save();
    for (const entry of old) {
      await this.call('deleteMessage', { chat_id: this.saved.chatId, message_id: entry.messageId }).catch(() => {});
    }
    await this.sync();
  }

  private async searchCard(query: string): Promise<void> {
    const catalog = this.deps.getCatalog();
    const criteria = parseCardCriteria(query);
    if (catalog.length && hasCriteria(criteria)) return this.searchByCriteria(criteria);
    const found = findCards(catalog, this.deps.getAccounts(), query);
    if (!catalog.length) await this.send("Le catalogue n'est pas encore chargé. Réessaie dans quelques minutes.");
    else if (!found.length) await this.send(`Aucune carte ne correspond à « ${query.slice(0, 40)} ». Essaie une partie du nom, sans te soucier des accents.`);
    else await this.reply(found.length === 1 ? this.describeCard(found[0]) : matchesReply(found));
  }

  /** Since the last look, then the next look starts from now. */
  private async showState(messageId?: number): Promise<void> {
    const waiting = listApprovals(this.deps.getAccounts()).pending.length;
    const buttons = [...(waiting ? [[{ text: `Voir ${waiting > 1 ? `les ${waiting} demandes` : 'la demande'}`, callback_data: 'd' }]] : []), refresh('e')];
    await this.reply({ text: stateReply(this.deps.getAccounts(), this.saved.visit), buttons }, messageId);
    this.saved.visit = takeVisit(this.deps.getAccounts());
    this.save();
  }

  private sales(): Reply {
    const canWithdraw = listWithdrawals(this.deps.getAccounts()).length > 0;
    return { text: salesReply(this.deps.getAccounts()), buttons: [...(canWithdraw ? [[{ text: 'Retirer une carte de la vente', callback_data: 'l:' }]] : []), refresh('u')] };
  }

  /** `wantsExchanges`: the state just asked for, shown before the config is read back. */
  private trading(wantsExchanges?: boolean): Reply {
    const accounts = this.deps.getAccounts();
    const reply = tradingReply(accounts);
    // Exchanges need two accounts at least.
    const isOn = wantsExchanges ?? this.deps.isAutoTradeOn();
    const exchanges = accounts.length > 1;
    return {
      text: exchanges ? `${reply.text}\n\nÉchanges entre tes comptes : ${isOn ? 'allumés' : 'éteints'}` : reply.text,
      buttons: [
        ...(reply.buttons || []),
        ...(exchanges ? [[{ text: `${isOn ? 'Éteindre' : 'Allumer'} les échanges entre comptes`, callback_data: `X:${isOn ? 0 : 1}` }]] : []),
        [{ text: 'Analyser ma collection', callback_data: 'P' }],
        refresh('z')
      ]
    };
  }

  /** The player's cards that meet the criteria, dearest first. Missing prices are read on the market. */
  private async searchByCriteria(c: CardCriteria): Promise<void> {
    const accounts = this.deps.getAccounts();
    const owned = new Set(accounts.flatMap((a) => (a.ownedIds || []).map(Number)));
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
      await this.send(`Aucune carte de ta collection ne correspond (${label}).`);
      return;
    }

    const { message_id: messageId } = await this.call<{ message_id: number }>('sendMessage', { chat_id: this.saved.chatId, text: 'Je regarde les prix…' });
    const prices = new Map<number, number | null>();
    for (const card of cards) {
      const known = this.deps.getPrice(Number(card.id));
      prices.set(Number(card.id), known?.median ?? known?.lowest ?? null);
    }
    // shortcut: the rarest cards are priced first, past MAX_PRICED the others keep their recorded price.
    const missing = cards.map((card) => Number(card.id)).filter((id) => prices.get(id) === null).slice(0, MAX_PRICED);
    const reader = accounts.find((a) => !a.needsLogin && (a.ownedIds || []).length);
    if (missing.length && reader) {
      const live = await this.deps.cardPrices(reader.account.id, missing).catch(() => ({} as Record<number, CardPrices>));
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
      text: [
        found.length
          ? `${plural(found.length, 'carte')} de ta collection (${label}).${found.length > MAX_FOUND ? ` Voici les ${MAX_FOUND} plus chères.` : ''}`
          : `Aucune carte de ta collection ne correspond (${label}).`,
        unpriced ? `${plural(unpriced, 'carte')} sans prix connu, laissée${unpriced > 1 ? 's' : ''} de côté.` : '',
        found.length ? 'Touche une carte pour la voir ou la vendre.' : ''
      ].filter(Boolean).join('\n'),
      buttons: found.slice(0, MAX_FOUND).map((card) => [{
        text: `${card.name}, ${RARITY[card.rarity] || card.rarity}, ${priceOf(card)}${accounts.length > 1 ? ` [${this.ownersOf(Number(card.id))}]` : ''}`,
        callback_data: `c:${card.id}`
      }])
    }, messageId);
  }

  /** The player's legendaries and mythics, priced live, the rarest first. */
  private async analyseCollection(): Promise<void> {
    if (this.isAnalysing) return;
    const accounts = this.deps.getAccounts();
    const reader = accounts.find((a) => !a.needsLogin && (a.ownedIds || []).length);
    if (!reader) {
      await this.send("Aucun compte connecté : reconnecte-toi sur KyaraPal pour lancer l'analyse.");
      return;
    }
    const pinnedEverywhere = (id: number) => accounts
      .filter((a) => (a.ownedIds || []).some((o) => Number(o) === id))
      .every((a) => a.pinnedCards.some((p) => Number(p) === id));
    const owned = new Set(accounts.flatMap((a) => (a.ownedIds || []).map(Number)));
    // shortcut: past MAX_PRICED cards the commonest legendaries are not analysed, raise it if collections grow.
    const cards = this.deps.getCatalog()
      .filter((c) => (c.rarity === 'M' || c.rarity === 'L') && owned.has(Number(c.id)) && !pinnedEverywhere(Number(c.id)))
      .sort((a, b) => RARITY_ORDER.indexOf(a.rarity) - RARITY_ORDER.indexOf(b.rarity))
      .slice(0, MAX_PRICED);
    if (!cards.length) {
      await this.send("Tu n'as aucune légendaire ou mythique à vendre (les cartes protégées sont laissées de côté).");
      return;
    }
    this.isAnalysing = true;
    try {
      const { message_id: messageId } = await this.call<{ message_id: number }>('sendMessage', {
        chat_id: this.saved.chatId, text: `J'analyse ${plural(cards.length, 'carte')} sur le marché, ça prend un moment…`
      });
      let reply: Reply;
      try {
        const prices = await this.deps.cardPrices(reader.account.id, cards.map((c) => Number(c.id)));
        reply = potentialReply(findPotential(cards, prices), Object.keys(prices).length, accounts.length > 1 ? (card) => this.ownersOf(Number(card.id)) : undefined);
      } catch (err) {
        reply = { text: `Analyse impossible : ${messageOf(err)}` };
      }
      await this.reply(reply, messageId);
    } finally {
      this.isAnalysing = false;
    }
  }

  private describeCard(card: CatalogCard): Reply {
    return cardReply(card, this.deps.getAccounts(), this.deps.getPrice(Number(card.id)));
  }

  /** Shows the reply in place of the message pressed, or as a new message. */
  private async reply({ text, buttons = [] }: Reply, messageId?: number): Promise<void> {
    const reply_markup = { inline_keyboard: buttons };
    if (messageId) {
      await this.call('editMessageText', { chat_id: this.saved.chatId, message_id: messageId, text, reply_markup }).catch((err) => {
        // Refreshed while nothing changed.
        if (!(err instanceof TelegramError && err.code === 400 && err.message.includes('not modified'))) throw err;
      });
    } else await this.send(text, buttons.length ? { reply_markup } : {});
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
      if (this.isAnalysing) return 'Analyse déjà en cours.';
      // Takes a while: the other messages must not wait for it.
      void this.analyseCollection().catch((err) => console.warn('[KyaraPal] Analyse Telegram non envoyée :', messageOf(err)));
      return 'Analyse lancée.';
    }
    if (choice === 'e') return this.showState(messageId).then(() => 'À jour.');
    if (choice === 'u') return this.reply(this.sales(), messageId).then(() => 'À jour.');
    if (choice === 'z') return this.reply(this.trading(), messageId).then(() => 'À jour.');
    if (choice === 'g') {
      const isOn = args[0] === '1';
      if (isOn) this.deps.resumeAll();
      else this.deps.pauseAll();
      return this.reply(this.pilots(() => isOn), messageId);
    }
    if (choice === 'X') {
      const isOn = args[0] === '1';
      if (this.deps.isAutoTradeOn() === isOn) return DONE;
      this.deps.setAutoTrade(isOn);
      await this.reply(this.trading(isOn), messageId);
      return isOn ? 'Échanges allumés.' : 'Échanges éteints.';
    }
    if (choice === 'G') {
      const snap = this.deps.getAccounts().find((a) => a.account.id === args[0]);
      const isOn = args[1] === '1';
      if (!snap || snap.account.mode === 'manual') return;
      if (Boolean(snap.settings.masterEnabled) === isOn) return DONE;
      this.deps.patchSettings(snap.account.id, { masterEnabled: isOn });
      // The settings may reach the snapshot a moment later: the wanted state is shown at once.
      return this.reply(this.pilots((a) => (a.account.id === snap.account.id ? isOn : undefined)), messageId);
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
    if (choice === 's') return this.askSale(accountId, card, Number(value), messageId);
    if (choice === 'p') return this.protect(accountId, card, value === '1', messageId);
    if (choice === 'c') return this.reply(this.describeCard(card), messageId);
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
    await this.reply(this.trading(), messageId);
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

  private async offerWithdrawals(messageId?: number): Promise<void> {
    const accounts = this.deps.getAccounts();
    this.withdrawals = { id: randomText(6), rows: listWithdrawals(accounts) };
    await this.reply(withdrawalsReply(this.withdrawals.rows, this.withdrawals.id, accounts.length > 1), messageId);
  }

  /** w: a listing is chosen. l: it stays. k: it is taken down, and its card protected from the pilot. */
  private async withdraw(choice: 'w' | 'k' | 'l', listId: string, index: number, messageId?: number): Promise<string | void> {
    const list = this.withdrawals?.id === listId ? this.withdrawals : null;
    // A second tap on the same button: the first result must stay on screen.
    if (list?.isDone) return DONE;
    if (choice === 'l') return this.offerWithdrawals(messageId);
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
      buttons: failure ? [] : [[{ text: 'Voir la carte', callback_data: `c:${row.characterId}` }]]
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
      buttons: [[{ text: 'Annuler', callback_data: `n:${id}` }, { text: 'Mettre en vente', callback_data: `y:${id}` }]]
    }, messageId);
  }

  /** The market's prices for a copy, then a choice between selling at the best price or quickly. */
  private async quoteSale(accountId: string, card: CatalogCard, messageId?: number): Promise<string | void> {
    const accounts = this.deps.getAccounts();
    const row = listCardAccounts(Number(card.id), accounts).find((r) => r.accountId === accountId);
    if (!row) return;
    await this.reply({ text: `Je regarde le marché pour ${card.name}…` }, messageId).catch(() => {});
    let quote: SaleQuote;
    try {
      quote = await this.deps.quoteSale(accountId, Number(card.id));
    } catch (err) {
      return this.reply({ text: `${card.name} ne peut pas être vendue : ${messageOf(err)}`, buttons: [[{ text: 'Voir la carte', callback_data: `c:${card.id}` }]] }, messageId);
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
        [{ text: `Meilleur prix, ${chakra(options.b.price)}`, callback_data: `y:${id}:b` }],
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
      return this.reply({ text: "Trop tard pour confirmer cette vente : rien n'a été mis en vente.", buttons: [[{ text: 'Voir la carte', callback_data: `c:${sale.card.id}` }]] }, messageId);
    }
    const option = sale.options[kind];
    if (!isConfirmed || !option) return this.reply(this.describeCard(sale.card), messageId);
    const { price, hours } = option;
    const who = this.who(sale.accountId);
    await this.reply({ text: `${who}Mise en vente de ${sale.card.name}…` }, messageId).catch(() => {});
    const failure = await this.deps.sendCommand(sale.accountId, { type: 'km:cmd:single-sell', characterId: Number(sale.card.id), price, durationHours: hours, allowLast: true });
    await this.reply({
      text: failure ? `${who}${sale.card.name} n'est pas en vente : ${failure}` : `${who}${sale.card.name} est en vente à ${chakra(price)} pendant ${hours} h. Si elle ne part pas, touche Vendre à nouveau sur sa fiche.`,
      buttons: [[{ text: 'Voir la carte', callback_data: `c:${sale.card.id}` }]]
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
    else await this.reply(this.describeCard(card), messageId);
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
        ? await this.deps.sendCommand(row.accountId, {
            type: 'km:cmd:decide-approval', kind: row.kind, characterId: row.characterId, amount: row.amount, decision: choice === 'a' ? 'accept' : 'refuse'
          })
        : 'le montant vient de changer, vérifie-le.';
      if (failure) {
        await this.edit(entry, `${request}\n\nPas fait : ${failure}`, row);
        // The next sync compares the request alone, and so leaves the reason on screen.
        entry.text = request;
        this.save();
      } else await this.close(slot, entry, choice === 'r' ? 'Refusé.' : row.kind === 'buy' ? 'Accepté, carte achetée.' : 'Accepté. Le pilote le fait à son prochain passage.');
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

  /**
   * Where each pilot stands, with a button per account to start or stop it, and two for all of them.
   * `wanted`: the state just asked for, shown before the snapshot catches up.
   */
  private pilots(wanted: (a: AccountSnapshot) => boolean | undefined = () => undefined): Reply {
    const accounts = this.deps.getAccounts();
    const isOn = (a: AccountSnapshot) => a.account.mode !== 'manual' && (wanted(a) ?? Boolean(a.settings.masterEnabled));
    if (accounts.length <= 1) return pilotsReply(accounts.some(isOn));
    return {
      text: accounts.map((a) => `[${a.account.name}] ${a.account.mode === 'manual' ? 'sans pilote' : isOn(a) ? 'pilote lancé' : 'pilote en pause'}`).join('\n'),
      buttons: [
        ...accounts.filter((a) => a.account.mode !== 'manual').map((a) => [{
          text: `${isOn(a) ? 'Mettre en pause' : 'Lancer'} ${a.account.name}`,
          callback_data: `G:${a.account.id}:${isOn(a) ? 0 : 1}`
        }]),
        [{ text: 'Tout mettre en pause', callback_data: 'g:0' }, { text: 'Tout lancer', callback_data: 'g:1' }]
      ]
    };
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

  /** The accounts that own a card, by name. */
  private ownersOf(characterId: number): string {
    return this.deps.getAccounts().filter((a) => (a.ownedIds || []).some((id) => Number(id) === characterId)).map((a) => a.account.name).join(', ');
  }

  private buttons(id: string, row: ApprovalRow) {
    return {
      inline_keyboard: [[
        { text: 'Refuser', callback_data: `r:${id}:${row.amount}` },
        { text: 'Accepter', callback_data: `a:${id}:${row.amount}` }
      ]]
    };
  }

  private send(text: string, extra: Record<string, unknown> = {}): Promise<{ message_id: number }> {
    return this.call('sendMessage', { chat_id: this.saved.chatId, text: text.slice(0, 4_000), reply_markup: KEYBOARD, ...extra });
  }

  /** Without a row, the buttons go away. */
  private async edit(entry: SentRequest, text: string, row?: ApprovalRow): Promise<void> {
    try {
      await this.call('editMessageText', {
        chat_id: this.saved.chatId,
        message_id: entry.messageId,
        text,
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
