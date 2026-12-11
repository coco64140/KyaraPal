// Error helpers kept apart from api.ts, so tests that mock api.ts still get them.

/** Error thrown by kyaraApi for a non-OK HTTP answer. */
export class KyaraApiError extends Error {
  constructor(message: string, readonly status: number, readonly code: string) {
    super(message);
    this.name = 'KyaraApiError';
  }
}

/** Readable message of anything thrown, including non-Error values. */
export function errorText(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (err && typeof err === 'object' && 'message' in err) return String((err as { message: unknown }).message);
  return String(err);
}

/** API error code (e.g. 'too_many_listings') of anything thrown, if it has one. */
export function errorCode(err: unknown): string | undefined {
  const code = err && typeof err === 'object' ? (err as { code?: unknown }).code : undefined;
  return typeof code === 'string' ? code : undefined;
}

/** HTTP status of a failed API call, if known. */
export function errorStatus(err: unknown): number | undefined {
  const status = err && typeof err === 'object' ? (err as { status?: unknown }).status : undefined;
  return typeof status === 'number' ? status : undefined;
}
