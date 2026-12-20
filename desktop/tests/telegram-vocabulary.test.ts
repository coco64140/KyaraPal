import { describe, expect, it } from 'vitest';
import { isNear, parsePhrase } from '../src/main/telegram-phrases';

const now = new Date(2026, 11, 16, 14).getTime();
const read = (text: string) => {
  const p = parsePhrase(text, now);
  if (!p) return null;
  if (p.kind === 'command') return p.command;
  if (p.kind === 'goal') return `goal:${p.name}${p.max ? `<${p.max}` : ''}`;
  if (p.kind === 'sell') return `sell:${p.name}`;
  if (p.kind === 'search') return `search:${p.query}`;
  if (p.kind === 'pause') return p.until ? 'pause-until' : 'pause';
  return p.kind;
};

describe('telegram vocabulary', () => {
  const cases: Array<[string, string | null]> = [
    ['Salut, tu peux me faire un bilan stp ?', 'accueil'],
    ["Combien j'ai de chakra ?", 'accueil'],
    ['quoi de neuf', 'accueil'],
    ["Qu'est-ce que tu as fait cette nuit ?", 'accueil'],
    ['ou en est ma pity', 'accueil'],
    ['ça tourne ?', 'accueil'],
    ["qu'est-ce que j'ai vendu", 'ventes'],
    ['montre moi mes annonces', 'ventes'],
    ['les bonnes affaires du moment', 'trading'],
    ["il y a des demandes ?", 'demandes'],
    ['quoi valider', 'demandes'],
    ['retire une carte de la vente', 'retirer'],
    ['analyse ma collection', 'analyse'],
    ['que sais-tu faire', 'aide'],
    ['merci beaucoup !', 'merci'],
    ['coucou', 'bonjour'],
    ['ok', 'merci'],
    ['mets Shinobu en vente au meilleur prix', 'sell:shinobu'],
    ['Peux-tu vendre gojo stp', 'sell:gojo'],
    ['vends mes doublons épiques', 'sell-spares'],
    ["j'aimerais avoir Ken Kaneki pour 2000", 'goal:ken kaneki<2000'],
    ['chope moi gojo', 'goal:gojo'],
    ['achète la carte Itachi max 1500', 'goal:itachi<1500'],
    ['je veux savoir mes ventes', 'ventes'],
    ['infos sur gojo', 'search:gojo'],
    ['combien vaut Itachi', 'search:itachi'],
    ['stop', 'pause'],
    ['arrête tout', 'pause'],
    ['dors jusqu\'à demain', 'pause-until'],
    ['stop pendant 2 heures', 'pause-until'],
    ['vas-y relance les pilotes', 'resume'],
    ['go', 'resume'],
    ["c'est reparti", 'resume'],
    ['laisse tomber mon objectif', 'stop-goal'],
    ['bialn', 'accueil'],
    ['mes vnetes', 'ventes'],
    ['gojo', null],
    ['mythique au-dessus de 1000', null],
    ['Alpha Vendetta', null],
    ['pourquoi le ciel est bleu', 'unknown']
  ];
  it.each(cases)('%s', (text, want) => expect(read(text)).toBe(want));

  it('allows small typos only in long words', () => {
    expect(isNear('chakra', 'chakar')).toBe(true);
    expect(isNear('gojo', 'goku')).toBe(false);
  });

  it('suggests screens for a sentence it does not understand', () => {
    const p = parsePhrase('raconte moi une blague');
    expect(p?.kind).toBe('unknown');
    if (p?.kind === 'unknown') expect(p.suggestions.length).toBe(3);
  });
});
