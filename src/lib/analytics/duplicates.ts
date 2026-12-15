import { Rarity, DuplicateCard, DecisionPedagogy, ApiListing, CollectionEntry } from '../../types/kyara';
import { KyaraSettings, DEFAULT_SETTINGS, PricingStrategy, isRarityAllowedForAutoSell } from '../../types/settings';
import { DEFAULT_RECYCLE_VALUES, RARITY_PRICE_FLOORS, RARITY_LABELS } from './constants';
import { computeSpareCopies, computeRecyclableCopies, computeBreakEvenPrice, computeNetProceeds, computeListingFee, computeSaleTax } from './fees';
import { LiveMarketDepth, computeLiveMarketDepth, estimateSaleProbability } from './market-depth';
import { resolveSellProfile } from './sell-profile';

/** Card identity read from the catalog (null when the catalog lacks the card). */
export interface DuplicateCardInput {
  id?: number;
  name?: string;
  rarity?: string;
  series?: string;
}

/** Market numbers used to price a duplicate; any of them may be missing. */
export interface DuplicateMarketStats {
  median7d?: unknown;
  median30d?: unknown;
  lastPrice?: unknown;
  sales7d?: unknown;
  lowestFixed?: number | null;
  highestFixed?: number | null;
  bestBuyOrder?: number | null;
  liveDepth?: LiveMarketDepth | null;
  liveListings?: ReadonlyArray<ApiListing | number>;
}

const finitePositive = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

