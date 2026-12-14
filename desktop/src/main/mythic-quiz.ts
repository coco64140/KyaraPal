import type { CatalogCard } from '../shared/types';
import { SERIES_CLUES } from './quiz-clues';

/** One thing to guess: the series, then the character. */
export interface QuizRound {
  /** What is written once found. */
  solution: string;
  accepted: string[];
  clues: string[];
}
type Fetch = (url: string, init: RequestInit) => Promise<Response>;

const ANILIST = 'https://graphql.anilist.co';
const QUERY = `query ($search: String) {
  Page(perPage: 10) {
    media(search: $search, sort: POPULARITY_DESC, isAdult: false) {
      type format title { romaji english } synonyms genres startDate { year }
      tags { name rank isMediaSpoiler isGeneralSpoiler }
      studios(isMain: true) { nodes { name } }
      characters(sort: FAVOURITES_DESC, perPage: 25) {
        edges { role node { name { full alternative } gender age dateOfBirth { day month } } }
      }
    }
  }
}`;
const GENRES: Record<string, string> = {
  Action: 'action', Adventure: 'aventure', Comedy: 'comédie', Drama: 'drame', Fantasy: 'fantastique', Horror: 'horreur',
  'Mahou Shoujo': 'magical girl', Mecha: 'robots géants', Music: 'musique', Mystery: 'mystère', Psychological: 'psychologique', Romance: 'romance',
  'Sci-Fi': 'science-fiction', 'Slice of Life': 'tranche de vie', Sports: 'sport', Supernatural: 'surnaturel', Thriller: 'thriller'
};
/** AniList tags worth a clue. The others are ignored. */
const THEMES: Record<string, string> = {
  Magic: 'magie', Demons: 'démons', School: 'école', Swordplay: "combats à l'épée", 'Super Power': 'super-pouvoirs', Military: 'armée', War: 'guerre',
  Revenge: 'vengeance', Survival: 'survie', Tragedy: 'tragédie', Dystopian: 'société oppressante', 'Post-Apocalyptic': 'fin du monde', Isekai: 'autre monde',
  Reincarnation: 'réincarnation', 'Time Manipulation': 'voyage dans le temps', Dragons: 'dragons', Vampire: 'vampires', Zombie: 'zombies', Ghost: 'fantômes',
  Youkai: 'esprits japonais', Robots: 'robots', Cyberpunk: 'cyberpunk', Space: 'espace', Aliens: 'extraterrestres', Pirates: 'pirates', Ninja: 'ninjas',
  Samurai: 'samouraïs', Historical: 'époque ancienne', Medieval: 'Moyen Âge', Detective: 'enquêtes', Crime: 'crime', Gangs: 'gangs', Assassins: 'assassins',
  Espionage: 'espionnage', 'Martial Arts': 'arts martiaux', 'Death Game': 'jeu mortel', 'Video Games': 'jeux vidéo', 'Virtual World': 'monde virtuel',
  Gods: 'dieux', Mythology: 'mythologie', Football: 'football', Basketball: 'basket', Volleyball: 'volley', Boxing: 'boxe', Cars: 'voitures', Food: 'cuisine',
  Idol: 'idoles', Band: 'groupe de musique', 'Love Triangle': 'triangle amoureux', 'Found Family': 'famille de cœur', 'Monster Girl': 'filles monstres',
  Witch: 'sorcières', Guns: 'armes à feu', Philosophy: 'philosophie', Politics: 'politique', Amnesia: 'amnésie', Curses: 'malédictions', Animals: 'animaux'
};
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const ARTICLES = new Set(['l', 'le', 'la', 'les', 'the', 'a', 'an']);
const RARITIES = 'CURELM';
/** What a pull holds when Kyara gave no series. */
const NO_SERIES = /^\s*(autre|other|inconnu|unknown)?\s*$/i;

