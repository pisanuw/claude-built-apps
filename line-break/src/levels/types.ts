/** Where a level's paragraph comes from (AC-12). */
export interface LevelSource {
  readonly author: string;
  readonly authorDied: number;
  readonly work: string;
  /** The year of first publication (of the translation, for a translation). */
  readonly published: number;
  readonly translator?: string;
  readonly translatorDied?: number;
  /** Where the passage was cut or joined. */
  readonly excerpt?: string;
}
