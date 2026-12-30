/**
 * The live site's account wiring (RTT-1, D-169): the sign-in events, and the stores of a person, each request with
 * that person's token (src/lib/tokens.ts). main.ts passes the page's one Supabase client for both arguments; the tests
 * pass a data client and an auth client whose stored session can lag the events, as another tab's sign-in makes it.
 */
import { onAuth, type AuthClient } from './auth';
import { SupabaseDeckRepository, SupabasePersonStore, type DeckClient } from './repository';
import { SupabaseAdmin } from './sharing';
import { sessionTokens, type TokenOptions } from './tokens';
import type { Person } from '../ui/app';

export function liveAccount(data: DeckClient, auth: AuthClient, opts: TokenOptions = {}) {
  const tokens = sessionTokens(async () => (await auth.auth.getSession()).data.session, opts);
  const tokenFor = (p: Person) => tokens.tokenFor(p.id);
  return {
    /** The event's session is kept before the page hears of the person (main.ts used to drop it). */
    onPerson: (cb: (p: Person | null) => void) =>
      void onAuth((u, session) => {
        tokens.remember(session);
        cb(u ? { id: u.id, email: u.email ?? null } : null);
      }, auth),
    storeFor: (p: Person) => new SupabasePersonStore(data, () => tokenFor(p)),
    decksFor: (p: Person) => new SupabaseDeckRepository(data, () => tokenFor(p)),
    adminFor: (p: Person) => new SupabaseAdmin(data, () => tokenFor(p)),
    tokenFor,
  };
}
