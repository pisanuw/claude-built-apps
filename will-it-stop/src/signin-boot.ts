/**
 * Sign-in, loaded after the page is up (main.ts), so that supabase-js is not in the way of the first paint (AC-50):
 * the template's controls at the right of the top bar, the signed-in person, and their history through the
 * signed-in client (AC-39, AC-40; SPEC section 5).
 */
import { mountSignIn, onAuth } from './lib/auth';
import { supabaseCloud, type DbClient } from './lib/cloud';
import { getSupabase } from './lib/supabase';
import type { SignIn } from './ui/session';

export const signIn: SignIn = {
  onAuth: (cb) => onAuth((user) => cb(user ? { id: user.id, email: user.email ?? null } : null)),
  mountSignIn: (host, deleteFetch) => mountSignIn(host, { deleteOptions: { fetch: deleteFetch } }),
  cloudFor: (person) => supabaseCloud(getSupabase() as unknown as DbClient, person.id),
};
