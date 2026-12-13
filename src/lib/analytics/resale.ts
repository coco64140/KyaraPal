import type { ResaleDeal } from '../../types/kyara';
import { computeNetProceeds } from './fees';

const TRACK_MS = 30 * 24 * 3600 * 1000;

/** An unsold purchase keeps its copies reserved for sale for 30 days. */
export const isDealTracked = (deal: ResaleDeal, now = Date.now()): boolean => !deal.soldAt && now - deal.at < TRACK_MS;

/** What a purchase earns once resold at `price`, after Kyara's fees, including those of the listings that found no buyer. */
export const dealGain = (deal: ResaleDeal, price: number): number => computeNetProceeds(price) - deal.paid - (deal.fees || 0);
