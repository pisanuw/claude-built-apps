// AC-35: the board's colours. axe and the accessibility-lens do not check the board's lines, so this reads
// the colour tokens in light, in dark from both places a dark value is set (the `data-theme` block and the
// device block, which must agree), and in each theme's solved style, and finds at least 3:1 for every line and
// mark and 4.5:1 for the digits and labels against the board's background. It also scans the board's drawing
// module and the style rules, outside the token definitions, for a literal colour or a part opacity.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/styles.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

const LIGHT = /:root\s*\{([^}]*)\}/;
const DARK_SWITCH = /@media\s+screen\s*\{\s*:root\[data-theme="dark"\]\s*\{([^}]*)\}\s*\}/;
const DARK_DEVICE = /@media\s+screen\s+and\s+\(prefers-color-scheme:\s*dark\)\s*\{\s*:root:not\(\[data-theme="light"\]\)\s*\{([^}]*)\}\s*\}/;

function tokens(re: RegExp): Map<string, string> {
  const body = css.match(re)?.[1];
  if (body === undefined) throw new Error(`no block ${re}`);
  return new Map([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
}

const light = tokens(LIGHT);
const themes: [string, Map<string, string>][] = [
  ['light', light],
  ['dark (switch)', new Map([...light, ...tokens(DARK_SWITCH)])],
  ['dark (device)', new Map([...light, ...tokens(DARK_DEVICE)])],
];

const rgb = (hex: string) => {
  expect(hex, 'a token is a six-digit hex colour').toMatch(/^#[0-9a-f]{6}$/i);
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
};
const luminance = (hex: string) => {
  const [r, g, b] = rgb(hex)
    .map((v) => v / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** Every line and mark the board draws, by the token it is drawn in (src/styles.css, "The board"). */
const MARKS: Record<string, string> = {
  wires: '--wire',
  comparators: '--comp',
  'the 1 line': '--one',
  'the 0 line': '--zero',
  'the swap mark': '--swap',
  'the misplaced-output circle': '--misplaced',
  'the chosen-wire mark': '--choose',
  'the hover preview': '--preview',
  'the focus ring': '--focus',
  'the board edge and the wire buttons column': '--control-border',
};
/** The solved style draws its wires, comparators and the real numbers' lines in these, with its own edge. */
const SOLVED_MARKS: Record<string, string> = {
  'solved wires': '--solved-wire',
  'solved comparators and the real numbers\' lines': '--solved-comp',
  'the solved edge': '--solved-border',
};
/** Text on the board: the digits (inputs and outputs), the real numbers' labels and "unsorted". */
const TEXT: Record<string, string> = { digits: '--digit', 'number labels': '--label', '"unsorted"': '--misplaced', 'wire numbers': '--text' };

describe('the board\'s colour tokens (AC-35)', () => {
  it('the two dark blocks agree, token for token, and every token has a value in each theme', () => {
    expect([...tokens(DARK_DEVICE)]).toEqual([...tokens(DARK_SWITCH)]);
    expect([...tokens(DARK_SWITCH).keys()].sort()).toEqual([...light.keys()].filter((k) => k.startsWith('--')).sort());
  });

  for (const [theme, t] of themes) {
    it(`${theme}: every line and mark is at least 3:1 and every digit and label 4.5:1, on the board and in the solved style`, () => {
      const low: string[] = [];
      const check = (what: string, fg: string, bg: string, min: number) => {
        const r = contrast(t.get(fg) as string, t.get(bg) as string);
        if (r < min) low.push(`${what} (${fg} on ${bg}): ${r.toFixed(2)}`);
      };
      for (const bg of ['--board-bg', '--solved-bg']) {
        for (const [what, fg] of Object.entries({ ...MARKS, ...SOLVED_MARKS })) check(what, fg, bg, 3);
        for (const [what, fg] of Object.entries(TEXT)) check(what, fg, bg, 4.5);
      }
      expect(low).toEqual([]);
    });
  }

  it('every token the board\'s rules draw with is one of those checked', () => {
    const checked = new Set([...Object.values(MARKS), ...Object.values(SOLVED_MARKS), ...Object.values(TEXT), '--board-bg', '--solved-bg']);
    const used = new Set<string>();
    for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!/\.board|\.wire-button|\.their-board/.test(selectors)) continue;
      for (const m of body.matchAll(/var\((--[\w-]+)\)/g)) used.add(m[1]);
    }
    expect(used.size).toBeGreaterThan(10);
    expect([...used].filter((u) => !checked.has(u))).toEqual([]);
  });
});

/** The CSS named colours (CSS Color 4), besides the keywords the criterion allows. */
const NAMED =
  'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen'.split(
    ' ',
  );
const LITERAL = new RegExp(`#[0-9a-f]{3,8}\\b|\\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\\(|(?<![\\w-])(?:${NAMED.join('|')})(?![\\w-])`, 'gi');

describe('no literal colour and no part opacity outside the tokens (AC-35)', () => {
  it('the board\'s drawing module and its movement write no colour; only the fade-in uses opacity', () => {
    for (const file of ['src/ui/board.ts', 'src/ui/motion.ts']) {
      const code = readFileSync(file, 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      // Every string the module writes: attribute names and values, class names, keyframes.
      const strings = [...code.matchAll(/'([^'\\]*)'|`([^`\\]*)`|"([^"\\]*)"/g)].map((m) => m[1] ?? m[2] ?? m[3]);
      for (const s of strings) expect(s.match(LITERAL), `${file}: '${s}'`).toBeNull();
      const keys = [...code.matchAll(/(?:^|[\s{,'"])(opacity|stroke-opacity|fill-opacity|strokeOpacity|fillOpacity)['"]?\s*:\s*([^,}\n]+)/gm)];
      const below = keys.filter((m) => Number(m[2]) < 1);
      if (file.endsWith('motion.ts')) {
        // The fade-in, from 0 to 1, is the one allowed: FADE's first keyframe.
        expect(below.map((m) => `${m[1]}: ${m[2].trim()}`)).toEqual(['opacity: 0']);
        expect(code).toMatch(/const FADE: Keyframe\[\] = \[\{ opacity: 0 \}, \{ opacity: 1 \}\];/);
      } else expect(below).toEqual([]);
    }
  });

  it('the style rules write no colour outside the token blocks, and no opacity below 1', () => {
    const rest = css.replace(DARK_DEVICE, '').replace(DARK_SWITCH, '').replace(LIGHT, '');
    const found: string[] = [];
    for (const [, selectors, body] of rest.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      for (const decl of body.split(';')) {
        const [prop, ...value] = decl.split(':');
        if (!prop || value.length === 0) continue;
        for (const colour of value.join(':').match(LITERAL) ?? []) found.push(`${selectors.trim()} { ${prop.trim()}: ${colour} }`);
        if (/^\s*(?:opacity|stroke-opacity|fill-opacity)\s*$/.test(prop) && Number(value.join(':').trim()) < 1) found.push(`${selectors.trim()}: ${decl.trim()}`);
      }
    }
    expect(found).toEqual([]);
  });

  it('the scan finds what it looks for (a check of the check)', () => {
    for (const bad of ['#fff', '#1d4ed8', 'rgb(0 0 0)', 'hsl(0,0%,0%)', 'red', 'rebeccapurple', 'White']) expect(bad.match(LITERAL), bad).not.toBeNull();
    for (const ok of ['none', 'transparent', 'currentColor', 'var(--wire)', 'white-space', 'nowrap', 'ui-monospace', 'round', 'middle']) expect(ok.match(LITERAL), ok).toBeNull();
  });
});
