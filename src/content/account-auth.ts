export interface UnauthenticatedSnapshot {
  updatedAt: number;
  authenticated: false;
  isGuest: boolean;
  guestPseudo: string | null;
  error: string;
}

/**
 * Returns true when Kyara's `/me/bootstrap` payload represents an anonymous guest
 * session rather than a real Discord/email/Google-linked player account.
 */
interface GuestCheckFields {
  isGuest?: unknown;
  guest?: unknown;
  anonymous?: unknown;
  discord?: { id?: unknown; username?: unknown } | null;
  email?: unknown;
  google?: unknown;
  googleId?: unknown;
  authProvider?: unknown;
  pseudo?: unknown;
  trust?: { market?: unknown; ranking?: unknown } | null;
}

export function isGuestKyaraAccount(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return true;
  const me = raw as GuestCheckFields;
  if (me.isGuest === true || me.guest === true || me.anonymous === true) return true;

  const hasDiscord = Boolean(me.discord && (me.discord.id || me.discord.username));
  const hasOtherAuth = Boolean(me.email || me.google || me.googleId || me.authProvider);
  if (hasDiscord || hasOtherAuth) return false;

  if ('discord' in me && !me.discord) return true;
  if (typeof me.pseudo === 'string' && /^(invit[eé]|guest)\b/i.test(me.pseudo.trim())) return true;
  if (me.trust && typeof me.trust === 'object' && me.trust.market === false && me.trust.ranking === false) {
    return true;
  }
  return false;
}

/** Builds a standardized unauthenticated dashboard payload for storage and the floating HUD. */
export function buildUnauthenticatedSnapshot(
  error: string,
  opts: { isGuest?: boolean; guestPseudo?: string | null } = {}
): UnauthenticatedSnapshot {
  return {
    updatedAt: Date.now(),
    authenticated: false,
    isGuest: Boolean(opts.isGuest),
    guestPseudo: opts.guestPseudo ?? null,
    error
  };
}
