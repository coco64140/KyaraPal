export const num = (n: number): string => n.toLocaleString('fr-FR');
export const chakra = (n: number): string => `${num(n)} ◆`;
export const plural = (n: number, one: string, many = `${one}s`): string => `${num(n)} ${n > 1 ? many : one}`;
