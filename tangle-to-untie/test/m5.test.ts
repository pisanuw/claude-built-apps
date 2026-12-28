/**
 * Milestone 5: N-m4-1 (D-71). For about a minute after a failed renewal the sign-in library does not try again, so a
 * press of "Try again" fails even once the connection is back; every failure sentence of a call made signed in says so,
 * and the sentences of failures that are not about the connection do not.
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DELETE_FAILED, EXPORT_FAILED, LOAD_FAILED, SAVE_FAILED } from '../src/ui/account';
import { ADMIN_CHECKING, ADMIN_FAILED, ADMIN_ONLY, SIGN_IN_FIRST } from '../src/ui/admin';
import { BACK_ONLINE } from '../src/ui/words';

describe('N-m4-1 the wording of a failure just after the connection comes back', () => {
  it('every failure of a signed-in call says the connection, then that it can take a minute once back online', () => {
    for (const s of [SAVE_FAILED, LOAD_FAILED, DELETE_FAILED, EXPORT_FAILED, ADMIN_FAILED]) {
      expect(s).toMatch(/check your connection and try again\. /i);
      expect(s.endsWith(` ${BACK_ONLINE}`)).toBe(true);
    }
    expect(BACK_ONLINE).toBe('If you have just come back online, it can take a minute to work again.');
  });

  it('the nearest sentences that are not failures of the connection say nothing of it', () => {
    for (const s of [ADMIN_ONLY, SIGN_IN_FIRST, ADMIN_CHECKING]) expect(s).not.toContain(BACK_ONLINE);
  });
});

describe('AC-48 the README, for a player or a teacher', () => {
  const readme = fs.readFileSync('README.md', 'utf8');
  const section = (title: string) => readme.split(/^## /m).find((s) => s.startsWith(title)) ?? '';

  it('says what the puzzle is, for whom, and how to play, with a teachers\' note', () => {
    expect(readme).toContain('A loop that looks knotted and is not.');
    expect(readme).toMatch(/for teachers/i);
    const play = section('How to play');
    for (const words of ['Tap a strand', 'Tap a lit region', 'Undo', 'Hint', 'Copy link']) expect(play).toContain(words);
    expect(play).toContain('For teachers');
    expect(fs.existsSync(readme.match(/\]\((demo\.(?:gif|png))\)/)?.[1] ?? 'none')).toBe(true);
  });

  it('says what is stored, how to delete the account, and one honest limitation', () => {
    expect(section('What is stored')).toContain('kept in this browser');
    const del = section('Deleting your account');
    for (const words of ['"Delete my account"', 'Type DELETE', '15 minutes', '"Delete all my solves"', "clear the site's data"]) expect(del).toContain(words);
    expect(section('One honest limitation').trim().split('\n').length).toBeGreaterThan(1);
  });

  it("L-2 (R5.1-5): promises no more than the control does: the apps it does not reach, the sign-in another app keeps, and where the menu is on a phone", () => {
    // the apps the control itself names (src/lib/account.ts, the template's words), each named in the README
    const control = fs.readFileSync('src/lib/account.ts', 'utf8');
    const apps = control.match(/It does not reach ([^:]+):/)?.[1].replace(' or ', ', ').split(', ') ?? [];
    expect(apps).toEqual(['UpvoteMe', 'PasteMD', 'YPai', 'Chess TD', 'MeetMe']);
    const del = section('Deleting your account').replace(/\s+/g, ' ');
    for (const app of apps) expect(del).toContain(app);
    expect(del).toContain('unless another app on the same sign-in service still uses it');
    expect(del).toContain("header's second row");
    const flat = readme.replace(/\s+/g, ' ');
    expect(flat).not.toMatch(/every HintWise app keeps/);
    expect(flat).not.toMatch(/what HintWise apps keep for you,/);
    expect(flat).not.toContain('top right');
  });
});

describe('R5.1-3 the PROJECTS.md write-up gives the fixtures\' real sizes', () => {
  it.runIf(fs.existsSync('../PROJECTS.md'))('moves, positions and drawings as test/fixtures holds them', () => {
    const engine = JSON.parse(fs.readFileSync('test/fixtures/engine.json', 'utf8')) as { positions: { moves: unknown[] }[] };
    const draw = JSON.parse(fs.readFileSync('test/fixtures/draw.json', 'utf8')) as { drawings: unknown[] };
    const projects = fs.readFileSync('../PROJECTS.md', 'utf8');
    const ours = projects.slice(projects.indexOf('### [`tangle-to-untie/`]')).replace(/\s+/g, ' ');
    const moves = engine.positions.reduce((n, p) => n + p.moves.length, 0).toLocaleString('en-US');
    expect(ours).toContain(`(${moves} moves on ${engine.positions.length} positions)`);
    expect(ours).toContain(`(${draw.drawings.length} drawings)`);
  });
});

describe('R5.1-4 every package the tests import is declared', () => {
  it('each bare import in test/ and e2e/ is in dependencies or devDependencies (none rides on another package)', () => {
    const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8')) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
    const declared = new Set([...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})]);
    const used = new Set<string>();
    for (const dir of ['test', 'e2e']) {
      for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.ts'))) {
        for (const m of fs.readFileSync(`${dir}/${f}`, 'utf8').matchAll(/^import [^'"]*from '([^'.][^']*)'/gm)) {
          if (m[1].startsWith('node:')) continue;
          used.add(m[1].startsWith('@') ? m[1].split('/').slice(0, 2).join('/') : m[1].split('/')[0]);
        }
      }
    }
    expect(used.has('chrome-launcher')).toBe(true);
    expect([...used].filter((u) => !declared.has(u))).toEqual([]);
    expect(pkg.devDependencies?.['chrome-launcher']).toBe('1.2.3'); // exact, the version lighthouse 12.6.1 brings
  });
});

describe("R5.1-8 AC-32's HINT_T follows D-43's rule over every CI run named beside it", () => {
  it('HINT_T is 1.5 times the slowest CI measure in its comment, which holds 881 ms (pull-request run 52338332809)', () => {
    const spec = fs.readFileSync('e2e/m3.spec.ts', 'utf8');
    const comment = spec.slice(spec.lastIndexOf('/**', spec.indexOf('export const HINT_T')), spec.indexOf('export const HINT_T'));
    const measures = [...comment.matchAll(/(\d+) ms \((?:push |pull-request )?run/g)].map((m) => Number(m[1]));
    expect(measures).toContain(881);
    expect(Number(spec.match(/export const HINT_T = (\d+);/)?.[1])).toBe(Math.ceil(Math.max(...measures) * 1.5));
  });
});
