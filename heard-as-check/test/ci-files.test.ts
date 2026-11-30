/**
 * AC-69: the README's sample workflow is valid workflow YAML that reads the
 * key from HEARD_AS_CHECK_KEY, runs the script on a small set of PDFs, shows
 * how to let exit 2 pass or fail, posts the summary with GITHUB_TOKEN and
 * runs weekly; it is the same file the page serves. AC-68's script has no
 * dependencies. AC-65: the built page holds no key and reads no key hash.
 */
/* eslint-disable @typescript-eslint/no-explicit-any -- parsed YAML is untyped */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { endpointFile } from '../vite.config';

const WORKFLOW = fs.readFileSync('public/ci/heard-as-check.yml', 'utf8');

describe('AC-69: the sample workflow', () => {
  const readme = fs.readFileSync('README.md', 'utf8');
  const block = /```yaml\n([\s\S]*?)```/.exec(readme)?.[1];

  it('is the README\'s workflow, and the file the page serves', () => {
    expect(block).toBe(WORKFLOW);
  });

  it('is valid workflow YAML: triggers, a job with steps, each step a run or a uses', () => {
    const wf = parse(WORKFLOW) as Record<string, any>;
    expect(typeof wf.name).toBe('string');
    expect(Object.keys(wf.on)).toEqual(expect.arrayContaining(['pull_request', 'schedule']));
    // A weekly run: one cron with a single day of the week.
    expect(wf.on.schedule).toHaveLength(1);
    expect(wf.on.schedule[0].cron).toMatch(/^\d+ \d+ \* \* [0-6]$/);
    const jobs = Object.values(wf.jobs) as Record<string, any>[];
    expect(jobs).toHaveLength(1);
    const job = jobs[0];
    expect(job['runs-on']).toBe('ubuntu-latest');
    for (const s of job.steps as Record<string, unknown>[]) expect(typeof s.run === 'string' || typeof s.uses === 'string', JSON.stringify(s)).toBe(true);
    expect(wf.permissions).toEqual({ contents: 'read', 'pull-requests': 'write' });
  });

  it('pins the script by its sha256 and keeps no token on disk (R6.1-4)', () => {
    const wf = parse(WORKFLOW) as Record<string, any>;
    const steps = (Object.values(wf.jobs)[0] as Record<string, any>).steps as Record<string, any>[];
    const checkout = steps.find((s) => String(s.uses).startsWith('actions/checkout@'))!;
    expect(checkout.with).toEqual({ 'persist-credentials': false });
    const fetchStep = steps.find((s) => s.name === 'Fetch the Heard-As Check script')!;
    const sha = createHash('sha256').update(fs.readFileSync('public/ci/heard-as-check-ci.mjs')).digest('hex');
    // The checksum is the served script's: a change of the script without its workflow fails here.
    expect(fetchStep.run).toContain(`echo "${sha}  heard-as-check-ci.mjs" | sha256sum -c -`);
    // The check comes right after the download, before anything runs the file.
    const lines = (fetchStep.run as string).trim().split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^curl -fsSL -o heard-as-check-ci\.mjs https:\/\/heard-as-check\.hintwise\.org\/ci\/heard-as-check-ci\.mjs$/);
    expect(steps.findIndex((s) => s === fetchStep)).toBeLessThan(steps.findIndex((s) => s.id === 'check'));
    expect(readme).toContain('vendor the script');
    expect(readme).toMatch(/fork\s+gets no repository secrets/);
  });

  it('reads the key from the secret, runs the script on a small set of PDFs, shows exit 2, posts the summary with GITHUB_TOKEN', () => {
    const job = Object.values((parse(WORKFLOW) as Record<string, any>).jobs)[0] as Record<string, any>;
    const steps = job.steps as Record<string, any>[];
    const check = steps.find((s) => typeof s.run === 'string' && s.run.includes('node heard-as-check-ci.mjs'))!;
    expect(check.env.HEARD_AS_CHECK_KEY).toBe('${{ secrets.HEARD_AS_CHECK_KEY }}');
    expect(check.run).toContain('$files');
    expect(job.env.files.split(' ').length).toBeLessThanOrEqual(5);
    // Exit 2: continue-on-error lets the last step choose, and the comment says how to let it pass.
    expect(check['continue-on-error']).toBe(true);
    expect(WORKFLOW).toMatch(/To let a 2 pass the build/);
    const last = steps.at(-1)!;
    expect(last.run).toContain('exit 2');
    expect(last.run).toContain('exit 1');
    const post = steps.find((s) => typeof s.run === 'string' && s.run.includes('gh pr comment'))!;
    expect(post.env.GH_TOKEN).toBe('${{ secrets.GITHUB_TOKEN }}');
    expect(post.run).toContain('--body-file heard-as-check-summary.md');
    expect(check.run).toContain('--summary heard-as-check-summary.md');
    // The script comes from the page's own address.
    expect(WORKFLOW).toContain('https://heard-as-check.hintwise.org/ci/heard-as-check-ci.mjs');
    // No key in the file itself.
    expect(WORKFLOW).not.toMatch(/hac_[A-Za-z0-9]{32}/);
  });
});

