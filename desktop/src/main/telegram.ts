import crypto from 'node:crypto';
import fs from 'node:fs';
import QRCode from 'qrcode';
import { chakra, plural } from '../shared/format';
import type { AccountSnapshot, TelegramStatus } from '../shared/types';
import { listApprovals, requestLabel, type ApprovalRow } from '../renderer/approvals-report';
import { attentionItems } from '../renderer/attention';
import { awayFigures, buildAwayReport, sinceLabel, takeVisit, type Visit } from '../renderer/away-report';
import { extractAccountMetrics } from '../renderer/dashboard-metrics';
import { atomicWriteJson, safeReadJson } from './accounts';

const API = 'https://api.telegram.org';
/** Telegram holds an empty request open this long, so an answer arrives at once. */
const POLL_SEC = 50;
/** A start order sent while the PC was off must not restart the pilots hours later. */
const STALE_ORDER_SEC = 10 * 60;
const RARITY: Record<string, string> = { C: 'Commune', U: 'Peu commune', R: 'Rare', E: 'Épique', L: 'Légendaire', M: 'Mythique' };
const COMMANDS = [
  { command: 'etat', description: 'Où en sont les comptes' },
  { command: 'pause', description: 'Mettre tous les pilotes en pause' },
  { command: 'lancer', description: 'Lancer tous les pilotes' }
];
const HELP = COMMANDS.map((c) => `/${c.command} : ${c.description}`).join('\n');
const OUTDATED = "Cette demande n'est plus d'actualité.";

/** The message sent for one request. `text` is what it shows now. */
interface SentRequest {
  id: string;
  messageId: number;
  text: string;
}

interface Saved {
  token?: string;
  botName?: string;
  /** The only Telegram user obeyed. */
  chatId?: number;
  sent?: Record<string, SentRequest>;
  visit?: Visit;
}

interface Update {
  update_id: number;
  message?: { date: number; text?: string; chat: { id: number; type: string } };
  callback_query?: { id: string; data?: string; from: { id: number } };
}

interface ApiReply<T> {
  ok?: boolean;
  result?: T;
  error_code?: number;
  description?: string;
  parameters?: { retry_after?: number };
}

export interface TelegramDeps {
  file: string;
  /** The token gives full control of the bot: it is never stored in clear nor sent to the window. */
  encrypt: (text: string) => string;
  decrypt: (text: string) => string;
  fetchImpl: (url: string, init: RequestInit) => Promise<Response>;
  getAccounts: () => AccountSnapshot[];
  /** Resolves to an error message, or null when the answer was taken. */
  decide: (row: ApprovalRow, decision: 'accept' | 'refuse') => Promise<string | null>;
  pauseAll: () => void;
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
  /** Requests being answered: their message must not change meanwhile. */
  private readonly answering = new Set<string>();

  constructor(private readonly deps: TelegramDeps) {
    this.saved = safeReadJson<Saved>(deps.file, {});
  }

  async start(): Promise<void> {
    if (!this.saved.token) return;
    try {
      this.token = this.deps.decrypt(this.saved.token);
    } catch {
      this.setErrors({ poll: 'Clé du bot illisible sur ce PC. Relie Telegram à nouveau.' });
      return;
    }
    if (!this.saved.chatId) await this.openPairing();
    this.run();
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
    this.saved = {};
    this.token = '';
    this.pairing = null;
    this.pollError = null;
    this.sendError = null;
    fs.rmSync(this.deps.file, { force: true });
    this.deps.onStatus();
  }

  /** Brings the messages in line with the requests: new ones are sent, changed ones edited, answered ones closed. */
  async sync(): Promise<void> {
    const signal = this.stopper?.signal;
    if (!this.saved.chatId || !signal || signal.aborted || this.isSyncing) return;
    this.isSyncing = true;
    try {
      const sent = (this.saved.sent ??= {});
      const { pending, decided } = listApprovals(this.deps.getAccounts());
      const open = new Set(pending.map(slotOf));
      for (const [slot, entry] of Object.entries(sent)) {
        if (open.has(slot) || this.answering.has(slot)) continue;
        const status = decided.find((d) => slotOf(d) === slot)?.status;
        await this.close(slot, entry, status === 'accepted' ? 'Accepté sur le PC.' : status === 'refused' ? 'Refusé sur le PC.' : OUTDATED);
      }
      let isFirst = true;
      // Oldest first, so that the newest request is the last message of the chat.
      for (const row of pending.reverse()) {
        if (signal.aborted) return;
        const slot = slotOf(row);
        const entry = sent[slot];
        const text = this.describe(row);
        if (this.answering.has(slot) || entry?.text === text) continue;
        if (entry) {
          await this.edit(entry, text, row);
        } else {
          if (!isFirst) await sleep(this.deps.sendGapMs ?? 1_100, signal);
          const id = crypto.randomBytes(6).toString('hex');
          // One sound for a whole batch.
          const message = await this.send(text, { reply_markup: this.buttons(id, row), disable_notification: !isFirst });
          isFirst = false;
          if (signal.aborted) return;
          sent[slot] = { id, messageId: message.message_id, text };
        }
        this.save();
      }
      this.setErrors({ send: null });
    } catch (err) {
      // Tried again after the next poll.
      if (signal.aborted) return;
      const isBlocked = err instanceof TelegramError && err.code === 403;
      this.setErrors({ send: isBlocked ? 'Le bot est bloqué dans Telegram : débloque-le pour recevoir les demandes.' : messageOf(err) });
    } finally {
      this.isSyncing = false;
    }
  }

