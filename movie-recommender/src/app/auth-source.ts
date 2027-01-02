/**
 * The page's view of the sign-in, over the one shared supabase-js client (the template's): who is signed in now,
 * every sign-in event, and "Sign out" (local scope, the template's signOut). Events are passed on after the library's
 * own turn ends (a zero timer), because a call into the same client from inside its callback waits on the lock the
 * callback runs under.
 */
import type { SupabaseClient, User } from '@supabase/supabase-js';
import type { AuthSource, Person } from '../ui/app';

type AuthClient = Pick<SupabaseClient, 'auth'>;

const personOf = (u: User | null | undefined): Person | null => (u ? { id: u.id, email: u.email ?? null } : null);

export function authSource(client: AuthClient, later: (f: () => void) => void = (f) => void setTimeout(f, 0)): AuthSource {
  return {
    async current() {
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      return personOf(data.session?.user);
    },
    subscribe(cb) {
      const { data } = client.auth.onAuthStateChange((_event, session) => {
        const p = personOf(session?.user);
        later(() => cb(p));
      });
      return () => data.subscription.unsubscribe();
    },
    signOut: () => client.auth.signOut({ scope: 'local' }),
  };
}
