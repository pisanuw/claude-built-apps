/**
 * SPEC section 5, "What is kept": P-1 to P-7 word for word, as CR-13 left them (hintwise-workflow
 * projects/nobody-said-that/spec/SPEC.md at e7214977). Copied from the spec, not from src/core/messages.ts, so a test that
 * compares the page with these fails when the page's words drift from the spec's (AC-36, AC-38).
 */
export const SPEC_PRIVACY = [
  // P-1
  "In this browser: the number of each case you solved, how many lines you crossed out and how many tries it took, until you clear them or add them to your account (some browsers, such as Safari, also clear them after some days without a visit); and the notebook you are writing, until you close the tab or press Sign out (a tab your browser reopens or duplicates still has it). If you sign in, this browser also keeps your sign-in, with your email address and name, until you press Sign out, so press it on a shared computer. The sign-in also holds your account's id, the keys that keep you signed in and, if you used Google, your picture's address and other details Google sends. If you ask for a sign-in code, it also keeps a random id for this browser, which the sign-in service uses against abuse and which stays after Sign out until you clear this site's data, and when you last asked, until you sign in. While cases you agreed to add wait to be saved, it keeps them with your account's id. Your solved cases are sent to your account only if you sign in. Your notebook is not sent to HintWise.",
  // P-2
  "If you sign in, HintWise keeps your email address and name, when you first and last used this app, and each case you solved, with how many lines you crossed out, how many tries it took and when. These are kept until you delete your progress (the solved cases) or your account (all of them). Nothing expires.",
  // P-3
  "You see your own records. HintWise admins see your email address, your name, when you first and last used the app and how many cases you solved. Nobody else sees them.",
  // P-4
  "Download my progress gives you a file, nobody-said-that-progress.json, with when you first and last used the app and your solved cases.",
  // P-5
  "Your account and progress are stored by Supabase in the eastern United States. Google is involved only if you sign in with Google. Resend sends the sign-in email, and a request for one is logged with scrambled identifiers for 30 days. Cloudflare Turnstile checks that you are not a bot when email sign-in asks for it. Netlify serves this page and does not receive the part of the address after the #.",
  // P-6
  "A notebook you send travels inside its link. Anyone who has the link can read it.",
  // P-7
  "Visits are counted without cookies, including which case was opened or solved, never your lines. You can delete your progress or your account from My data, or clear the cases this browser holds there.",
] as const;
