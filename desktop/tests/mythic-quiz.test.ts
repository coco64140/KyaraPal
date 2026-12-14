import { describe, expect, it, vi } from 'vitest';
import { buildQuiz, isGivingUp, isRightAnswer } from '../src/main/mythic-quiz';
import { SERIES_CLUES } from '../src/main/quiz-clues';

const offline = async () => { throw new Error('offline'); };
const card = (id: number, name: string, series: string, rarity = 'M') => ({ id, name, series, rarity });

describe('mythic quiz', () => {
  it('gives three clues for the series, then three for the character', async () => {
    const series = 'The Seven Deadly Sins';
    const fetchImpl = vi.fn(offline);
    const [anime, character] = await buildQuiz({ name: 'Ban', series }, [card(1, 'Ban', series), card(2, 'Meliodas', series), card(3, 'Hawk', series, 'C'), card(4, 'Diane', series, 'L')], fetchImpl);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(anime.clues).toHaveLength(3);
    expect(anime.clues[2]).toBe('On y croise Meliodas et Diane. Titre : T _ _   S _ _ _ _   D _ _ _ _ _   S _ _ _');
    expect(character.clues).toHaveLength(3);
    expect(character.clues[2]).toBe('Nom : B _ _');
    for (const answer of ['seven deadly sins', 'nanatsu no taizai', "c'est seven deadly sins", 'sevn deadly sin']) expect(isRightAnswer(answer, anime.accepted)).toBe(true);
    for (const answer of ['naruto', 'seven', '???']) expect(isRightAnswer(answer, anime.accepted)).toBe(false);
    expect([isRightAnswer('ban', character.accepted), isRightAnswer('bam', character.accepted)]).toEqual([true, false]);
  });

  it('understands half a name, another spelling, and a player who gives up', async () => {
    const [anime, character] = await buildQuiz({ name: 'Satoru Gojo (Jeune)', series: 'Jujutsu Kaisen' }, [], offline);
    expect(isRightAnswer('JJK', anime.accepted)).toBe(true);
    for (const answer of ['gojo', 'Gojo Satoru', 'satoru gojou']) expect(isRightAnswer(answer, character.accepted)).toBe(true);
    expect(isRightAnswer('geto', character.accepted)).toBe(false);
    for (const answer of ['je sais pas', 'Je ne sais pas !', "j'abandonne", 'je donne ma langue au chat']) expect(isGivingUp(answer)).toBe(true);
    expect(isGivingUp('Saitama')).toBe(false);
    const [, black] = await buildQuiz({ name: 'Goku Black', series: 'Dragon Ball Super' }, [], offline);
    expect(black.clues[0]).toBe("Il a volé le corps d'un autre.");
  });

  it('asks AniList about a series without clues of its own, and plays with the letters if it is down', async () => {
    const media = {
      type: 'ANIME', format: 'TV', title: { romaji: 'Kaguya-sama', english: 'Kaguya-sama: Love is War' }, synonyms: [], genres: ['Comedy', 'Romance'], startDate: { year: 2019 },
      tags: [{ name: 'School', rank: 90 }, { name: 'Tragedy', rank: 99, isMediaSpoiler: true }], studios: { nodes: [{ name: 'A-1 Pictures' }] },
      characters: { edges: [{ role: 'MAIN', node: { name: { full: 'Chika Fujiwara', alternative: ['Fujiwara', 'Love Detective'] }, gender: 'Female', age: '16' } }] }
    };
    const wanted = { name: 'Fujiwara Chika', series: 'Kaguya-sama: Love is War' };
    const [anime, character] = await buildQuiz(wanted, [], async () => Response.json({ data: { Page: { media: [media] } } }));
    expect(anime.clues.slice(0, 2)).toEqual(['Un anime de 2019, genre : comédie, romance.', 'On y trouve : école. Studio : A-1 Pictures.']);
    expect(character.clues.slice(0, 2)).toEqual(["C'est un personnage principal féminin, 16 ans.", "On l'appelle aussi « Love Detective »."]);
    expect(isRightAnswer('kaguya sama', anime.accepted)).toBe(true);
    expect((await buildQuiz(wanted, [], offline)).map((r) => r.clues.length)).toEqual([1, 1]);
    expect(await buildQuiz({ name: 'Inconnu', series: 'Autre' }, [], offline)).toHaveLength(1);
  });

  it('never writes the answer in a clue', async () => {
    for (const { titles, clues, characters } of SERIES_CLUES) {
      for (const clue of clues) expect(isRightAnswer(clue, titles), clue).toBe(false);
      for (const [name, own] of Object.entries(characters)) {
        const rounds = await buildQuiz({ name, series: titles[0] }, [], offline);
        expect(rounds[1].clues.slice(0, 2), name).toEqual(own);
        for (const clue of own) expect(isRightAnswer(clue, [...rounds[1].accepted, ...titles]), `${name} : ${clue}`).toBe(false);
      }
    }
  });
});