interface AniCharacter {
  role?: string;
  node: { name: { full: string; alternative?: string[] }; gender?: string | null; age?: string | null; dateOfBirth?: { day?: number | null; month?: number | null } };
}
interface AniMedia {
  type?: string;
  format?: string;
  title: { romaji?: string | null; english?: string | null };
  synonyms?: string[];
  genres?: string[];
  startDate?: { year?: number | null };
  tags?: Array<{ name: string; rank: number; isMediaSpoiler?: boolean; isGeneralSpoiler?: boolean }>;
  studios?: { nodes: Array<{ name: string }> };
  characters?: { edges: AniCharacter[] };
}

const plain = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/×/g, 'x');
function wordsOf(text: string): string[] {
  const words = plain(text).split(/[^a-z0-9]+/).filter(Boolean);
  const kept = words.filter((w) => !ARTICLES.has(w));
  // "L" is a character too.
  return kept.length ? kept : words;
}

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + Number(a[i - 1] !== b[j - 1])));
    row = next;
  }
  return row[b.length];
}

/** Forgives typos and the several ways to write a Japanese name, except in short words. */
function isClose(a: string, b: string): boolean {
  const size = Math.max(a.length, b.length);
  return distance(a, b) <= (size < 5 ? 0 : size < 9 ? 1 : 2);
}

/** Every word of the shorter name is in the other, in any order. */
function isSameName(a: string, b: string): boolean {
  const [short, long] = [wordsOf(a), wordsOf(b)].sort((x, y) => x.length - y.length);
  return short.length > 0 && short.every((w) => long.some((other) => isClose(w, other)));
}

const holds = (words: string[], part: string[]): boolean => ` ${words.join(' ')} `.includes(` ${part.join(' ')} `);

export function isRightAnswer(answer: string, accepted: string[]): boolean {
  const words = wordsOf(answer);
  return words.length > 0 && accepted.some((title) => {
    const expected = wordsOf(title);
    return expected.length > 0 && (isClose(words.join(''), expected.join('')) || holds(words, expected));
  });
}

export const isGivingUp = (answer: string): boolean =>
  /^((je |j )?(ne |n )?(sais|sait) pas|(j )?abandonne|(je )?donne (ma )?langue au chat)$/.test(plain(answer).replace(/[^a-z]+/g, ' ').trim());

const unique = (values: Array<string | null | undefined>): string[] =>
  [...new Set(values.filter((v): v is string => Boolean(v && wordsOf(v).length)))];

/** "Ban" gives "B _ _". */
const blanks = (text: string): string =>
  text.split(/\s+/).map((word) => {
    const first = word.search(/[\p{L}\p{N}]/u);
    return word.slice(0, first + 1) + word.slice(first + 1).replace(/[\p{L}\p{N}]/gu, ' _');
  }).join('   ');

/** A title, and the part before its subtitle when that still means something. */
function titleForms(title: string): string[] {
  const main = title.split(/\s*[:(]\s*|\s+-\s*/)[0];
  return main.length >= 5 ? [title, main] : [title];
}

async function askAniList(fetchImpl: Fetch, series: string, name: string): Promise<{ media: AniMedia; character?: AniCharacter } | null> {
  try {
    const res = await fetchImpl(ANILIST, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ query: QUERY, variables: { search: series } }),
      signal: AbortSignal.timeout(10_000)
    });
    const body = (await res.json()) as { data?: { Page?: { media?: AniMedia[] } } };
    const found = body.data?.Page?.media || [];
    for (const media of found) {
      const character = media.characters?.edges.find((c) => isSameName(c.node.name.full, name));
      if (character) return { media, character };
    }
    // Without the character, only a matching title proves that it is the right series.
    const media = found.find((m) => isRightAnswer(series, unique([m.title.english, m.title.romaji, ...(m.synonyms || [])])));
    return media ? { media } : null;
  } catch {
    // The quiz is still playable with the letters alone.
    return null;
  }
}

