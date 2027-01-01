// The platform's cookieless analytics, added by the deploy (scripts/site-analytics.mjs), merges into the
// HintwiseGlobal that hw-theme.d.ts declares.
export {};

declare global {
  interface HintwiseGlobal {
    track?(name: string, props?: Record<string, string>): void;
  }
}

declare global {
  interface ImportMetaEnv {
    /** `on` switches free replies on in this build (SPEC section 6; AC-26). */
    readonly VITE_FREE_REPLIES?: string;
    /** The bot check's public site key; the platform's when empty (S2-3). */
    readonly VITE_TURNSTILE_SITE_KEY?: string;
  }
}
