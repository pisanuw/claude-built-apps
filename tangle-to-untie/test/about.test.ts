// @vitest-environment jsdom
/**
 * "How it works" (about.html): AC-37 (the three moves drawn by the app's own code, before and after with the region
 * outlined, from the 18-move way; why the first move must add a crossing; Goeritz and the two sources; the grid
 * sentence; "For teaching" with a replay link) and AC-46 (the privacy note).
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { faces, size, WAY } from '../src/engine/engine';
import { onBoard, regionOfMove, regionPathData } from '../src/draw/board';
import { createClient } from '@supabase/supabase-js';
import { aboutContent, GRID_NOTE, PICTURE, PRIVACY_HEAD, PRIVACY_ROWS, SERVICES, SHOWN, SIGN_IN_KEPT, withAbout } from '../src/ui/about';
import { BROWSER_ID_KEY, CODE_ASKED_KEY } from '../src/lib/auth';
import { CLIENT_OPTIONS } from '../src/lib/supabase';
import { KEY, WARM_KEY } from '../src/ui/store';
import { ANN, ANON_KEY, sessionFor, STORAGE_KEY, URL_, userJson } from './hub';
import { readLine } from '../src/ui/game';

function page(): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = aboutContent();
  return root;
}

describe('AC-37 How it works', () => {
  it('shows the slide (move 2), the pull apart (move 4) and the untwist (move 7) of the 18-move way, before and after', () => {
    const root = page();
    const figs = [...root.querySelectorAll<HTMLElement>('figure.move-shown')];
    expect(figs.map((f) => [f.dataset.step, f.dataset.kind])).toEqual([
      ['2', 'R3'],
      ['4', 'R2-'],
      ['7', 'R1-'],
    ]);
    const tokens = WAY.split('-');
    expect([tokens[1][0], tokens[3][0], tokens[6][0]]).toEqual(['s', 'p', 'u']);
    const line = (readLine(WAY, 18) as NonNullable<ReturnType<typeof readLine>>).line;
    for (const f of figs) {
      const step = Number(f.dataset.step);
      const [before, after] = [...f.querySelectorAll('svg.board-svg')];
      // the app's own drawing: the same strand path as the puzzle draws at this size
      expect(before.querySelectorAll('[data-crossing]')).toHaveLength(size(line[step - 1].diagram));
      expect(after.querySelectorAll('[data-crossing]')).toHaveLength(size(line[step].diagram));
      // before: the move's region outlined, exactly
      const prev = line[step - 1];
      const region = regionOfMove(prev.drawn, line[step].move as never);
      const d = regionPathData(prev.drawn, onBoard(prev.drawn, PICTURE), region);
      expect([...before.querySelectorAll('path.outline')].map((p) => p.getAttribute('d'))).toEqual([d]);
      // the region has the corners the move needs: 3 for a slide, 2 for a pull apart, 1 for an untwist
      expect(region).toHaveLength({ R3: 3, 'R2-': 2, 'R1-': 1 }[f.dataset.kind as 'R3']);
      // after: the place of the move outlined (AC-26's outline)
      expect(after.querySelectorAll('path.outline').length).toBeGreaterThan(0);
      expect(before.getAttribute('role')).toBe('img');
      expect(before.getAttribute('aria-label')).toMatch(/^Before the (slide|pull apart|untwist): \d+ crossings; the region is outlined\.$/);
      expect(after.getAttribute('aria-label')).toMatch(/^After the (slide|pull apart|untwist): \d+ crossings?; the place of the move is outlined\.$/);
      // nothing to tap: no lit tint
      expect(f.querySelectorAll('.tint')).toHaveLength(0);
    }
    // one sentence each
    expect(figs.map((f) => f.querySelector('figcaption')?.textContent?.split(' (Move')[0])).toEqual(SHOWN.map((m) => m.sentence));
    for (const m of SHOWN) expect(m.sentence.split('. ').length).toBe(1);
  });

  it('says why the first move must add a crossing', () => {
    const text = page().textContent as string;
    expect(text).toContain('Why the first move must add a crossing');
    expect(text).toContain('no region has one crossing on its edge');
    expect(text).toContain('none has three');
    expect(text).toContain('none can be pulled apart');
    expect(text).toContain('both add crossings');
    // the facts it states, from spec section 1
    expect(text).toContain('Seven regions have two crossings');
    expect(text).toContain('Of the 88 possible first twists, 14 open a slide and 74 do not.');
    expect(text).toContain('Without going above 12 crossings, the fewest moves to the circle is 18.');
  });

  it('names Goeritz (1934) and the two sources, which give the same diagram, with the grid sentence', () => {
    const root = page();
    const text = root.textContent as string;
    expect(text).toContain('Goeritz');
    expect(text).toContain('1934');
    expect(text).toContain('Kauffman and S. Lambropoulou');
    expect(text).toContain('Hard unknots and collapsing tangles');
    expect(text).toContain('Burton');
    expect(text).toContain('Hard diagrams of the unknot');
    expect(text).toContain('which give the same diagram');
    expect(GRID_NOTE).toBe('The loop is drawn on a grid, so it looks different from the drawings in those sources. It has the same crossings and regions.');
    expect(text).toContain(GRID_NOTE);
    const links = [...root.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(links).toContain('https://arxiv.org/abs/math/0601525');
    expect(links).toContain('https://arxiv.org/abs/2104.14076');
  });

  it('has a short "For teaching" paragraph with a replay link', () => {
    const root = page();
    const p = root.querySelector('.teaching') as HTMLElement;
    expect(p.previousElementSibling?.textContent).toBe('For teaching');
    const a = p.querySelector('a') as HTMLAnchorElement;
    expect(a.getAttribute('href')).toBe(`./#r=1:${WAY}`);
    expect((p.textContent as string).length).toBeLessThan(600);
    // the link plays: the replay reads it
    expect(readLine(WAY, 600)?.solved).toBe(true);
  });

  it('the header leads back to the puzzle and has the theme switch', () => {
    const root = page();
    expect(root.querySelector('h1')?.textContent).toBe('How it works');
    expect(root.querySelector('a.top-link')?.getAttribute('href')).toBe('./');
    expect(root.querySelector('hw-theme-toggle')).not.toBeNull();
  });

  it('the build writes it into about.html once; about.html has a title, a description and the favicon', () => {
    const html = fs.readFileSync('about.html', 'utf8');
    expect(withAbout(html)).toContain('<figure class="move-shown"');
    expect(() => withAbout('<body></body>')).toThrow();
    expect(html).toMatch(/<title>How it works: Tangle to Untie<\/title>/);
    expect(html).toMatch(/<meta name="description" content="[^"]+"/);
    expect(html).toContain('<link rel="icon"');
    expect(html).toContain('src="/src/about.ts"');
    expect(faces(readLine(WAY, 18)?.line[1].diagram.theta as number[]).length).toBe(14);
  });
});

describe('AC-46 the privacy note', () => {
  it('says visits are counted without cookies, counts only; a game and the theme are kept in this browser; Netlify; Cloudflare', () => {
    const note = page().querySelector('.privacy')?.textContent as string;
    expect(note).toContain('Visits are counted without cookies, with counts only.');
    expect(note).toMatch(/A game in progress .* and your light or dark choice are kept in this browser/);
    expect(note).toContain('The pages come from Netlify, and the domain is run by Cloudflare.');
    // R2.1-4: what ends the kept game, as the code does it
    expect(note).toContain('Start again, play on from a replay or clear the site\'s data');
    expect(note).toContain('lines over 5,000 moves are not kept');
  });
});

describe('AC-50 the privacy note once sign-in exists', () => {
  it("has every row of section 5.6's privacy table and the sentence under it naming the services, word for word", () => {
    const specFile = '../../hintwise-workflow/projects/tangle-to-untie/spec/SPEC.md';
    const spec = fs.existsSync(specFile) ? fs.readFileSync(specFile, 'utf8') : '';
    const root = page();
    const table = root.querySelector('.privacy-table') as HTMLTableElement;
    expect([...table.querySelectorAll('th')].map((t) => t.textContent)).toEqual([...PRIVACY_HEAD]);
    const shown = [...table.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent));
    expect(shown).toEqual(PRIVACY_ROWS.map((r) => [...r]));
    expect(root.querySelector('.privacy-services')?.textContent).toBe(SERVICES);
    // the same words as SPEC.md section 5.6, where the spec is beside the app (the conductor's checkout)
    if (spec) {
      expect(spec).toContain(`| ${PRIVACY_HEAD.join(' | ')} |`);
      for (const r of PRIVACY_ROWS) expect(spec).toContain(`| ${r.join(' | ')} |`);
      expect(spec).toContain(`"${SERVICES}"`);
    }
  });
});


describe('R4.1-1 every key this app keeps in the browser is named in the privacy note and the README', () => {
  /** Each key, and the words of the note that name it. */
  const SAID: Record<string, string> = {
    [KEY]: 'Your current game and hint count',
    [WARM_KEY]: "and the warm-up's too",
    'hw-theme': 'Your light or dark choice',
    [BROWSER_ID_KEY]: 'It stays after "Sign out" and after "Delete my account", until you clear the site\'s data.',
    [CODE_ASKED_KEY]: 'The time of your last code request is kept until your next sign-in.',
    [STORAGE_KEY]: 'While you are signed in, it keeps your sign-in, until you press "Sign out" or the sign-in ends.',
    [`${STORAGE_KEY}-code-verifier`]: 'Signing in with Google keeps a one-time value that checks Google\'s answer, until you sign out or clear the site\'s data.',
  };
  const note = () =>
    [...page().querySelectorAll('.privacy, .privacy-intro, .privacy-table, .privacy-services, .privacy-signin')].map((e) => e.textContent).join(' ');

  it("each storage key in src/ has its words in the note, and the sign-in sentence follows the services' sentence", () => {
    const files = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? files(`${dir}/${d.name}`) : /\.(ts|js)$/.test(d.name) ? [`${dir}/${d.name}`] : []));
    const keys = files('src').flatMap((f) =>
      [...fs.readFileSync(f, 'utf8').matchAll(/(?:const|var)\s+([A-Z_]*KEY)\s*=\s*'([^']+)'/g)].filter((m) => !m[1].endsWith('SITE_KEY')).map((m) => m[2]),
    );
    expect(keys.sort()).toEqual(Object.keys(SAID).filter((k) => !k.startsWith('sb-')).sort());
    const text = note();
    for (const [k, words] of Object.entries(SAID)) expect(text, k).toContain(words);
    expect(text).toContain("HintWise's sign-in service logs each request for a code for 30 days.");
    expect(text).not.toContain('Everything kept');
    const root = page();
    expect(root.querySelector('.privacy-services')?.nextElementSibling?.className).toBe('privacy-signin');
    expect(root.querySelector('.privacy-signin')?.textContent).toBe(SIGN_IN_KEPT);
  });

  it("the sign-in library writes only those keys: the session, and a Google sign-in's one-time value", async () => {
    const m = new Map<string, string>();
    const written = new Set<string>();
    const storage = {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void (written.add(k), m.set(k, v)),
      removeItem: (k: string) => void m.delete(k),
    };
    const fetch = (async () => new Response(JSON.stringify(userJson(ANN)), { status: 200, headers: { 'content-type': 'application/json' } })) as typeof globalThis.fetch;
    const client = createClient(URL_, ANON_KEY, { ...CLIENT_OPTIONS, global: { fetch }, auth: { ...CLIENT_OPTIONS.auth, storage, autoRefreshToken: false, detectSessionInUrl: false } });
    await client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: 'https://tangle-to-untie.hintwise.org/', skipBrowserRedirect: true } });
    const s = sessionFor(ANN);
    const { error } = await client.auth.setSession({ access_token: s.access_token, refresh_token: s.refresh_token });
    expect(error).toBeNull();
    expect(written.has(STORAGE_KEY)).toBe(true);
    for (const k of written) {
      const said = k === STORAGE_KEY ? STORAGE_KEY : /^sb-auth-auth-token-(flows?-[0-9a-f-]*)?code-verifier$/.test(k) ? `${STORAGE_KEY}-code-verifier` : k;
      expect(SAID[said], k).toBeTruthy();
    }
  });

  it('AC-50: the paragraph is section 5.6\'s, word for word, where the spec is beside the app', () => {
    const specFile = '../../hintwise-workflow/projects/tangle-to-untie/spec/SPEC.md';
    if (fs.existsSync(specFile)) expect(fs.readFileSync(specFile, 'utf8')).toContain(`"${SIGN_IN_KEPT}"`);
  });

  it('the README says the same about sign-in in this browser', () => {
    const readme = fs.readFileSync('README.md', 'utf8');
    expect(readme).toContain(SIGN_IN_KEPT);
    expect(readme).not.toContain('Everything kept');
  });
});
