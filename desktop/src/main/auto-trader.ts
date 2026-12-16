import fs from 'node:fs';
import path from 'node:path';
import type { AccountSnapshot, AutoTradeConfig, AutoTradeStatus, CatalogCard, TradeHistoryRecord } from '../shared/types';
import { DEFAULT_AUTO_TRADE_CONFIG, normalizeAutoTradeConfig } from './accounts';
import type { BridgeReply } from './chrome-bridge';
import {
  DEFAULT_SAFE_GIFT_LIMIT_48H,
  GIFT_WINDOW_MS,
  KYARA_GIFT_LIMIT_48H,
  computeNextQuotaFreeAt,
  computeRollingGiftUsage48h,
  computeSisterNeededCardIds,
  planCrossAccountAutoTrades,
  type GiftLedgerEntry,
  type PlannedGiftTrade,
  type PlannedSwapTrade
} from './auto-trade-planner';

const AUTO_TRADE_INTERVAL_MS = 5 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_HISTORY_ENTRIES = 300;
/** The cheapest rarities are given first in return for chakra. */
const TRANSFER_RARITY = 'CURELM';

export interface AutoTraderDeps {
  baseDir: string;
  getConfig: () => AutoTradeConfig;
  getSnapshots: () => AccountSnapshot[];
  getCatalog: () => CatalogCard[];
  sendCommand: (accountId: string, command: Record<string, unknown>) => Promise<BridgeReply>;
  setSisterShieldIds?: (accountId: string, ids: number[]) => void;
  onStateChanged: () => void;
}

function collectPrices(snapshots: AccountSnapshot[]): Record<number, number> {
  const prices: Record<number, number> = {};
  for (const snap of snapshots) {
    for (const d of snap.dashboard?.duplicates || []) {
      const cid = Number(d?.characterId);
      const p = Number(d?.referenceMedian ?? d?.prices?.median ?? 0);
      if (Number.isFinite(cid) && cid > 0 && p > 0 && !prices[cid]) {
        prices[cid] = Math.round(p);
      }
    }
  }
  return prices;
}

function isEligibleForAutoTrade(snap: AccountSnapshot): boolean {
  if (snap.needsLogin) return false;
  if (snap.account.mode === 'manual') return false;
  if (snap.settings?.dryRun) return false;
  const uid = snap.dashboard?.me?.id;
  return typeof uid === 'string' && uid.length > 0;
}

/** Automatic trades stop with the pilot; only a trade run the player starts goes on without it. */
const isPilotOn = (snap: AccountSnapshot): boolean => Boolean(snap.settings?.masterEnabled);

function isQuotaError(msg: string): boolean {
  const low = msg.toLowerCase();
  return low.includes('3000') || low.includes('48') || low.includes('quota') || low.includes('limite') || low.includes('limit');
}

/**
 * Executes cross-account collection-completing swaps and 1 ◆ counter-offer gifts via Kyara Direct Trades
 * while enforcing the rolling 48h gift cap persisted in `gift-ledger.json`.
 */
export class AutoTraderService {
  private readonly ledgerFile: string;
  private readonly historyFile: string;
  private ledger: GiftLedgerEntry[] = [];
  private history: TradeHistoryRecord[] = [];
  private lastShieldSig = '';
  private protectedDuplicateCount = 0;
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private lastRunAt: number | null = null;
  private lastMessage = 'En attente d’activation';
  private completedTotal = 0;

  constructor(private readonly deps: AutoTraderDeps) {
    this.ledgerFile = path.join(deps.baseDir, 'gift-ledger.json');
    this.historyFile = path.join(deps.baseDir, 'trade-history.json');
    this.loadLedger();
    this.loadHistory();
  }

  private loadLedger(): void {
    try {
      if (!fs.existsSync(this.ledgerFile)) return;
      const raw = JSON.parse(fs.readFileSync(this.ledgerFile, 'utf8'));
      if (!Array.isArray(raw)) return;
      const cutoff = Date.now() - GIFT_WINDOW_MS;
      this.ledger = raw.filter(
        (e) => e && typeof e.fromAccountId === 'string' && Number(e.ts) > cutoff && Number(e.netGiftValue) >= 0
      );
    } catch {
      this.ledger = [];
    }
  }

