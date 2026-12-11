import type { AccountStore } from './accounts';
import type { SharedHubStats } from '../shared/types';

const MAX_CACHE_ENTRIES = 400;

export interface AccountListingOwnership {
  accountId: string;
  userId?: string | number | null;
  pseudo?: string | null;
  listingIds: Set<string>;
}

/** Returns cache TTL in ms for global/market GET endpoints, or 0 if not globally cacheable. */
export function getCacheTtlForPath(apiPath: string): number {
  const path = String(apiPath || '');
  if (path === '/characters' || /^\/packs\/[^/]+\/characters\b/.test(path)) {
    return 12 * 3600 * 1000;
  }
  if (/^\/market\/prices\/\d+/.test(path)) {
    return 5 * 60 * 1000;
  }
  if (path.startsWith('/market/buy-orders?characterId=')) {
    return 15 * 1000;
  }
  if (path.startsWith('/market/listings?')) {
    return 5 * 1000;
  }
  return 0;
}

/** A market listing as the site returns it; only the ownership fields are read. */
interface RawListing {
  id?: string | number | null;
  sellerId?: string | number | null;
  userId?: string | number | null;
  sellerPseudo?: string | null;
  seller?: { id?: string | number | null; pseudo?: string | null };
  user?: { id?: string | number | null; pseudo?: string | null };
  isMine?: unknown;
  isSisterAccount?: unknown;
}

function getSellerId(listing: RawListing): string | null {
  const raw = listing?.sellerId ?? listing?.userId ?? listing?.seller?.id ?? listing?.user?.id;
  return raw !== undefined && raw !== null && raw !== '' ? String(raw) : null;
}

function getSellerPseudo(listing: RawListing): string | null {
  const raw = listing?.seller?.pseudo ?? listing?.user?.pseudo ?? listing?.sellerPseudo;
  return typeof raw === 'string' && raw.trim() ? raw.trim().toLowerCase() : null;
}

function belongsToOwner(listing: RawListing, owner: AccountListingOwnership): boolean {
  const id = listing?.id !== undefined && listing?.id !== null ? String(listing.id) : '';
  if (id && owner.listingIds.has(id)) return true;
  const sellerId = getSellerId(listing);
  if (sellerId && owner.userId !== undefined && owner.userId !== null && sellerId === String(owner.userId)) {
    return true;
  }
  const sellerPseudo = getSellerPseudo(listing);
  if (sellerPseudo && owner.pseudo && sellerPseudo === String(owner.pseudo).trim().toLowerCase()) {
    return true;
  }
  return false;
}

/**
 * Rewrites `isMine` and `isSisterAccount` flags on listing payloads so every account
 * sees its own listings accurately and skips other local accounts' listings during undercuts/flips.
 */
export function annotateListingsForAccount(
  data: unknown,
  requestingAccountId: string,
  ownership: AccountListingOwnership[]
): { data: unknown; sisterTaggedCount: number } {
  if (!data || typeof data !== 'object') return { data, sisterTaggedCount: 0 };
  const wrapped = (data as { items?: unknown }).items;
  const items: unknown[] | null = Array.isArray(data) ? data : Array.isArray(wrapped) ? wrapped : null;
  if (!items) return { data, sisterTaggedCount: 0 };

  const requester = ownership.find((o) => o.accountId === requestingAccountId);
  const sisters = ownership.filter((o) => o.accountId !== requestingAccountId);
  let sisterTaggedCount = 0;

  const rewritten = items.map((raw) => {
    if (!raw || typeof raw !== 'object') return raw;
    const item = raw as RawListing;
    const isMine = requester ? belongsToOwner(item, requester) : Boolean(item.isMine);
    const isSisterAccount = !isMine && sisters.some((s) => belongsToOwner(item, s));
    if (isSisterAccount) sisterTaggedCount += 1;
    if (Boolean(item.isMine) === isMine && Boolean(item.isSisterAccount) === isSisterAccount) {
      return item;
    }
    return { ...item, isMine, isSisterAccount };
  });

  if (Array.isArray(data)) return { data: rewritten, sisterTaggedCount };
  return { data: { ...data, items: rewritten }, sisterTaggedCount };
}

interface CacheEntry {
  data: unknown;
  expiresAt: number;
}

/** Main-process market/price cache shared across all isolated Kyara Desktop sessions. */
export class SharedMarketHub {
  private cache = new Map<string, CacheEntry>();
  private hits = 0;
  private misses = 0;
  private selfUndercutPrevented = 0;

  constructor(private readonly store: Pick<AccountStore, 'getAccounts' | 'storageGet'>) {}

  private collectOwnership(): AccountListingOwnership[] {
    return this.store.getAccounts().map((acc) => {
      const { kmDashboard } = this.store.storageGet(acc.id, 'local', 'kmDashboard');
      const listings = Array.isArray(kmDashboard?.activeListings) ? kmDashboard.activeListings : [];
      return {
        accountId: acc.id,
        userId: kmDashboard?.me?.id ?? null,
        pseudo: kmDashboard?.me?.pseudo ?? null,
        listingIds: new Set(listings.map((l) => String(l?.id ?? '')).filter(Boolean))
      };
    });
  }

  private prune(now: number): void {
    for (const [key, entry] of this.cache.entries()) {
      if (entry.expiresAt <= now) this.cache.delete(key);
    }
    while (this.cache.size >= MAX_CACHE_ENTRIES) {
      const oldest = this.cache.keys().next().value;
      if (!oldest) break;
      this.cache.delete(oldest);
    }
  }

  get(accountId: string, apiPath: string, now = Date.now()): { hit: boolean; data?: unknown } {
    const ttl = getCacheTtlForPath(apiPath);
    if (ttl <= 0) return { hit: false };

    const entry = this.cache.get(apiPath);
    if (!entry || entry.expiresAt <= now) {
      if (entry) this.cache.delete(apiPath);
      this.misses += 1;
      return { hit: false };
    }

    this.hits += 1;
    if (apiPath.startsWith('/market/listings?')) {
      const annotated = annotateListingsForAccount(entry.data, accountId, this.collectOwnership());
      if (annotated.sisterTaggedCount > 0) {
        this.selfUndercutPrevented += annotated.sisterTaggedCount;
      }
      return { hit: true, data: annotated.data };
    }
    return { hit: true, data: entry.data };
  }

  put(accountId: string, apiPath: string, rawData: unknown, now = Date.now()): { data: unknown } {
    const ttl = getCacheTtlForPath(apiPath);
    if (ttl > 0 && rawData !== undefined && rawData !== null) {
      this.prune(now);
      this.cache.set(apiPath, { data: rawData, expiresAt: now + ttl });
    }
    if (apiPath.startsWith('/market/listings?')) {
      const annotated = annotateListingsForAccount(rawData, accountId, this.collectOwnership());
      if (annotated.sisterTaggedCount > 0) {
        this.selfUndercutPrevented += annotated.sisterTaggedCount;
      }
      return { data: annotated.data };
    }
    return { data: rawData };
  }

  getStats(now = Date.now()): SharedHubStats {
    this.prune(now);
    const ownership = this.collectOwnership();
    const sisterListingsTracked = ownership.reduce((sum, o) => sum + o.listingIds.size, 0);
    return {
      hits: this.hits,
      misses: this.misses,
      entries: this.cache.size,
      sisterListingsTracked,
      selfUndercutPrevented: this.selfUndercutPrevented
    };
  }
}