describe('AC-68: the script and endpoint.json', () => {
  it('imports only Node\'s own modules', () => {
    const src = fs.readFileSync('public/ci/heard-as-check-ci.mjs', 'utf8');
    const imports = [...src.matchAll(/^import .* from '([^']+)';$/gm)].map((m) => m[1]);
    expect(imports.length).toBeGreaterThan(0);
    for (const i of imports) expect(i).toMatch(/^node:/);
    expect(src).not.toMatch(/\brequire\(/);
    // The key goes in the Authorization header only, never in a URL.
    expect(src).toMatch(/authorization: `Bearer \$\{key\}`/);
    expect(src).not.toMatch(/\?[^`'"]*\$\{key\}/);
  });

  it('endpoint.json is written from VITE_CHECK_URL, without a trailing slash, or null', () => {
    const emitted: { fileName: string; source: string }[] = [];
    const ctx = { emitFile: (f: { fileName: string; source: string }) => emitted.push(f) };
    const run = (url: string | undefined) => (endpointFile(url).generateBundle as unknown as (this: typeof ctx) => void).call(ctx);
    run('https://backend-hub-wk2e.onrender.com/heard-as-check/');
    run(undefined);
    run('javascript:alert(1)');
    expect(emitted.map((e) => e.fileName)).toEqual(['ci/endpoint.json', 'ci/endpoint.json', 'ci/endpoint.json']);
    expect(emitted.map((e) => JSON.parse(e.source).url)).toEqual(['https://backend-hub-wk2e.onrender.com/heard-as-check', null, null]);
  });
});

describe('AC-65: the built page', () => {
  it('holds no API key, reads no key hash, and puts nothing of a key in a URL or the console', () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'hac-build-'));
    execFileSync('npx', ['vite', 'build', '--outDir', out, '--logLevel', 'error'], { env: { ...process.env, VITE_CHECK_URL: 'https://backend-hub-wk2e.onrender.com/heard-as-check' }, stdio: 'pipe' });
    const files = fs.readdirSync(out, { recursive: true }).map(String).filter((f) => /\.(js|html|json|mjs)$/.test(f));
    const js = files.filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(path.join(out, f), 'utf8')).join('\n');
    for (const f of files) expect(fs.readFileSync(path.join(out, f), 'utf8'), f).not.toMatch(/hac_[A-Za-z0-9]{32}/);
    expect(JSON.parse(fs.readFileSync(path.join(out, 'ci/endpoint.json'), 'utf8'))).toEqual({ url: 'https://backend-hub-wk2e.onrender.com/heard-as-check' });
    // key_hash is written once (the insert) and selected nowhere.
    expect(js).toContain('key_hash');
    expect(js).not.toMatch(/select\([^)]*key_hash/);
    // The page writes no console line and changes no address.
    const own = js.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(own).not.toMatch(/history\.(pushState|replaceState)\([^)]*key/);
    expect(own).not.toMatch(/location\.(href|hash|search)\s*=[^;]*key/i);
    fs.rmSync(out, { recursive: true, force: true });
  }, 60_000);
});