  private saveLedger(): void {
    const cutoff = Date.now() - GIFT_WINDOW_MS;
    this.ledger = this.ledger.filter((e) => e.ts > cutoff);
    try {
      fs.mkdirSync(path.dirname(this.ledgerFile), { recursive: true });
      const tmp = `${this.ledgerFile}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.ledger), 'utf8');
      fs.renameSync(tmp, this.ledgerFile);
    } catch {}
  }

  private loadHistory(): void {
    try {
      if (!fs.existsSync(this.historyFile)) return;
      const raw = JSON.parse(fs.readFileSync(this.historyFile, 'utf8'));
      if (!Array.isArray(raw)) return;
      this.history = raw.filter((h) => h && typeof h.id === 'string' && Number.isFinite(Number(h.ts))).slice(0, MAX_HISTORY_ENTRIES);
      this.completedTotal = this.history.length;
    } catch {
      this.history = [];
    }
  }

  private saveHistory(): void {
    this.history = this.history.slice(0, MAX_HISTORY_ENTRIES);
    try {
      fs.mkdirSync(path.dirname(this.historyFile), { recursive: true });
      const tmp = `${this.historyFile}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.history), 'utf8');
      fs.renameSync(tmp, this.historyFile);
    } catch {}
  }

  private syncSisterShield(snapshots: AccountSnapshot[], catalog: CatalogCard[], cfg: AutoTradeConfig): void {
    const enabled = cfg.protectSisterDuplicates !== false;
    const shieldMap = enabled
      ? computeSisterNeededCardIds(snapshots, cfg.rarities, catalog)
      : Object.fromEntries(snapshots.map((s) => [s.account.id, [] as number[]]));
    const sig = Object.entries(shieldMap)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([accId, ids]) => `${accId}:${ids.join(',')}`)
      .join('|');
    this.protectedDuplicateCount = Object.values(shieldMap).reduce((sum, list) => sum + list.length, 0);
    if (sig === this.lastShieldSig) return;
    this.lastShieldSig = sig;
    if (this.deps.setSisterShieldIds) {
      for (const [accId, ids] of Object.entries(shieldMap)) {
        this.deps.setSisterShieldIds(accId, ids);
      }
    }
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.runCycle({ manual: false });
    }, AUTO_TRADE_INTERVAL_MS);
    this.timer.unref?.();
  }

  dispose(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  getStatus(): AutoTradeStatus {
    const cfg = normalizeAutoTradeConfig(this.deps.getConfig?.() ?? DEFAULT_AUTO_TRADE_CONFIG);
    const snapshots = this.deps.getSnapshots();
    const eligible = snapshots.filter(isEligibleForAutoTrade);
    const catalog = this.deps.getCatalog();
    const now = Date.now();
    this.syncSisterShield(snapshots, catalog, cfg);
    const plan = planCrossAccountAutoTrades(eligible, catalog, this.ledger, {
      now,
      safeGiftLimit48h: cfg.safeGiftLimit48h,
      minCounterChakra: cfg.minCounterChakra,
      allowGifts: cfg.allowGifts,
      rarities: cfg.rarities,
      pricesById: collectPrices(snapshots),
      priorityAccountId: cfg.priorityAccountId
    });

    const rarityCounts: Record<string, number> = {};
    let cardsTransferredTotal = 0;
    let cardsTransferred24h = 0;
    let valueExchangedTotal = 0;
    const cutoff24h = now - DAY_MS;

    for (const h of this.history) {
      const cardCount = h.kind === 'swap' ? 2 : 1;
      cardsTransferredTotal += cardCount;
      if (h.ts >= cutoff24h) cardsTransferred24h += cardCount;
      valueExchangedTotal += Math.max(0, Number(h.estimatedValue || 0));
      const r1 = String(h.cardRarity || 'C').toUpperCase();
      rarityCounts[r1] = (rarityCounts[r1] || 0) + 1;
      if (h.kind === 'swap' && h.receivedCardRarity) {
        const r2 = String(h.receivedCardRarity).toUpperCase();
        rarityCounts[r2] = (rarityCounts[r2] || 0) + 1;
      }
    }

    return {
      running: this.running,
      lastRunAt: this.lastRunAt,
      lastMessage: this.lastMessage,
      quotaUsed48h: computeRollingGiftUsage48h(this.ledger, undefined, now),
      quotaLimit48h: plan.quotaLimit48h,
      pendingSwaps: plan.swaps.length,
      pendingGifts: plan.gifts.length,
      deferredByQuota: plan.deferredByQuota.length,
      completedTotal: Math.max(this.completedTotal, this.history.length),
      cardsTransferredTotal,
      cardsTransferred24h,
      valueExchangedTotal,
      rarityCounts,
      nextQuotaFreeAt: computeNextQuotaFreeAt(this.ledger, now),
      protectedDuplicateCount: this.protectedDuplicateCount,
      recentHistory: this.history.slice(0, 40)
    };
  }

  private async executeSwap(swap: PlannedSwapTrade): Promise<{ ok: boolean; error?: string }> {
    if (!swap.accountAUserId || !swap.accountBUserId) {
      return { ok: false, error: 'Identifiant joueur Kyara manquant.' };
    }
    const label = `${swap.giveCardName} ⇄ ${swap.receiveCardName}`;
    const created = await this.deps.sendCommand(swap.accountAId, {
      type: 'km:cmd:trade-create',
      toUserId: swap.accountBUserId,
      give: { cards: [{ characterId: swap.giveCardId, qty: 1 }], chakra: 0 },
      want: { cards: [{ characterId: swap.receiveCardId, qty: 1 }], chakra: 0 },
      label
    });
    if (!created?.ok || !created?.tradeId) {
      return { ok: false, error: created?.error || 'Échec création échange 1-pour-1.' };
    }

    const accepted = await this.deps.sendCommand(swap.accountBId, {
      type: 'km:cmd:trade-accept',
      tradeId: created.tradeId,
      label
    });
    if (!accepted?.ok) {
      await this.deps.sendCommand(swap.accountAId, { type: 'km:cmd:trade-cancel', tradeId: created.tradeId }).catch(() => {});
      return { ok: false, error: accepted?.error || 'Échec acceptation échange 1-pour-1.' };
    }
    return { ok: true };
  }

  private async executeGift(gift: PlannedGiftTrade): Promise<{ ok: boolean; error?: string }> {
    if (!gift.toUserId) return { ok: false, error: 'Destinataire introuvable.' };
    const label = `${gift.cardName} → ${gift.toAccountName} (${gift.counterChakra} ◆)`;
    const created = await this.deps.sendCommand(gift.fromAccountId, {
      type: 'km:cmd:trade-create',
      toUserId: gift.toUserId,
      give: { cards: [{ characterId: gift.cardId, qty: 1 }], chakra: 0 },
      want: { cards: [], chakra: gift.counterChakra },
      label
    });
    if (!created?.ok || !created?.tradeId) {
      return { ok: false, error: created?.error || 'Échec création don.' };
    }

    const accepted = await this.deps.sendCommand(gift.toAccountId, {
      type: 'km:cmd:trade-accept',
      tradeId: created.tradeId,
      label
    });
    if (!accepted?.ok) {
      await this.deps.sendCommand(gift.fromAccountId, { type: 'km:cmd:trade-cancel', tradeId: created.tradeId }).catch(() => {});
      return { ok: false, error: accepted?.error || 'Échec acceptation don.' };
    }

    this.ledger.push({
      fromAccountId: gift.fromAccountId,
      toAccountId: gift.toAccountId,
      netGiftValue: gift.netGiftValue,
      ts: Date.now()
    });
    this.saveLedger();
    return { ok: true };
  }

  /** Chakra that can still be sent between accounts before the 48 h gift cap. */
  chakraQuotaLeft(now = Date.now()): number {
    const cfg = normalizeAutoTradeConfig(this.deps.getConfig?.() ?? DEFAULT_AUTO_TRADE_CONFIG);
    const limit = Math.min(KYARA_GIFT_LIMIT_48H, Math.max(100, cfg.safeGiftLimit48h ?? DEFAULT_SAFE_GIFT_LIMIT_48H));
    return Math.max(0, limit - computeRollingGiftUsage48h(this.ledger, undefined, now));
  }

  /** The receiver's commonest free duplicate: what it hands over in return for the chakra. */
  transferCard(toAccountId: string): CatalogCard | null {
    const snap = this.deps.getSnapshots().find((a) => a.account.id === toAccountId);
    if (!snap) return null;
    const pinned = new Set(snap.pinnedCards.map(Number));
    const counts = snap.ownedCounts || {};
    return this.deps.getCatalog()
      .filter((c) => (counts[Number(c.id)] ?? 0) > 1 && !pinned.has(Number(c.id)))
      .sort((a, b) => TRANSFER_RARITY.indexOf(a.rarity) - TRANSFER_RARITY.indexOf(b.rarity))[0] ?? null;
  }

  /**
   * Sends `amount` ◆ from one account to another. Kyara has no plain chakra gift: the receiver offers one of its
   * spare duplicates for `amount` ◆ and the payer accepts. It counts in the 48 h gift cap like a gift.
   */
  async transferChakra(fromAccountId: string, toAccountId: string, amount: number): Promise<{ ok: boolean; error?: string; cardName?: string }> {
    if (this.running) return { ok: false, error: 'Des échanges entre comptes sont en cours, réessaie dans une minute.' };
    const snaps = this.deps.getSnapshots();
    const from = snaps.find((a) => a.account.id === fromAccountId);
    const to = snaps.find((a) => a.account.id === toAccountId);
    if (!from || !to || from === to) return { ok: false, error: 'Compte introuvable.' };
    if (!Number.isInteger(amount) || amount < 1) return { ok: false, error: 'Montant invalide.' };
    const toUserId = to.dashboard?.me?.id;
    if (from.needsLogin || to.needsLogin || typeof toUserId !== 'string' || !toUserId) return { ok: false, error: 'Les deux comptes doivent être connectés.' };
    if (amount > this.chakraQuotaLeft()) return { ok: false, error: `Plafond Kyara de 48 h atteint : ${this.chakraQuotaLeft()} ◆ envoyables pour le moment.` };
    if (amount > Number(from.dashboard?.me?.chakra ?? 0)) return { ok: false, error: `${from.account.name} n'a pas assez de chakra.` };
    const card = this.transferCard(toAccountId);
    if (!card) return { ok: false, error: `${to.account.name} n'a aucun doublon libre à donner en échange.` };

    this.running = true;
    try {
      const label = `${amount} ◆ ${from.account.name} → ${to.account.name} (contre ${card.name})`;
      const created = await this.deps.sendCommand(toAccountId, {
        type: 'km:cmd:trade-create',
        toUserId: from.dashboard?.me?.id,
        give: { cards: [{ characterId: Number(card.id), qty: 1 }], chakra: 0 },
        want: { cards: [], chakra: amount },
        label
      });
      if (!created?.ok || !created?.tradeId) return { ok: false, error: created?.error || 'Échange non créé.' };
      const accepted = await this.deps.sendCommand(fromAccountId, { type: 'km:cmd:trade-accept', tradeId: created.tradeId, label });
      if (!accepted?.ok) {
        await this.deps.sendCommand(toAccountId, { type: 'km:cmd:trade-cancel', tradeId: created.tradeId }).catch(() => {});
        return { ok: false, error: accepted?.error || 'Échange non accepté.' };
      }
      // shortcut: the whole amount is counted in the cap, the card given back is not deducted.
      this.ledger.push({ fromAccountId, toAccountId, netGiftValue: amount, ts: Date.now() });
      this.saveLedger();
      this.deps.onStateChanged();
      return { ok: true, cardName: card.name };
    } finally {
      this.running = false;
    }
  }

  async runCycle(opts: { manual?: boolean } = {}): Promise<AutoTradeStatus> {
    if (this.running) return this.getStatus();
    const cfg = normalizeAutoTradeConfig(this.deps.getConfig?.() ?? DEFAULT_AUTO_TRADE_CONFIG);
    if (!opts.manual && !cfg.enabled) return this.getStatus();

    const snapshots = this.deps.getSnapshots();
    const ready = snapshots.filter(isEligibleForAutoTrade);
    const eligible = opts.manual ? ready : ready.filter(isPilotOn);
    const catalog = this.deps.getCatalog();

    if (eligible.length < 2 || catalog.length === 0) {
      if (!opts.manual && ready.length >= 2 && eligible.length < 2) {
        this.lastMessage = 'En pause : lance le pilote sur au moins 2 comptes.';
        this.deps.onStateChanged();
      }
      if (opts.manual) {
        this.lastMessage = 'Connecte au moins 2 comptes (hors simulation).';
        this.deps.onStateChanged();
      }
      return this.getStatus();
    }

    this.running = true;
    this.lastRunAt = Date.now();
    this.deps.onStateChanged();

    const touchedAccounts = new Set<string>();
    let doneCount = 0;
    let lastError = '';

    try {
      const plan = planCrossAccountAutoTrades(eligible, catalog, this.ledger, {
        now: Date.now(),
        safeGiftLimit48h: cfg.safeGiftLimit48h,
        minCounterChakra: cfg.minCounterChakra,
        allowGifts: cfg.allowGifts,
        rarities: cfg.rarities,
        pricesById: collectPrices(snapshots),
        priorityAccountId: cfg.priorityAccountId
      });

      const imageById = new Map<number, string>();
      for (const c of catalog) {
        if (c.image) imageById.set(c.id, c.image);
      }

      const batch: Array<PlannedSwapTrade | PlannedGiftTrade> = [...plan.swaps, ...plan.gifts].slice(0, cfg.maxTradesPerCycle);
      for (const item of batch) {
        if (!opts.manual) {
          const ids = item.kind === 'swap' ? [item.accountAId, item.accountBId] : [item.fromAccountId, item.toAccountId];
          const isPaused = this.deps.getSnapshots().some((s) => ids.includes(s.account.id) && !isPilotOn(s));
          if (isPaused) continue;
        }
        if (item.kind === 'swap') {
          const res = await this.executeSwap(item);
          if (res.ok) {
            doneCount += 1;
            this.completedTotal += 1;
            touchedAccounts.add(item.accountAId);
            touchedAccounts.add(item.accountBId);
            const ts = Date.now();
            this.history.unshift({
              id: `tr-${ts}-${this.history.length}`,
              ts,
              kind: 'swap',
              fromAccountId: item.accountAId,
              fromAccountName: item.accountAName,
              toAccountId: item.accountBId,
              toAccountName: item.accountBName,
              cardId: item.giveCardId,
              cardName: item.giveCardName,
              cardRarity: item.rarity,
              cardImage: imageById.get(item.giveCardId) || null,
              receivedCardId: item.receiveCardId,
              receivedCardName: item.receiveCardName,
              receivedCardRarity: item.rarity,
              estimatedValue: item.estimatedValueA + item.estimatedValueB,
              counterChakra: 0,
              netGiftValue: 0
            });
            this.saveHistory();
          } else if (res.error) {
            lastError = res.error;
          }
        } else {
          const res = await this.executeGift(item);
          if (res.ok) {
            doneCount += 1;
            this.completedTotal += 1;
            touchedAccounts.add(item.fromAccountId);
            touchedAccounts.add(item.toAccountId);
            const ts = Date.now();
            this.history.unshift({
              id: `tr-${ts}-${this.history.length}`,
              ts,
              kind: 'gift',
              fromAccountId: item.fromAccountId,
              fromAccountName: item.fromAccountName,
              toAccountId: item.toAccountId,
              toAccountName: item.toAccountName,
              cardId: item.cardId,
              cardName: item.cardName,
              cardRarity: item.rarity,
              cardImage: imageById.get(item.cardId) || null,
              estimatedValue: item.estimatedValue,
              counterChakra: item.counterChakra,
              netGiftValue: item.netGiftValue
            });
            this.saveHistory();
          } else if (res.error) {
            lastError = res.error;
            if (isQuotaError(res.error)) break;
          }
        }
      }

      if (doneCount > 0) {
        this.lastMessage = `${doneCount} échange(s) exécuté(s) avec succès.`;
        for (const accId of touchedAccounts) {
          void this.deps.sendCommand(accId, { type: 'km:cmd:refresh' }).catch(() => {});
        }
      } else if (lastError) {
        this.lastMessage = `Interrompu : ${lastError}`;
      } else if (plan.deferredByQuota.length > 0) {
        this.lastMessage = `${plan.deferredByQuota.length} don(s) en attente (plafond 48 h atteint).`;
      } else {
        this.lastMessage = 'Aucun doublon échangeable à transférer pour l’instant.';
      }
      this.syncSisterShield(this.deps.getSnapshots(), this.deps.getCatalog(), cfg);
    } finally {
      this.running = false;
      this.deps.onStateChanged();
    }

    return this.getStatus();
  }
}
