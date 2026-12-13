import { kyaraApi } from './api';
import { appendJournal } from './journal';
import { getCardAvailability, positiveInteger } from './safety';

interface TradeCardItem {
  characterId: number;
  qty: number;
}

interface TradeSidePayload {
  cards: TradeCardItem[];
  chakra: number;
}

function normalizeTradeSide(input: unknown): TradeSidePayload {
  const raw = input as { cards?: unknown; chakra?: unknown } | null | undefined;
  const cardsRaw = (Array.isArray(raw?.cards) ? raw.cards : []) as Array<{ characterId?: unknown; qty?: unknown } | null>;
  const cards: TradeCardItem[] = [];
  for (const item of cardsRaw) {
    const cid = Number(item?.characterId);
    const qty = Number(item?.qty ?? 1);
    positiveInteger(cid, 'Carte échange');
    positiveInteger(qty, 'Quantité échange');
    cards.push({ characterId: cid, qty });
  }
  const chakra = Math.max(0, Math.round(Number(raw?.chakra ?? 0)));
  if (!Number.isFinite(chakra)) throw new Error('Montant de Chakra invalide.');
  return { cards, chakra };
}

/**
 * Handles direct private Kyara trade actions (`POST /trades`, `POST /trades/:id/accept`, `POST /trades/:id/cancel`)
 * with strict spare/pin safety checks and mandatory >= 1 Chakra counter-offer on gifts.
 */
export async function handleTradeCommand(
  message: { type?: unknown; [key: string]: unknown } | null | undefined,
  sendResponse: (response?: unknown) => void
): Promise<boolean> {
  if (message?.type === 'km:cmd:trade-create') {
    const toUserId = typeof message.toUserId === 'string' ? message.toUserId.trim() : '';
    if (!toUserId) throw new Error('Destinataire d’échange manquant (toUserId).');

    const give = normalizeTradeSide(message.give);
    const want = normalizeTradeSide(message.want);
    if (give.cards.length === 0 && give.chakra <= 0) {
      throw new Error('Offre d’échange vide.');
    }
    if (want.cards.length === 0 && want.chakra < 1) {
      throw new Error('Contre-offre obligatoire d’au moins 1 ◆ sur un don.');
    }

    // Direct trades only move cards between the user's own accounts (desktop auto-trader), so the
    // sister-account shield must not block giving a card to the very sister it was reserved for.
    for (const item of give.cards) {
      const available = await getCardAvailability(item.characterId, { ignoreSisterShield: true });
      // Copies bought for resale are meant for the market, not for a trade.
      if (available.spare - (available.entry?.flip?.qty ?? 0) < item.qty) {
        throw new Error(`Aucun doublon libre pour la carte #${item.characterId} (protégée ou exemplaire unique).`);
      }
    }

    const res = await kyaraApi<{ trade?: { id?: string | number }; id?: string | number } | null>('/trades', {
      method: 'POST',
      priority: 'high',
      body: { toUserId, give, want }
    });
    const tradeId = res?.trade?.id || res?.id || null;
    if (!tradeId) throw new Error('Échange créé sans identifiant retourné par Kyara.');

    const label = typeof message.label === 'string' && message.label ? message.label : `#${tradeId}`;
    await appendJournal('info', `Échange inter-comptes envoyé : ${label}`);
    sendResponse({ ok: true, trade: res?.trade || null, tradeId: String(tradeId) });
    return true;
  }

  if (message?.type === 'km:cmd:trade-accept') {
    const tradeId = typeof message.tradeId === 'string' ? message.tradeId.trim() : '';
    if (!tradeId) throw new Error('Identifiant d’échange manquant.');

    const res = await kyaraApi<{ trade?: unknown } | null>(`/trades/${encodeURIComponent(tradeId)}/accept`, {
      method: 'POST',
      priority: 'high'
    });
    const label = typeof message.label === 'string' && message.label ? message.label : `#${tradeId}`;
    await appendJournal('info', `Échange inter-comptes accepté : ${label}`);
    sendResponse({ ok: true, trade: res?.trade || null });
    return true;
  }

  if (message?.type === 'km:cmd:trade-cancel') {
    const tradeId = typeof message.tradeId === 'string' ? message.tradeId.trim() : '';
    if (!tradeId) throw new Error('Identifiant d’échange manquant.');

    await kyaraApi(`/trades/${encodeURIComponent(tradeId)}/cancel`, {
      method: 'POST',
      priority: 'high'
    });
    sendResponse({ ok: true });
    return true;
  }

  return false;
}
