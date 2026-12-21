/**
 * The sign-in client of a build without Supabase env (`vite preview`, the Playwright runs): nobody is signed in, the
 * sign-in buttons are drawn as on the live site, and pressing one says where sign-in works. It makes no request.
 */
import type { AuthClient, SignInLinkResult } from './auth';

export const PREVIEW_SIGN_IN = 'Sign-in works on share-a-deck.hintwise.org, not in this preview.';

export function previewAuthClient(): AuthClient {
  const refused = async () => ({ data: { provider: 'google', url: null, user: null, session: null }, error: { message: PREVIEW_SIGN_IN } });
  const auth = {
    getSession: async () => ({ data: { session: null }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { id: 'preview', callback: () => undefined, unsubscribe: () => undefined } } }),
    signInWithOAuth: refused,
    verifyOtp: refused,
    signOut: async () => ({ error: null }),
  };
  return { auth } as unknown as AuthClient;
}

export async function previewSendLink(): Promise<SignInLinkResult> {
  return { status: 'error', message: PREVIEW_SIGN_IN };
}
