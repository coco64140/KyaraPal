import { describe, expect, it } from 'vitest';
import { KyaraApiError, errorCode, errorStatus, errorText } from '../src/content/errors';

describe('error helpers', () => {
  it('read message, code and status from API errors, plain errors and thrown non-errors', () => {
    const api = new KyaraApiError('Trop de ventes', 409, 'too_many_listings');
    expect([errorText(api), errorCode(api), errorStatus(api)]).toEqual(['Trop de ventes', 'too_many_listings', 409]);
    expect([errorText(new Error('x')), errorCode(new Error('x')), errorStatus(new Error('x'))]).toEqual(['x', undefined, undefined]);
    expect(errorText('boom')).toBe('boom');
    expect(errorText({ message: 'objet' })).toBe('objet');
    expect([errorCode(null), errorStatus(undefined), errorCode({ code: 42 })]).toEqual([undefined, undefined, undefined]);
  });
});
