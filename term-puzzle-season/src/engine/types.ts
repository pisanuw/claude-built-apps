/** What every library puzzle gives the page (SPEC section 4, "The library"; AC-9, AC-28, AC-41). */
export interface Generated {
  /** The player's input text, exactly as shown and downloaded. */
  input: string;
  /** One answer per stage, as the normalised text (an integer or a short lower-case word). */
  answers: string[];
}

export interface PuzzleStage {
  /** The statement of the stage, plain text, paragraphs separated by a blank line. */
  statement: string;
}

export interface LibraryPuzzle {
  id: string;
  title: string;
  level: 1 | 2 | 3;
  /** One sentence for the picker. */
  blurb: string;
  concepts: string[];
  stages: PuzzleStage[];
  /** A fixed small input whose answers `solve` reproduces; shown in the statement. */
  example: { input: string; answers: string[] };
  /** Builder's note: what it is, the nearest well-known puzzle it resembles, how this one differs. */
  originality: { what: string; nearest: string; differs: string };
  /** The largest input it may make (SPEC AC-41's level limits). */
  maxInput: { lines: number; bytes: number };
  generate(seed: number): Generated;
  /** Reads only the input text. */
  solve(input: string): string[];
}
