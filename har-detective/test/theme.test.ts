// @vitest-environment jsdom
// The light and dark mode switch (platform/src/theme/README.md, "The test an app copies").
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { initApp } from '../src/ui/app';

const sha = (s: string | Uint8Array, enc: 'hex' | 'base64'): string => createHash('sha256').update(s).digest(enc);

// Compared with the source in this repository, so a change to platform/src/theme
// fails here until the copy is updated (platform/test/theme-copies.test.ts checks
// every app's copy the same way).
const SOURCE = '../platform/src/theme/';
const HW_THEME_SHA256 = sha(readFileSync(`${SOURCE}hw-theme.js`), 'hex');
const THEME_INIT_CSP = `'sha256-${sha(readFileSync(`${SOURCE}theme-init.js`), 'base64')}'`;
const html = readFileSync('index.html', 'utf8');
const css = readFileSync('src/ui/styles.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const main = readFileSync('src/main.ts', 'utf8');

describe('the copies of the shared switch', () => {
  it('hw-theme.js is the platform copy, unchanged', () => {
    expect(sha(readFileSync('src/lib/hw-theme.js'), 'hex')).toBe(HW_THEME_SHA256);
  });

  it('the head snippet is unchanged and runs before any stylesheet', () => {
    const head = html.slice(0, html.indexOf('</head>'));
    const m = head.match(/<script>([^<]*hw-theme[^<]*)<\/script>/);
    expect(m).not.toBeNull();
    expect(`'sha256-${sha(m![1], 'base64')}'`).toBe(THEME_INIT_CSP);
    const stylesheet = head.search(/<link[^>]+stylesheet|<style/);
    expect(stylesheet === -1 || head.indexOf(m![0]) < stylesheet).toBe(true);
  });

  it('main.ts loads hw-theme.js first, before the stylesheet and before it draws the header', () => {
    const at = main.indexOf("import './lib/hw-theme.js';");
    expect(at).toBeGreaterThan(-1);
    expect(at).toBeLessThan(main.indexOf("import './ui/styles.css';"));
  });

  it('the stylesheet is linked in the head, not added by the script (no flash of the device theme)', () => {
    // The head check above passes when the head has no stylesheet; Vite links one that main.ts imports as a file.
    expect(main).toMatch(/^import '\.\/ui\/styles\.css';$/m);
    expect(main).not.toMatch(/\.css\?inline/);
    expect(main).not.toMatch(/createElement\(\s*['"]style['"]/);
  });
});

const rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lum = (c: number[]): number => {
  const [r, g, b] = c.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: number[], b: number[]): number => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const mix = (a: number[], b: number[], share: number): number[] => a.map((v, i) => share * v + (1 - share) * b[i]);
const PRINT = /@media\s+print\s*\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}/g;
const SCREEN_ATTR = /@media\s+screen\s*\{\s*:root\[data-theme="dark"\]\s*\{[^}]*\}\s*\}/g;
const SCREEN_DEVICE = /@media\s+screen\s+and\s+\(prefers-color-scheme:\s*dark\)\s*\{\s*:root:not\(\[data-theme="light"\]\)\s*\{[^}]*\}\s*\}/g;

/** What a row on the marker draws with: each page token and the one that takes its place there. */
const ON_MARKER: [string, string][] = [
  ['--ink', '--on-marker'],
  ['--muted', '--on-marker'],
  ['--danger-text', '--m-danger'],
  ...['sky', 'amber', 'violet', 'green', 'pink', 'rose', 'blue', 'teal', 'slate'].map((c): [string, string] => [`--c-${c}`, `--m-${c}`]),
];

describe('the palette', () => {
  const block = (re: RegExp): string | undefined => css.match(re)?.[1].replace(/\s+/g, ' ').trim();
  const tokens = (re: RegExp): Record<string, string> =>
    Object.fromEntries([...(css.match(re)?.[1] ?? '').matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1], m[2].toLowerCase()]));
  const light = tokens(/:root\s*\{([^}]*)\}/);
  const dark = tokens(/:root\[data-theme="dark"\]\s*\{([^}]*)\}/);

  it('is the same for the switch and for the device setting', () => {
    const attr = block(/:root\[data-theme="dark"\]\s*\{([^}]*)\}/);
    expect(attr).toBeTruthy();
    expect(block(/:root:not\(\[data-theme="light"\]\)\s*\{([^}]*)\}/)).toBe(attr);
  });

  it('keeps both dark blocks to the screen, so paper gets the light set', () => {
    // Paper is white (browsers leave backgrounds out), so the dark set's pale text would not read there.
    expect(css).toMatch(new RegExp(SCREEN_ATTR.source));
    expect(css).toMatch(new RegExp(SCREEN_DEVICE.source));
    // No other rule follows the theme or the device setting, which print would then follow too.
    expect(css.replace(SCREEN_ATTR, '').replace(SCREEN_DEVICE, '')).not.toMatch(/data-theme|prefers-color-scheme/);
  });

  it('leaves the switch off paper', () => {
    const print = [...css.matchAll(PRINT)].map((m) => m[1]).join('\n');
    expect(print).toMatch(/(?:^|[\s,}])hw-theme-toggle\s*\{\s*display:\s*none\s*!important;?\s*\}/);
  });

  it('sets every colour the light theme sets', () => {
    const names = (re: RegExp): string[] => [...(css.match(re)?.[1] ?? '').matchAll(/(--[\w-]+):/g)].map((m) => m[1]).sort();
    const darkNames = names(/:root\[data-theme="dark"\]\s*\{([^}]*)\}/);
    // Each dark token is one the light theme sets too; a colour the dark set leaves out keeps its light value on purpose.
    for (const n of darkNames) expect(names(/:root\s*\{([^}]*)\}/), n).toContain(n);
    // 31 for the page and 12 for what is drawn on the marker.
    expect(Object.keys(light)).toHaveLength(43);
    expect(names(/:root\[data-theme="dark"\]\s*\{([^}]*)\}/)).toEqual(expect.arrayContaining(ON_MARKER.map(([, t]) => t)));
    expect(block(/:root\s*\{([^}]*)\}/)).toContain('color-scheme: light;');
    expect(block(/:root\[data-theme="dark"\]\s*\{([^}]*)\}/)).toContain('color-scheme: dark;');
  });

  it('meets WCAG AA for text, and 3:1 for field edges and the other edges it lists, in both themes', () => {
    const text: [string, string][] = [
      ['--ink', '--bg'],
      ['--ink', '--panel'],
      ['--ink', '--wf-alt'],
      ['--ink', '--fix-bg'],
      ['--ink', '--accent-soft'],
      ['--muted', '--bg'],
      ['--muted', '--panel'],
      ['--muted', '--wf-alt'],
      ['--muted', '--accent-soft'],
      ['--accent', '--bg'],
      ['--accent', '--panel'],
      ['--on-accent', '--accent'],
      ['--on-badge', '--high'],
      ['--on-badge', '--medium'],
      ['--on-badge', '--low'],
      ['--danger-text', '--panel'],
      ['--danger-text', '--wf-alt'],
      ['--error-ink', '--error-bg'],
    ];
    for (const [theme, t] of [['light', light], ['dark', { ...light, ...dark }]] as const) {
      for (const [fg, bg] of text) expect(ratio(rgb(t[fg]), rgb(t[bg])), `${theme}: ${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      // The drop zone's dashed edge (--line was 1.48:1).
      for (const bg of ["--panel", "--bg"]) expect(ratio(rgb(t['--drop-border']), rgb(t[bg])), `${theme}: --drop-border on ${bg}`).toBeGreaterThanOrEqual(3);
      // The focus ring.
      for (const bg of ["--panel", "--bg"]) expect(ratio(rgb(t['--accent']), rgb(t[bg])), `${theme}: --accent on ${bg}`).toBeGreaterThanOrEqual(3);
    }
  });

  it("gives the switch's outline 3:1 against the header, in both themes", () => {
    // hw-theme.js draws the outline as a share of the text colour over what is behind it.
    const share = Number(readFileSync('src/lib/hw-theme.js', 'utf8').match(/currentColor (\d+)%/)![1]) / 100;
    expect(share).toBeGreaterThan(0);
    for (const t of [light, { ...light, ...dark }]) {
      const [ink, bg] = [rgb(t['--ink']), rgb(t['--bg'])];
      expect(ratio(mix(ink, bg, share), bg)).toBeGreaterThanOrEqual(3);
    }
  });

  it('writes no colour outside the token blocks', () => {
    
    const ALLOWED: [string, string][] = [

    ];
    const rest = css.replace(SCREEN_DEVICE, '').replace(SCREEN_ATTR, '').replace(/:root\s*\{[^}]*\}/g, '');
    const COLOUR =
      /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(|(?<![\w-])(?:white|black|red|green|blue|gray|grey|silver|yellow|orange|purple|pink|navy|teal|maroon)(?![\w-])/gi;
    const found: string[] = [];
    for (const [, selectors, body] of rest.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      for (const colour of body.match(COLOUR) ?? []) {
        for (const selector of selectors.split(',').map((x) => x.trim().replace(/\s+/g, ' '))) {
          if (!ALLOWED.some(([s, col]) => s === selector && col === colour.toLowerCase())) found.push(`${selector}: ${colour}`);
        }
      }
    }
    expect(found).toEqual([]);
  });
});

// Every rule whose selector matches the element, media queries included.
const rulesFor = (el: Element): string =>
  [...css.matchAll(/([^{}@]+)\{([^{}]*)\}/g)]
    .filter(([, s]) =>
      s.split(',').some((x) => {
        try {
          return el.matches(x.trim());
        } catch {
          return false; // selectors jsdom does not take
        }
      }),
    )
    .map((m) => m[2])
    .join(';');
const rules = (selector: string): string =>
  [...css.matchAll(/([^{}@]+)\{([^{}]*)\}/g)].filter(([, s]) => s.split(',').some((x) => x.trim() === selector)).map((m) => m[2]).join(';');

const FIELDS =
  'textarea, select, input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="color"]):not([type="file"]):not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"])';


/** The switch is the last thing in a one-line title row, right after the h1, inside a header. */
function expectInTitleRow(root: ParentNode): void {
  const toggles = root.querySelectorAll('hw-theme-toggle');
  expect(toggles).toHaveLength(1);
  const row = toggles[0].parentElement!;
  expect(row.classList.contains('title-row')).toBe(true);
  expect(row.lastElementChild).toBe(toggles[0]);
  expect(toggles[0].previousElementSibling?.tagName).toBe('H1');
  expect(row.closest('header')).not.toBeNull();
  const own = rulesFor(row);
  expect(own).toMatch(/display:\s*flex/);
  expect(own).toMatch(/justify-content:\s*space-between/);
  expect(own).not.toMatch(/flex-wrap:\s*wrap|flex-flow:[^;]*\bwrap\b/);
  expect(rulesFor(row.querySelector('h1')!)).toMatch(/min-width:\s*0/);
  expect(rules('hw-theme-toggle:not([hidden])')).toMatch(/flex:\s*none/);
  // In a header that wraps (flex-wrap), the row takes a whole line, so the switch is never alone on one.
  const header = row.parentElement!;
  if (/flex-wrap:\s*wrap/.test(rulesFor(header))) expect(own).toMatch(/flex:\s*1 1 100%|flex-basis:\s*100%/);
}

/** A box that scrolls sideways is reachable by keyboard: a focusable region with a name (axe: scrollable-region-focusable). */
function expectRegion(box: Element | null, name: string): void {
  expect(box, name).not.toBeNull();
  expect(box!.getAttribute('tabindex')).toBe('0');
  expect(box!.getAttribute('role')).toBe('region');
  expect(box!.getAttribute('aria-label')).toBe(name);
}
const SERIES = ["--c-sky", "--c-amber", "--c-violet", "--c-green", "--c-pink", "--c-rose", "--c-blue", "--c-teal", "--c-slate"];

describe('the switch in the header', () => {
  beforeAll(async () => {
    await import('../src/lib/hw-theme.js');
    localStorage.clear();
    // jsdom has no scrollIntoView; "Show in waterfall" calls it.
    Element.prototype.scrollIntoView = () => {};
    document.body.innerHTML = '<div id="app"></div>';
    initApp(document.getElementById('app')!);
  });
  beforeEach(() => {
    window.hintwise!.theme!.set(null);
  });
  const root = (): HTMLElement => document.getElementById('app')!;
  const button = (): HTMLButtonElement => root().querySelector('header hw-theme-toggle')!.shadowRoot!.querySelector('button')!;

  it('ends the title row above the tagline, and says what it will do', () => {
    expectInTitleRow(root());
    expect(root().querySelector('header .title-row + .tagline')).not.toBeNull();
    expect(button().getAttribute('aria-label')).toBe('Switch to dark mode');
  });

  it('switches the page at once and remembers the choice', () => {
    button().click();
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('hw-theme')).toBe('dark');
    expect(button().getAttribute('aria-label')).toBe('Switch to light mode');
    button().click();
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(localStorage.getItem('hw-theme')).toBe('light');
  });

  it('names the drop zone by its visible text (axe: label-content-name-mismatch, "Load a HAR file")', () => {
    const drop = root().querySelector('#dropzone')!;
    expect(drop.getAttribute('role')).toBe('button');
    expect(drop.hasAttribute('aria-label')).toBe(false);
    expect(drop.textContent).toMatch(/Drop a \.har file here or click to choose one/);
    expect(rules('.dropzone')).toMatch(/border:\s*2px dashed var\(--drop-border\)/);
  });

  it('draws the waterfall, its legend and its filters with the tokens, not fixed colours', () => {
    root().querySelector<HTMLButtonElement>('#sample-btn')!.click();
    const svg = root().querySelector('#waterfall svg')!;
    expect(svg.outerHTML).not.toMatch(/(?:fill|stroke)="#|style="/);
    const used = new Set([...svg.querySelectorAll('[class]')].flatMap((n) => [...n.classList]));
    for (const cls of ['wf-grid', 'wf-tick', 'wf-alt', 'wf-label', 'p-wait', 't-document']) expect(used, cls).toContain(cls);
    const swatches = [...root().querySelectorAll('.swatch')];
    expect(swatches.length).toBeGreaterThan(6);
    for (const s of swatches) expect(s.hasAttribute('style')).toBe(false);
    // Every phase and type class in use has a rule with its series token, as a fill and as a background.
    for (const cls of new Set([...used, ...swatches.flatMap((s) => [...s.classList])].filter((c) => /^[pt]-/.test(c)))) {
      const own = rules(`.${cls}`) || rulesFor(svg.querySelector(`.${cls}`) ?? root().querySelector(`.swatch.${cls}`)!);
      expect(own, cls).toMatch(/fill:\s*var\(--c-[a-z]+\);\s*background:\s*var\(--c-[a-z]+\)/);
    }
    for (const [sel, prop, token] of [['.wf-grid', 'stroke', '--wf-grid'], ['.wf-tick', 'fill', '--muted'], ['.wf-alt', 'fill', '--wf-alt'], ['.wf-hl', 'fill', '--wf-hl'], ['.wf-label', 'fill', '--ink'], ['.wf-label.failed', 'fill', '--danger-text']]) {
      expect(rules(sel), sel).toMatch(new RegExp(`${prop}:\\s*var\\(${token}\\)`));
    }
  });

  it('gives each request type, and each phase, a colour no other of its key has', () => {
    const colour = (cls: string): string => rules(`.${cls}`).match(/fill:\s*var\((--c-[a-z]+)\)/)![1];
    const types = ['document', 'script', 'stylesheet', 'image', 'font', 'xhr', 'media', 'other'].map((t) => colour(`t-${t}`));
    const phases = ['blocked', 'dns', 'connect', 'send', 'wait', 'receive'].map((p) => colour(`p-${p}`));
    expect(new Set(types).size).toBe(types.length);
    expect(new Set(phases).size).toBe(phases.length);
  });

  it('lets a long figure wrap at its unit instead of leaving its cell', () => {
    expect(rules('.stat .value')).toMatch(/overflow-wrap:\s*break-word/);
    expect(rules('.stat .value')).not.toMatch(/nowrap/);
  });

  it('highlights a finding\'s rows with the token, and keeps the waterfall a named region in the tab order', () => {
    root().querySelector<HTMLButtonElement>('button[data-highlight="0"]')!.click();
    expect(root().querySelector('#waterfall svg .wf-hl')).not.toBeNull();
    // It scrolls sideways at every width below 960 px (axe: scrollable-region-focusable).
    expectRegion(root().querySelector('#waterfall'), 'Waterfall');
    expect(rules(':focus-visible')).toMatch(/outline:\s*2px solid var\(--accent\)/);
    // A finding's impact wraps under its title on a phone (it widened the page to 350 px at 320).
    expect(rules('.finding summary')).toMatch(/flex-wrap:\s*wrap/);
    expect(root().querySelectorAll(FIELDS)).toHaveLength(0);
  });

  it('keeps the badges\' fill on paper, and gives a primary button the ink there', () => {
    expect(rules('.badge')).toMatch(/color:\s*var\(--on-badge\)/);
    for (const level of ['high', 'medium', 'low']) expect(rules(`.badge.${level}`)).toMatch(new RegExp(`background:\\s*var\\(--${level}\\)`));
    const print = [...css.matchAll(PRINT)].map((m) => m[1]).join('\n');
    expect(print).toMatch(/\.badge\s*\{\s*print-color-adjust:\s*exact;\s*-webkit-print-color-adjust:\s*exact;?\s*\}/);
    expect(print).toMatch(/button\.primary\s*\{\s*color:\s*var\(--ink\);?\s*\}/);
    expect(css.match(/@media print/g)).toHaveLength(1);
    expect(css.indexOf('@media print')).toBeGreaterThan(css.indexOf('button.primary {'));
  });
});

describe("the waterfall's colours on its rows", () => {
  // Rows are the panel, every other one --wf-alt, and a highlighted one a translucent tint over the panel.
  const value = (re: RegExp, name: string): string => (css.match(re)?.[1] ?? '').match(new RegExp(`${name}:\\s*([^;]+);`))?.[1].trim() ?? '';
  const LIGHT = /:root\s*\{([^}]*)\}/;
  const DARK = /:root\[data-theme="dark"\]\s*\{([^}]*)\}/;
  const rgba = (v: string): [number[], number] => {
    const m = v.match(/rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)/)!;
    return [[+m[1], +m[2], +m[3]], +m[4]];
  };
  it('keeps names 4.5:1 and the phases and types 3:1 on every row, in both themes (#22c55e was 2.28:1, #f59e0b 2.15:1 in light)', () => {
    for (const re of [LIGHT, DARK]) {
      const get = (n: string): string => value(re, n) || value(LIGHT, n);
      const [c, a] = rgba(get('--wf-hl'));
      const rows = { plain: rgb(get('--panel')), alt: rgb(get('--wf-alt')), highlighted: mix(c, rgb(get('--panel')), a) };
      for (const [name, row] of Object.entries(rows)) {
        // On a highlighted row the colours are the marker's own (the next test checks the stylesheet swaps them).
        const drawn = (t: string): string => (name === 'highlighted' ? new Map(ON_MARKER).get(t)! : t);
        for (const fg of ['--ink', '--muted', '--danger-text']) expect(ratio(rgb(get(drawn(fg))), row), `${fg} on ${name}`).toBeGreaterThanOrEqual(4.5);
        for (const s of SERIES) expect(ratio(rgb(get(drawn(s))), row), `${s} on ${name}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('swaps every one of those colours on the marker, and the preview note and the strips\' ticks have theirs', () => {
    const swapped = [...rules('.wf-marked').matchAll(/(--[\w-]+):\s*var\((--[\w-]+)\)/g)].map((m) => [m[1], m[2]]);
    expect(swapped).toEqual(ON_MARKER);
    expect(rules('.preview-note')).toMatch(/color:\s*var\(--on-marker\)/);
    expect(rules('.wf-hl ~ .strip-tick')).toMatch(/fill:\s*var\(--tick\)/);
    expect(rules('.mark-hit')).toMatch(/fill:\s*var\(--on-marker\)/);
  });

  it('keeps the marker yellow on the dark panel: bright, and 3:1 against it', () => {
    const [c, a] = rgba(value(DARK, '--wf-hl'));
    const panel = rgb(value(DARK, '--panel'));
    const drawn = mix(c, panel, a);
    expect(ratio(drawn, panel)).toBeGreaterThanOrEqual(7);
    expect(drawn[2]).toBeLessThan(drawn[1] / 2);
    for (const re of [LIGHT, DARK]) {
      const [hue, share] = rgba(value(re, '--wf-hl'));
      expect(ratio(rgb(value(re, '--tick')), mix(hue, rgb(value(re, '--panel')), share)), 'a strip\'s tick').toBeGreaterThanOrEqual(4.5);
    }
  });
});