function seriesFacts(media: AniMedia): string[] {
  const genres = (media.genres || []).map((g) => GENRES[g]).filter(Boolean).slice(0, 4);
  const themes = (media.tags || [])
    .filter((t) => !t.isMediaSpoiler && !t.isGeneralSpoiler && THEMES[t.name])
    .sort((a, b) => b.rank - a.rank).slice(0, 4).map((t) => THEMES[t.name]);
  const studio = media.studios?.nodes[0]?.name;
  const kind = media.type === 'MANGA' ? 'Un manga' : media.format === 'MOVIE' ? 'Un film' : 'Un anime';
  return [
    genres.length ? `${kind}${media.startDate?.year ? ` de ${media.startDate.year}` : ''}, genre : ${genres.join(', ')}.` : '',
    [themes.length ? `On y trouve : ${themes.join(', ')}.` : '', studio ? `Studio : ${studio}.` : ''].filter(Boolean).join(' ')
  ].filter(Boolean);
}

function characterFacts({ role, node }: AniCharacter, name: string): string[] {
  const own = wordsOf(name);
  const who = [
    role === 'MAIN' ? 'personnage principal' : 'personnage secondaire',
    node.gender === 'Female' ? 'féminin' : node.gender === 'Male' ? 'masculin' : '',
    node.age && /^\d+$/.test(node.age) ? `, ${node.age} ans` : ''
  ].filter(Boolean).join(' ').replace(' ,', ',');
  const nickname = node.name.alternative?.find((n) => wordsOf(n).length && !wordsOf(n).some((w) => own.some((o) => isClose(w, o))));
  const { day, month } = node.dateOfBirth || {};
  return [
    `C'est un ${who}.`,
    nickname ? `On l'appelle aussi « ${nickname} ».` : day && month ? `Son anniversaire est le ${day === 1 ? '1er' : day} ${MONTHS[month - 1]}.` : ''
  ].filter(Boolean);
}

/** At most three clues per round: hand-written ones, or facts from AniList, then the letters. */
export async function buildQuiz(card: { name: string; series: string }, catalog: CatalogCard[], fetchImpl: Fetch): Promise<QuizRound[]> {
  // "Ban (Purgatoire)" is still Ban.
  const name = card.name.replace(/\s*[([].*$/, '').trim() || card.name;
  const title = wordsOf(card.series);
  const known = SERIES_CLUES.find((s) => s.titles.some((t) => holds(title.slice(0, wordsOf(t).length), wordsOf(t))));
  // The longest name wins: "Goku Black" is not "Goku".
  const knownName = Object.keys(known?.characters || {}).filter((n) => isSameName(n, name))
    .sort((a, b) => Math.abs(wordsOf(a).length - wordsOf(name).length) - Math.abs(wordsOf(b).length - wordsOf(name).length))[0];
  const hasSeries = !NO_SERIES.test(card.series);
  const found = hasSeries && !knownName ? await askAniList(fetchImpl, card.series, name) : null;

  const own = wordsOf(name);
  const friends = catalog
    .filter((c) => c.series === card.series && !wordsOf(c.name).some((w) => title.includes(w) || own.includes(w)))
    .sort((a, b) => RARITIES.indexOf(b.rarity) - RARITIES.indexOf(a.rarity))
    .slice(0, 2).map((c) => c.name);

  const rounds: QuizRound[] = [];
  if (hasSeries) {
    const titles = [card.series, ...(known?.titles || []), found?.media.title.english, found?.media.title.romaji, ...(found?.media.synonyms || [])];
    rounds.push({
      solution: card.series,
      accepted: unique(titles.flatMap((t) => (t ? titleForms(t) : []))),
      clues: [
        ...(known?.clues || (found ? seriesFacts(found.media) : [])),
        `${friends.length ? `On y croise ${friends.join(' et ')}. ` : ''}Titre : ${blanks(card.series)}`
      ]
    });
  }
  rounds.push({
    solution: name,
    // shortcut: a family name alone is accepted even when several characters share it, compare with the cards of the series if that feels too easy.
    accepted: unique([name, knownName, ...own.filter((w) => w.length >= 3)]),
    clues: [
      ...(known && knownName ? known.characters[knownName] : found?.character ? characterFacts(found.character, name) : []),
      `Nom : ${blanks(name)}`
    ]
  });
  return rounds;
}
