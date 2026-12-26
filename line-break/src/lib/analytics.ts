/**
 * The game's own events for the platform's cookieless analytics (AC-36): `window.hintwise.track`, added by the deploy.
 * Only level and world ids and whether a setting was optimal; never anything the player typed.
 */
type Props = Record<string, string | number | boolean>;

export function track(name: 'level_start' | 'level_solved' | 'world_done', props: Props): void {
  try {
    (window as unknown as { hintwise?: { track?: (n: string, p: Props) => void } }).hintwise?.track?.(name, props);
  } catch {
    // Analytics never breaks the game.
  }
}