export function evaluateDuplicate(
  card: DuplicateCardInput | null | undefined,
  collectionEntry: CollectionEntry | null | undefined,
  marketStats: DuplicateMarketStats = {},
  recycleMap: Record<string, number> = DEFAULT_RECYCLE_VALUES,
  settings: Partial<KyaraSettings> = DEFAULT_SETTINGS,
  activeListedQty = 0,
  pinnedCardIds: Set<number> | number[] | null = null
): DuplicateCard {
  const charId = Number(card?.id ?? collectionEntry?.characterId);
  const rarity = (card?.rarity || collectionEntry?.rarity || 'C') as Rarity;
  const recycleValue = Number(recycleMap[rarity] ?? DEFAULT_RECYCLE_VALUES[rarity] ?? 1);
  const rarityFloor = Number(RARITY_PRICE_FLOORS[rarity] ?? 3);
  const keepCopies = Math.max(1, Math.floor(Number(settings?.autoRecycleKeepCopies ?? 1)));
  const spare = computeSpareCopies(collectionEntry, activeListedQty, keepCopies);
  const recyclableSpare = computeRecyclableCopies(collectionEntry, activeListedQty, keepCopies);

  const pickPositive = (v: unknown): number | null => {
    if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const median7d = pickPositive(marketStats?.median7d);
  const median30d = pickPositive(marketStats?.median30d);
  const lastPrice = pickPositive(marketStats?.lastPrice);
  const referenceMedian = median7d ?? median30d ?? lastPrice ?? null;
  const rawSales7d = marketStats?.sales7d;
  const sales7d =
    rawSales7d !== null && rawSales7d !== undefined && rawSales7d !== '' && Number.isFinite(Number(rawSales7d)) && Number(rawSales7d) >= 0
      ? Number(rawSales7d)
      : null;

  const liveDepth: LiveMarketDepth | null =
    marketStats.liveDepth ||
    (Array.isArray(marketStats.liveListings) ? computeLiveMarketDepth(marketStats.liveListings, referenceMedian) : null);
  const lowestFixed = Number.isFinite(liveDepth?.lowestFixed)
    ? liveDepth!.lowestFixed
    : finitePositive(marketStats.lowestFixed);
  const highestFixed = Number.isFinite(liveDepth?.highestFixed)
    ? liveDepth!.highestFixed
    : finitePositive(marketStats.highestFixed);
  const liveTop5 = Number.isFinite(liveDepth?.top5Median) ? liveDepth!.top5Median : null;
  const liveMedian20 = Number.isFinite(liveDepth?.liveMedian20) ? liveDepth!.liveMedian20 : lowestFixed;
  const liveAvg20 = Number.isFinite(liveDepth?.liveAvg20) ? liveDepth!.liveAvg20 : lowestFixed;

  const isCrash = Boolean(liveDepth?.isCrashDetected);
  const crashDiscountPct = liveDepth?.crashDiscountPct || 0;
  const bestBuyOrder = finitePositive(marketStats.bestBuyOrder);

  const actualMarketPrice =
    lowestFixed !== null && referenceMedian !== null
      ? Math.min(lowestFixed, referenceMedian)
      : (lowestFixed ?? referenceMedian);
  const actualMarketNet = actualMarketPrice !== null ? computeNetProceeds(actualMarketPrice) : null;

  const surgeThresholdPct = 20;
  const trendPct = median7d && median30d ? Math.round(((median7d - median30d) / median30d) * 100) : 0;
  const isSurging = Boolean(
    median7d &&
    median30d &&
    trendPct >= surgeThresholdPct &&
    median7d - median30d >= 3 &&
    (sales7d ?? 0) >= 2
  );

  const isPinned = Boolean(
    collectionEntry?.pinned ||
    (pinnedCardIds &&
      (pinnedCardIds instanceof Set ? pinnedCardIds.has(charId) : Array.isArray(pinnedCardIds) && pinnedCardIds.includes(charId)))
  );

  // Cheap cards sell fast, premium cards wait: the profile depends on the card's own market price.
  const profile = resolveSellProfile(settings, referenceMedian ?? lowestFixed);
  const medianFloorPct = Math.max(30, Math.min(100, profile.medianFloorPct));
  const baseMedianGuardFloor = referenceMedian ? Math.ceil((referenceMedian * medianFloorPct) / 100) : 0;
  const liveAnchor = liveTop5 ?? (liveDepth ? liveMedian20 : null);
  const liveGuardFloor = liveAnchor ? Math.ceil(liveAnchor * 0.85) : 0;
  const isLiveFarBelowMedian = Boolean(
    liveAnchor && referenceMedian && liveAnchor <= referenceMedian * 0.75
  );
  const effectiveGuardFloor =
    liveGuardFloor > 0 && (isLiveFarBelowMedian || (isCrash && settings?.autoSellCrashProtection !== false))
      ? Math.min(baseMedianGuardFloor, liveGuardFloor)
      : baseMedianGuardFloor;

  const flip = collectionEntry?.flip;
  // A card bought for resale never goes below what it cost.
  const minSafePrice = Math.max(recycleValue + 1, rarityFloor, flip ? computeBreakEvenPrice(flip.paid + (flip.fees || 0)) : effectiveGuardFloor);

  let rawQuick = referenceMedian ?? rarityFloor;
  if (bestBuyOrder && referenceMedian && bestBuyOrder >= referenceMedian * 0.85) {
    rawQuick = bestBuyOrder;
  } else if (lowestFixed !== null) {
    rawQuick = Math.max(rarityFloor, lowestFixed - 1);
  } else if (referenceMedian !== null) {
    rawQuick = Math.max(rarityFloor, Math.round(referenceMedian * 0.95));
  }
  const quickPrice = Math.max(minSafePrice, Math.round(rawQuick));

  const medianSource = liveTop5 ?? liveMedian20;
  const rawRecent20Median =
    medianSource !== null
      ? Math.max(rarityFloor, lowestFixed !== null ? Math.min(medianSource, lowestFixed - 1) : medianSource)
      : rawQuick;
  const recent20MedianPrice = Math.max(minSafePrice, Math.round(rawRecent20Median));

  const avgSource = liveTop5 !== null && liveAvg20 !== null ? Math.min(liveAvg20, liveTop5) : (liveTop5 ?? liveAvg20);
  const rawRecent20Avg =
    avgSource !== null
      ? Math.max(rarityFloor, lowestFixed !== null ? Math.min(Math.round(avgSource), lowestFixed - 1) : Math.round(avgSource))
      : rawQuick;
  const recent20AvgPrice = Math.max(minSafePrice, Math.round(rawRecent20Avg));

  let rawFlash = lowestFixed !== null ? Math.max(rarityFloor, lowestFixed - 1) : bestBuyOrder || minSafePrice;
  const flashPrice = Math.max(recycleValue + 1, rarityFloor, Math.round(rawFlash));

  const rawBalanced = referenceMedian ?? lowestFixed ?? rarityFloor;
  const balancedPrice = Math.max(minSafePrice, Math.round(rawBalanced));

  const rawMax = highestFixed
    ? Math.min(highestFixed, referenceMedian ? Math.round(referenceMedian * 1.25) : highestFixed)
    : referenceMedian
      ? Math.round(referenceMedian * 1.15)
      : balancedPrice;
  const maxPrice = Math.max(balancedPrice, Math.round(rawMax));

  // Patient: aim for the 7d median, but never sit more than 5% above the cheapest live offer.
  const patientPrice = Math.max(
    minSafePrice,
    lowestFixed !== null ? Math.min(balancedPrice, Math.ceil(lowestFixed * 1.05)) : balancedPrice
  );
  const strategy: PricingStrategy = profile.strategy;
  const uncappedRecommended =
    profile.tier === 'patient'
      ? patientPrice
      : strategy === 'recent20_median'
      ? recent20MedianPrice
      : strategy === 'recent20_avg'
        ? recent20AvgPrice
        : strategy === 'flash'
          ? flashPrice
          : strategy === 'max'
            ? maxPrice
            : strategy === 'balanced'
              ? balancedPrice
              : quickPrice;
  const strategyPrice =
    lowestFixed !== null && liveAnchor !== null && liveAnchor <= (referenceMedian || Infinity) * 0.75
      ? Math.min(uncappedRecommended, Math.max(minSafePrice, lowestFixed))
      : uncappedRecommended;
  const recommendedPrice = flip ? Math.max(flip.target, strategyPrice) : strategyPrice;

  const netProceeds = computeNetProceeds(recommendedPrice);
  const listingFee = computeListingFee(recommendedPrice);
  const saleTax = computeSaleTax(recommendedPrice);
  const netGainOverRecycle = netProceeds - recycleValue;

  const saleProb = estimateSaleProbability(sales7d, recommendedPrice, referenceMedian, lowestFixed);

  const minNetDiff = Number(settings?.autoSellMinNetOverRecycle ?? 2);
  const minSalesForLowMargin = 2;
  const maxRecycleNet = 6;

  const velocityFirst = profile.velocityFirst;
  const turboEnabled = profile.turbo;
  const turboMaxNet = Number(settings?.autoSellTurboMaxNetProfit ?? 4);
  const minVelocity12h = 20;
  const estimatedSales48h = sales7d !== null ? Math.round(((sales7d / 7) * 2) * 10) / 10 : null;
  const isSlowMover = sales7d !== null && (sales7d < 3 || saleProb.p12h < minVelocity12h);

  let verdict: 'VENDRE' | 'RECYCLER' | 'CONSERVER' | 'PROTÉGÉ' = 'VENDRE';
  let verdictReason = `Net ${netProceeds} ◆ (+${netGainOverRecycle} ◆ vs recyclage ${recycleValue} ◆)`;

  const allowedRecycleRarities = Array.isArray(settings?.autoRecycleRarities)
    ? settings.autoRecycleRarities
    : ['C', 'U', 'R'];

  const customMaxNetRaw = settings?.autoRecycleMaxNetByRarity?.[rarity];
  const customMaxNet =
    customMaxNetRaw !== undefined &&
    customMaxNetRaw !== null &&
    Number.isFinite(Number(customMaxNetRaw)) &&
    Number(customMaxNetRaw) > 0
      ? Math.round(Number(customMaxNetRaw))
      : 0;

  if (isPinned) {
    verdict = 'PROTÉGÉ';
    verdictReason = "Carte favorite protégée (exclue de l'auto-vente et de l'auto-recyclage)";
  } else if (flip) {
    verdictReason = `Achetée ${flip.paid} ◆ pour être revendue : ${flip.investQty ? 'elle' : "l'exemplaire que tu avais déjà"} est ${flip.investQty ? 'vendue' : 'vendu'} à ${recommendedPrice} ◆ (net ${netProceeds} ◆)`;
  } else if (
    actualMarketPrice !== null &&
    actualMarketNet !== null &&
    actualMarketNet <= recycleValue &&
    rarity !== 'L' &&
    rarity !== 'M'
  ) {
    verdict = 'RECYCLER';
    verdictReason = `Vente (${actualMarketPrice} ◆ → ${actualMarketNet} ◆ net après commission) ≤ recyclage sans frais (+${recycleValue} ◆) · Recyclage direct`;
  } else if (
    customMaxNet > 0 &&
    allowedRecycleRarities.includes(rarity) &&
    rarity !== 'L' &&
    rarity !== 'M' &&
    actualMarketPrice !== null &&
    actualMarketNet !== null &&
    actualMarketNet <= customMaxNet
  ) {
    verdict = 'RECYCLER';
    verdictReason = `Seuil Auto-Recycle (${rarity}) : marché ${actualMarketPrice} ◆ → ${actualMarketNet} ◆ net ≤ ${customMaxNet} ◆ · Recyclage immédiat (+${recycleValue} ◆)`;
  } else if (isSurging && settings?.speculateHoldSurging !== false) {
    verdict = 'CONSERVER';
    verdictReason = `📈 En forte hausse (+${trendPct}% sur 7j vs 30j) · Conservation conseillée`;
  } else if (referenceMedian === null && lowestFixed === null) {
    if (allowedRecycleRarities.includes(rarity) && rarity !== 'E' && rarity !== 'L' && rarity !== 'M') {
      verdict = 'RECYCLER';
      verdictReason = `Aucune demande marché (0 vente 30j) · Recyclage immédiat (+${recycleValue} ◆)`;
    } else {
      verdict = 'CONSERVER';
      verdictReason = 'Prix de marché inconnu';
    }
  } else if (rarity === 'L') {
    verdict = 'VENDRE';
    verdictReason = `Légendaire en surplus : mise en vente conseillée à ${recommendedPrice} ◆ (net ${netProceeds} ◆)`;
  } else if (turboEnabled && (rarity === 'C' || rarity === 'U') && netGainOverRecycle <= turboMaxNet) {
    verdict = 'RECYCLER';
    verdictReason = `⚡ Turbo Liquidité : gain modeste (+${netGainOverRecycle} ◆ net, ~${estimatedSales48h ?? 0} vte/48h) · Recyclage immédiat (+${recycleValue} ◆)`;
  } else if (turboEnabled && isSlowMover && netProceeds <= 15) {
    verdict = 'RECYCLER';
    verdictReason = `⚡ Turbo Liquidité : vente trop lente (~${estimatedSales48h ?? 0} vte/48h) · Recyclage ${recycleValue} ◆ conseillé`;
  } else if (isCrash && strategy === 'flash' && netGainOverRecycle >= minNetDiff) {
    verdict = 'VENDRE';
    verdictReason = `⚡ Vente Flash Krach (-${crashDiscountPct}% vs 7j) : placé à ${recommendedPrice} ◆ · Net ${netProceeds} ◆ (+${netGainOverRecycle} ◆ vs recyclage)`;
  } else if (isCrash && netGainOverRecycle < minNetDiff) {
    verdict = 'RECYCLER';
    verdictReason = `Krach boursier (${lowestFixed} ◆) : vente nette (${netProceeds} ◆) trop proche du recyclage (${recycleValue} ◆)`;
  } else if (velocityFirst && isSlowMover && netProceeds <= 15) {
    verdict = 'RECYCLER';
    verdictReason = `Vente stagnante pour une ${RARITY_LABELS[rarity] || rarity} (~${estimatedSales48h ?? 0} vte/48h) · Recyclage ${recycleValue} ◆ conseillé`;
  } else if (velocityFirst && isSlowMover && netProceeds > 15) {
    verdict = 'CONSERVER';
    verdictReason = `Vente lente sur 12h-48h (${saleProb.p12h}% probabilité 12h) · Évite de saturer l'un des 10 créneaux`;
  } else if (netGainOverRecycle < minNetDiff) {
    verdict = 'RECYCLER';
    verdictReason = `Rentabilité faible : net ${netProceeds} ◆ vs recyclage immédiat ${recycleValue} ◆`;
  } else if (netProceeds <= maxRecycleNet && sales7d !== null && sales7d < minSalesForLowMargin) {
    verdict = 'RECYCLER';
    verdictReason = `Trop peu liquide (${sales7d} vente(s)/7j) pour un gain net de ${netProceeds} ◆`;
  } else if (
    lowestFixed !== null &&
    lowestFixed <= rarityFloor &&
    referenceMedian !== null &&
    referenceMedian <= rarityFloor + 1 &&
    sales7d !== null &&
    sales7d < 5
  ) {
    verdict = 'RECYCLER';
    verdictReason = `Marché saturé au prix plancher (${lowestFixed} ◆) · recyclage ${recycleValue} ◆ conseillé`;
  }

  // A recycle verdict on a rarity that auto-recycle ignores would strand the card forever:
  // sell it instead whenever the sale beats the recycle value, otherwise conserve.
  if (verdict === 'RECYCLER' && !isPinned && !allowedRecycleRarities.includes(rarity)) {
    if (netProceeds > recycleValue && spare > 0) {
      verdict = 'VENDRE';
      verdictReason = `Recyclage désactivé pour ${RARITY_LABELS[rarity] || rarity} : mise en vente à ${recommendedPrice} ◆ (net ${netProceeds} ◆)`;
    } else if (actualMarketNet !== null ? actualMarketNet <= recycleValue : netProceeds <= recycleValue) {
      // NEVER turn into CONSERVER: selling loses chakra compared to commission-free recycling!
      // Keep verdict = 'RECYCLER' so the UI displays RECYCLER and the Recycler button!
    } else {
      verdict = 'CONSERVER';
      verdictReason = `Recyclage désactivé pour ${RARITY_LABELS[rarity] || rarity} · Conservation conseillée`;
    }
  }
  if (verdict === 'VENDRE') {
    if (profile.tier === 'fast') verdictReason += ' · ⚡ vente rapide';
    else if (profile.tier === 'patient') verdictReason += ' · 🕰 vente patiente';
  }

  const isUnprofitableRare =
    rarity === 'R' &&
    (actualMarketNet !== null ? actualMarketNet <= recycleValue : netProceeds <= recycleValue);

  const canAutoRecycle =
    verdict === 'RECYCLER' &&
    !isPinned &&
    recyclableSpare > 0 &&
    (allowedRecycleRarities.includes(rarity) || isUnprofitableRare);

  const canAutoSell =
    verdict === 'VENDRE' &&
    !isPinned &&
    spare > 0 &&
    (Boolean(flip) || isRarityAllowedForAutoSell(rarity, settings));

  const hourlyExpectedChakra = Math.round(((netProceeds * ((saleProb.p12h || 0) / 100)) / 12) * 100) / 100;

  const score = Math.round(
    (verdict === 'VENDRE'
      ? hourlyExpectedChakra * 10 + netGainOverRecycle * 2 + (saleProb.p12h || 0) * 0.6
      : netProceeds * 2 + (saleProb.p12h || 0) * 0.5 + (sales7d || 0) * 1.5) +
      (verdict === 'VENDRE' ? 50 : verdict === 'RECYCLER' ? 20 : 0)
  );

  const pedagogy: DecisionPedagogy = {
    decision: verdict,
    title: `${verdict === 'VENDRE' ? 'Mise en vente conseillée' : verdict === 'RECYCLER' ? 'Recyclage conseillé' : verdict === 'CONSERVER' ? 'Conservation (HODL)' : 'Carte Protégée'} : ${card?.name || `Carte #${charId}`}`,
    why: verdictReason,
    delayEstimate:
      saleProb.p12h >= 60 ? 'Rapide (< 12h)' : saleProb.p24h >= 50 ? 'Moyen (~24h)' : 'Lent (> 48h)',
    gainAnalysis: `${netProceeds} ◆ net (${netGainOverRecycle > 0 ? `+${netGainOverRecycle} ◆ net vs ${recycleValue} ◆ recyclage` : `vs ${recycleValue} ◆ recyclage`})`,
    competition: lowestFixed ? `${lowestFixed} ◆ (Offre min sur ${liveDepth?.count || 1} annonce(s))` : 'Aucune concurrence directe',
    isCrash,
    crashDiscountPct,
    hourlyExpectedChakra
  };

  return {
    characterId: charId,
    name: card?.name || collectionEntry?.name || `Carte #${charId}`,
    series: card?.series || collectionEntry?.series || '',
    rarity,
    owned: Math.max(0, Number(collectionEntry?.qty) || 1),
    spare,
    recyclableSpare,
    recycleValue,
    referenceMedian,
    lowestFixed,
    highestFixed,
    liveMedian20,
    liveAvg20,
    isCrash,
    crashDiscountPct,
    sales7d: sales7d || 0,
    sales12h: estimatedSales48h ? Math.round(estimatedSales48h / 4) : 0,
    isSlowMover,
    isSurging,
    trendPct,
    verdict,
    verdictReason,
    pinned: isPinned,
    flip,
    canAutoSell,
    canAutoRecycle,
    sellTier: profile.tier,
    sellProfile: profile,
    score,
    hourlyExpectedChakra,
    prices: {
      quick: quickPrice,
      recent20Median: recent20MedianPrice,
      recent20Avg: recent20AvgPrice,
      flash: flashPrice,
      balanced: balancedPrice,
      max: maxPrice,
      recommended: recommendedPrice,
      undercut: quickPrice,
      median: referenceMedian || recommendedPrice,
      minSafe: minSafePrice
    },
    fees: {
      sellerTax: saleTax,
      depositFee: listingFee,
      netProceeds,
      netGainOverRecycle
    },
    saleProb,
    pedagogy
  };
}

/**
 * Quick: what the pilot would ask to sell first. Best: the usual price, but never more than 5 % above
 * the cheapest offer, so that the listing still has a chance within 48 hours.
 */
export function salePrices(ev: Pick<DuplicateCard, 'lowestFixed' | 'prices'>): { quick: number; best: number } {
  const { recommended = 0, undercut = 0, median = 0, quick = undercut, balanced = median } = ev.prices ?? {};
  const patient = ev.lowestFixed != null ? Math.min(balanced, Math.ceil(ev.lowestFixed * 1.05)) : balanced;
  return { quick, best: Math.max(quick, recommended, patient) };
}
