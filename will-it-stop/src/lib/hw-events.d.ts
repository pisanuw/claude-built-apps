// window.hintwise.track from hw-events.js (added by the deploy; see platform/src/analytics/hw-events.js). It merges
// with hw-theme.d.ts's HintwiseGlobal.
export {};

declare global {
  interface HintwiseGlobal {
    track?: (name: string, props?: Record<string, string | number | boolean>, value?: number) => void;
  }
}
