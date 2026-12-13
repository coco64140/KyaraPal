import type { CommandResponse } from '../../../src/types/messages';
import { chakra, plural } from '../shared/format';

export type AccountAction = 'cycle' | 'boosters' | 'sell' | 'recycle' | 'buy' | 'games' | 'unblock';

export const ACTION_COMMANDS: Record<AccountAction, Record<string, unknown>> = {
  cycle: { type: 'km:cmd:run-cycle' },
  boosters: { type: 'km:cmd:open-recommended' },
  sell: { type: 'km:cmd:sell-now' },
  recycle: { type: 'km:cmd:recycle-now' },
  buy: { type: 'km:cmd:run-market-watch' },
  games: { type: 'km:cmd:run-games-farm', manual: true },
  unblock: { type: 'km:cmd:cancel-rebirth-blocking-listings' }
};

/** One plain sentence telling what a manual action changed. */
export function describeResult(action: AccountAction, res: Partial<CommandResponse> | null | undefined): string {
  if (!res?.ok) return res?.error || "L'action n'a pas abouti.";
  const list = (parts: Array<[number | undefined, string, string?]>, none: string) =>
    parts.filter(([n]) => n).map(([n, one, many]) => plural(n!, one, many)).join(', ') || none;
  switch (action) {
    case 'cycle':
      return list([
        [res.summary?.opened, 'booster ouvert', 'boosters ouverts'],
        [res.summary?.listed, 'carte mise en vente', 'cartes mises en vente'],
        [res.summary?.recycledCopies, 'carte recyclée', 'cartes recyclées'],
        [res.summary?.bought, 'carte achetée', 'cartes achetées']
      ], 'Rien à faire pour le moment.');
    case 'boosters':
      return 'Booster ouvert.';
    case 'sell':
      return list([
        [res.sellRes?.listedCount, 'carte mise en vente', 'cartes mises en vente'],
        [res.sellRes?.repriced, 'annonce remise à jour', 'annonces remises à jour'],
        [res.sellRes?.recycledCopies, 'carte recyclée', 'cartes recyclées']
      ], 'Rien de nouveau en vente. Les cartes qui attendent ton accord sont dans À valider.');
    case 'recycle':
      return res.recRes?.recycledCopies
        ? `${plural(res.recRes.recycledCopies, 'carte recyclée', 'cartes recyclées')}, ${chakra(res.recRes.chakraGained ?? 0)} gagnés`
        : 'Aucune carte à recycler pour le moment.';
    case 'buy':
      return list([[res.boughtCount, 'carte achetée', 'cartes achetées']], 'Aucune offre intéressante pour le moment.');
    case 'games':
      return list([
        [res.playedGames, 'partie jouée', 'parties jouées'],
        [res.ticketsEarned, 'ticket gagné', 'tickets gagnés']
      ], 'Les parties sont lancées.');
    case 'unblock':
      return list([[res.cancelledCount, 'annonce retirée', 'annonces retirées']], 'Aucune annonce à retirer.');
  }
}
