/**
 * Sign-in, loaded after the page is up (main.ts), so that supabase-js is not in the way of the first paint (AC-50):
 * the template's controls at the right of the top bar, the signed-in person, and their history through a Data API
 * client of their own, which sends a request only while the sign-in session is still theirs (lib/person-client.ts;
 * AC-39, AC-40; SPEC section 5).
 */
import { mountSignIn, onAuth } from './lib/auth';
import { supabaseCloud } from './lib/cloud';
import { personClient, type SessionNow } from './lib/person-client';
import { getSupabase, supabaseEnv } from './lib/supabase';
import type { SignIn } from './ui/session';

/** The sign-in session this tab holds now (supabase-js reads it from shared storage, so another tab's change shows). */
const sessionNow = async (): Promise<SessionNow | null> => {
  const { data } = await getSupabase().auth.getSession();
  return data.session ? { userId: data.session.user.id, token: data.session.access_token } : null;
};

export const signIn: SignIn = {
  onAuth: (cb) => onAuth((user) => cb(user ? { id: user.id, email: user.email ?? null } : null)),
  mountSignIn: (host, deleteFetch) => mountSignIn(host, { deleteOptions: { fetch: deleteFetch } }),
  cloudFor: (person) => {
    const env = supabaseEnv()!;
    return supabaseCloud(personClient(env.url, env.anonKey, person.id, sessionNow), person.id);
  },
};
