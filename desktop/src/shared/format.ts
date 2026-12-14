export const num = (n: number): string => n.toLocaleString('fr-FR');
export const chakra = (n: number): string => `${num(n)} ◆`;
/** Chakra earned, fees already taken off, then what is left once the cards bought are paid. */
export const earned = (gained: number, spent: number): string => `${chakra(gained)} (net : ${chakra(gained - spent)})`;
export const plural = (n: number, one: string, many = `${one}s`): string => `${num(n)} ${n > 1 ? many : one}`;
