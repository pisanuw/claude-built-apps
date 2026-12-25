/**
 * The entry: the theme switch first (so <hw-theme-toggle> is defined before the page draws), the stylesheet as a
 * file (Vite links it in the head, after the theme snippet), then the page. Sign-in and the database are used only
 * when the build has the Supabase values (deploy/target.yml); a build without them draws the sign-in buttons with a
 * client that signs nobody in and makes no request (src/lib/preview.ts).
 */
import './lib/hw-theme.js';
import './styles.css';
import { mountSignIn, onAuth } from './lib/auth';
import { previewAuthClient, previewSendLink } from './lib/preview';
import { deleteAccountControl } from './lib/account';
import { MemoryWorld, SupabaseDeckRepository, SupabasePersonStore } from './lib/repository';
import { InMemoryPublicDecks, seedFixtures, SupabaseAdmin, SupabasePublicDecks } from './lib/sharing';
import { getPublicSupabase, getSupabase, hasSupabase } from './lib/supabase';
import { mountApp } from './ui/app';

const root = document.getElementById('app');
if (!root) throw new Error('index.html needs <div id="app">');

const live = hasSupabase();
/**
 * A build without Supabase env (`vite preview`, the Playwright runs) has the two fixture decks of section 4, seeded on
 * every load into page memory, so a fresh load of `#/d/ember777cake` or `#/d/zebra2345gem` finds them; a build with
 * env has none.
 */
function previewLinks() {
  const world = new MemoryWorld();
  seedFixtures(world);
  return new InMemoryPublicDecks(world);
}
mountApp(root, {
  mountSignIn: live
    ? (el) => void mountSignIn(el)
    : (el) => void mountSignIn(el, { client: previewAuthClient(), profileClient: false, sendLink: previewSendLink, completeFromUrl: false, storage: null }),
  onPerson: live ? (cb) => void onAuth((u) => cb(u ? { id: u.id, email: u.email ?? null } : null)) : (cb) => cb(null),
  storeFor: () => (live ? new SupabasePersonStore(getSupabase()) : null),
  // The signed-in person's decks (milestone 5): the client carries the session, so one repository serves whoever is
  // signed in; a build without the database has none, and its pages ask to sign in.
  decksFor: live ? () => new SupabaseDeckRepository(getSupabase()) : undefined,
  accountControl: live ? (onDone) => deleteAccountControl({ client: getSupabase(), onDone }) : null,
  // The editor's draft lives in the tab (AC-57) in every build since milestone 4, so the `#/draft` routes play it.
  draftStorage: () => window.sessionStorage,
  // Milestone 5b: the shared deck's calls on a client that carries no person, and the admin's with the session.
  publicDecks: live ? new SupabasePublicDecks(getPublicSupabase()) : previewLinks(),
  adminFor: live ? () => new SupabaseAdmin(getSupabase()) : undefined,
});
