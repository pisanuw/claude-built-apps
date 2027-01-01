// The platform's cookieless analytics, added by the deploy (scripts/site-analytics.mjs), merges into the
// HintwiseGlobal that hw-theme.d.ts declares.
export {};

declare global {
  interface HintwiseGlobal {
    track?(name: string, props?: Record<string, string>): void;
  }
}