  private async openPairing(): Promise<void> {
    const code = crypto.randomBytes(24).toString('base64url');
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
      if (this.saved.chatId && press.from.id === this.saved.chatId) await this.answer(press.id, press.data || '');
      return;
    }
    if (!message?.text || message.chat.type !== 'private') return;
    const [command, arg] = message.text.trim().split(/\s+/);
    if (!this.saved.chatId) {
      if (command !== '/start' || !this.pairing || arg !== this.pairing.code) return;
      this.saved.chatId = message.chat.id;
      this.saved.visit = takeVisit(this.deps.getAccounts());
      this.pairing = null;
      this.save();
      this.deps.onStatus();
      await this.send(`KyaraPal est relié. Les demandes du pilote arriveront ici.\n\n${HELP}`);
      await this.call('setMyCommands', { commands: COMMANDS });
      return;
    }
    if (message.chat.id !== this.saved.chatId) return;
    if (command === '/pause') {
      this.deps.pauseAll();
      await this.send('Tous les pilotes sont en pause.');
    } else if (command === '/lancer') {
      if (Date.now() / 1_000 - message.date > STALE_ORDER_SEC) {
        await this.send("Le PC était injoignable quand tu as envoyé /lancer. Rien n'a changé : renvoie-le si tu le veux toujours.");
      } else {
        this.deps.resumeAll();
        await this.send('Les pilotes sont lancés.');
      }
    } else if (command === '/etat') {
      await this.send(this.summary());
      this.saved.visit = takeVisit(this.deps.getAccounts());
      this.save();
    } else {
      await this.send(HELP);
    }
  }

  private async answer(pressId: string, data: string): Promise<void> {
    // Stops the spinner of the button. Failing here changes nothing to the answer itself.
    await this.call('answerCallbackQuery', { callback_query_id: pressId }).catch(() => {});
    const [choice, id, amount] = data.split(':');
    const [slot, entry] = Object.entries(this.saved.sent || {}).find(([, e]) => e.id === id) || [];
    if (!slot || !entry || (choice !== 'a' && choice !== 'r')) return;
    const row = listApprovals(this.deps.getAccounts()).pending.find((r) => slotOf(r) === slot);
    if (!row) return this.close(slot, entry, OUTDATED);
    this.answering.add(slot);
    try {
      // The button carries the amount the player saw: another one is never accepted unseen.
      const failure = String(row.amount) === amount
        ? await this.deps.decide(row, choice === 'a' ? 'accept' : 'refuse')
        : 'le montant vient de changer, vérifie-le.';
      if (failure) {
        const request = this.describe(row);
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
      requestLabel(row),
      `${row.name}, ${RARITY[row.rarity] || row.rarity}`,
      row.target ? `Pour la revendre ${chakra(row.target)}` : '',
      this.deps.getAccounts().length > 1 ? `Compte : ${row.accountName}` : ''
    ].filter(Boolean).join('\n');
  }

  private summary(): string {
    const accounts = this.deps.getAccounts();
    const lines = accounts.map((snap) => {
      const m = extractAccountMetrics(snap);
      const pilot = snap.account.mode === 'manual' ? 'sans pilote' : snap.settings.masterEnabled ? 'pilote lancé' : 'pilote en pause';
      return `${snap.account.name} : ${pilot}${m.synced ? `, ${chakra(m.chakra)}` : ''}`;
    });
    const problems = attentionItems(accounts).map((item) => item.title);
    const waiting = listApprovals(accounts).pending.length;
    const report = this.saved.visit && buildAwayReport(accounts, this.saved.visit);
    return [
      lines.join('\n'),
      problems.length ? `À regarder :\n${problems.join('\n')}` : '',
      waiting ? `${plural(waiting, 'demande attend', 'demandes attendent')} ta réponse.` : '',
      report
        ? [
            `Depuis ton dernier point, ${sinceLabel(report.since)} :`,
            report.gained > 0 ? `+${chakra(report.gained)} gagnés` : 'Aucun chakra gagné',
            ...awayFigures(report)
          ].join('\n')
        : ''
    ].filter(Boolean).join('\n\n');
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
    return this.call('sendMessage', { chat_id: this.saved.chatId, text: text.slice(0, 4_000), ...extra });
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
    if (this.saved.token) atomicWriteJson(this.deps.file, this.saved);
  }

  private async call<T>(
    method: string,
    params: Record<string, unknown>,
    opts: { token?: string; signal?: AbortSignal; timeoutMs?: number } = {}
  ): Promise<T> {
    const signals = [AbortSignal.timeout(opts.timeoutMs ?? 20_000)];
    if (opts.signal) signals.push(opts.signal);
    let body: ApiReply<T>;
    try {
      const res = await this.deps.fetchImpl(`${API}/bot${opts.token ?? this.token}/${method}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(params),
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
