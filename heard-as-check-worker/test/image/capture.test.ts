/**
 * The capture mount in the hub's image, at 0.5 CPU and 512 MB (AC-12, AC-14,
 * AC-15, AC-17, AC-18, AC-20 to AC-24). Polls of health once a second during a
 * job are what AC-18, AC-21 and AC-24 ask for; nothing else waits on the
 * clock but the polling of a job's status (D-31).
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { passwordPdf } from '../../../heard-as-check/test/fixtures/generate.ts';
import { docker, fixture, freshToken, Hub, MB, sampler, socketsOf, TOKEN_A, TOKEN_B } from './harness.ts';

let hub: Hub;
beforeAll(async () => {
  hub = await Hub.start();
});
afterAll(async () => {
  await hub?.stop();
});

/** Polls health once a second while `work` runs; returns every status seen. */
async function pollingHealth<T>(work: () => Promise<T>): Promise<{ value: T; statuses: number[]; hub: number[]; checker: number[] }> {
  const statuses: number[] = [];
  const hubStatuses: number[] = [];
  const checker: number[] = [];
  let done = false;
  const poll = (async () => {
    while (!done) {
      const [a, b, c] = await Promise.all([
        fetch(`${hub.base}/api/health`, { signal: AbortSignal.timeout(5_000) }).then((r) => r.status, () => 0),
        fetch(`${hub.root}/api/health`, { signal: AbortSignal.timeout(5_000) }).then((r) => r.status, () => 0),
        fetch(`${hub.root}/tagging-doctor/api/health`, { signal: AbortSignal.timeout(5_000) }).then((r) => r.status, () => 0),
      ]);
      statuses.push(a);
      hubStatuses.push(b);
      checker.push(c);
      await new Promise((r) => setTimeout(r, 1_000));
    }
  })();
  try {
    const value = await work();
    return { value, statuses, hub: hubStatuses, checker };
  } finally {
    done = true;
    await poll;
  }
}

const heard = (r: Record<string, any>) => r.heard as { r: string; n?: string; pr?: { level?: number }; c: string[]; i: string; g?: number; owns?: string[] }[];

/** Part 1's content ids (the structure tree's `content` leaves). */
function contentIds(r: Record<string, any>): Set<string> {
  const ids = new Set<string>();
  const walk = (n: any) => {
    if (!n) return;
    if (n.t) {
      if (n.t === 'content') ids.add(n.id);
      return;
    }
    (n.k ?? []).forEach(walk);
  };
  for (const p of r.structTrees) walk(p.tree);
  return ids;
}

/** Ids in any `owns` that are not content ids of part 1 (CR-4: DECISIONS.md lists them if any). */
const ownsOutside: Record<string, string[]> = {};
function checkOwns(name: string, r: Record<string, any>): number {
  const ids = contentIds(r);
  const all = heard(r).flatMap((n) => n.owns ?? []);
  ownsOutside[name] = all.filter((id) => !ids.has(id));
  return all.length;
}
afterAll(() => console.log(JSON.stringify({ ownsOutside })));

describe('AC-23: the self-test and health', () => {
  it('passes in the image: health says capture true with the installed versions and payloadVersion 1', async () => {
    const h = await hub.health();
    expect(h).toMatchObject({ status: 'ok', capture: true, payloadVersion: 1, pdfjs: '6.5.438', chromium: '158.0.8127.36', verapdf: expect.stringContaining('1.30.4') });
    expect((h.selfTest as { sandbox: { namespaced: number } }).sandbox.namespaced).toBeGreaterThan(0);
  });
});

describe('AC-12: what a job returns', () => {
  it('basic.pdf: the heard tree has the heading, a table of 3 rows with its header cells, and "Chart of sales"; the versions and veraPDF\'s result', async () => {
    const { job, result } = await hub.run(fixture('basic'));
    expect(job.status).toBe('done');
    const r = result as Record<string, any>;
    expect(r.payloadVersion).toBe(1);
    expect(r.viewer).toEqual({ pdfjs: '6.5.438', chromium: '158.0.8127.36' });
    const nodes = heard(r).filter((n) => !n.g);
    const byId = new Map(heard(r).map((n) => [n.i, n]));
    const below = (n: { c: string[] }): { r: string; n?: string }[] => n.c.flatMap((id) => { const k = byId.get(id); return k ? [k, ...below(k)] : []; });
    // AC-12 (CR-4, D-39): the structure layer, each element but the figure with no name and no text inside it.
    const heading = nodes.find((n) => n.r === 'heading');
    expect(heading?.pr?.level).toBe(1);
    const paragraph = nodes.find((n) => n.r === 'paragraph');
    expect(paragraph).toBeDefined();
    const table = nodes.find((n) => n.r === 'table');
    expect(table?.c).toHaveLength(3);
    expect(nodes.filter((n) => n.r === 'row')).toHaveLength(3);
    expect(nodes.filter((n) => n.r === 'columnheader')).toHaveLength(2);
    expect(nodes.filter((n) => n.r === 'cell')).toHaveLength(4);
    expect(nodes.some((n) => n.r === 'figure' && n.n === 'Chart of sales')).toBe(true);
    for (const el of [heading, paragraph, table, ...nodes.filter((n) => ['row', 'columnheader', 'cell'].includes(n.r))]) {
      expect(el?.n, el?.r).toBeUndefined();
      expect(below(el as { c: string[] }).filter((k) => k.r === 'StaticText'), el?.r).toEqual([]);
    }
    // And, in a separate branch, the text layer: every word as plain text, in reading order.
    const words = nodes.filter((n) => n.r === 'StaticText').map((n) => n.n ?? '');
    let at = -1;
    for (const w of ['Quarterly sales', 'Sales by region for the third quarter.', 'Region', 'Sales', 'North', '120']) {
      const k = words.indexOf(w, at + 1);
      expect(k, w).toBeGreaterThan(at);
      at = k;
    }
    // pdf.js's own links (CR-4): the heading owns its text, and every owned id is a content id of part 1.
    expect(heading?.owns?.length).toBeGreaterThan(0);
    expect(checkOwns('basic', r)).toBeGreaterThan(0);
    expect(ownsOutside.basic).toEqual([]);
    expect(r.verapdf).toMatchObject({ compliant: true, version: 'veraPDF 1.30.4', declared: true, failedRules: 0 });
    expect(r.verapdf.profile).toMatch(/PDF\/UA-1/);
    expect(r.file).toMatchObject({ pages: 1, pagesRead: 1, bytes: fixture('basic').length });
    expect(r.markedContent).toBeNull();
  });

  it('roles.pdf: part 1 holds roles, alt (Alt, else ActualText), the table attributes and content ids; the figure without alt has none', async () => {
    const { result } = await hub.run(fixture('roles'));
    const roles: string[] = [];
    const figures: { alt?: string }[] = [];
    let scope = 0;
    let contentIds = 0;
    const walk = (n: any) => {
      if (!n) return;
      if (n.t) {
        if (n.t === 'content' && /_mc\d+$/.test(n.id)) contentIds++;
        return;
      }
      roles.push(n.r);
      if (n.r === 'Figure') figures.push({ alt: n.alt });
      if (n.scope) scope++;
      (n.k ?? []).forEach(walk);
    };
    for (const p of (result as Record<string, any>).structTrees) walk(p.tree);
    checkOwns('roles', result as Record<string, any>);
    for (const r of ['H1', 'H2', 'H3', 'P', 'L', 'LI', 'Lbl', 'LBody', 'Link', 'Table', 'TR', 'TH', 'TD', 'Figure']) expect(roles, r).toContain(r);
    expect(figures).toEqual([{ alt: 'A bar chart of the two values' }, { alt: undefined }]);
    expect(scope).toBe(2);
    expect(contentIds).toBeGreaterThan(10);
    expect((result as Record<string, any>).verapdf.compliant).toBe(false);
  });

  it('good-rtl.pdf and rtl-reversed.pdf: the Hebrew paragraph\'s lang and ActualText, and the show-text strings in storage order (part 2)', async () => {
    const good = (await hub.run(fixture('good-rtl'))).result as Record<string, any>;
    const rev = (await hub.run(fixture('rtl-reversed'))).result as Record<string, any>;
    const he = (r: Record<string, any>) => {
      let found: any = null;
      const walk = (n: any) => {
        if (!n || n.t) return;
        if (n.lang === 'he') found = n;
        (n.k ?? []).forEach(walk);
      };
      for (const p of r.structTrees) walk(p.tree);
      return found;
    };
    expect(he(good)).toMatchObject({ r: 'P', lang: 'he', alt: 'שלום עולם' });
    expect(he(rev).alt).toBeUndefined();
    for (const r of [good, rev]) {
      const run = r.runs.find((x: any) => /[א-ת]/.test(x.text));
      expect(run).toMatchObject({ p: 1, tag: 'P', tags: [], text: 'םלוע םולש' });
      expect(Number.isInteger(run.mcid)).toBe(true);
    }
  });

  it('control-rowspan.pdf: the structure tree carries RowSpan 2', async () => {
    const r = (await hub.run(fixture('control-rowspan'))).result as Record<string, any>;
    expect(JSON.stringify(r.structTrees)).toContain('"rowSpan":2');
  });
});

describe('AC-17: the upload', () => {
  it('refuses more than 10 MB with 413 and a file that is not a PDF with 400', async () => {
    const big = Buffer.alloc(10 * MB + 1, 0x20);
    big.write('%PDF-');
    const r = await hub.submit(big, freshToken());
    expect(r.status).toBe(413);
    expect(((await r.json()) as { error: string }).error).toContain('10 MB');
    const token = freshToken();
    const z = await hub.submit(Buffer.from('PK\u0003\u0004 not a pdf'), token);
    expect(z.status).toBe(400);
    expect(((await z.json()) as { error: string }).error).toBe('This does not look like a PDF.');
    expect((await hub.submit(big, token)).status).toBe(413);
    // Neither counted as a check (AC-17, AC-25): the person's first job still leaves 19.
    const ok = await hub.submit(fixture('basic'), token);
    expect(ok.status).toBe(202);
    const { id, checksLeft } = (await ok.json()) as { id: string; checksLeft: number };
    expect(checksLeft).toBe(19);
    await hub.waitFor(id, token);
  });

  it('says a password-protected PDF needs its password removed, and reads a PDF with no tags with the sentence', async () => {
    const pw = await hub.run(fixture('password'));
    expect(pw.job).toMatchObject({ status: 'failed', failure: { reason: 'password', message: 'This PDF is password protected. Remove the password and try again.' } });
    // The password job counted as one of the person's checks (AC-17, CR-6): the next leaves 18.
    const after = await hub.submit(fixture('basic'), pw.token);
    expect(after.status).toBe(202);
    const a = (await after.json()) as { id: string; checksLeft: number };
    expect(a.checksLeft).toBe(18);
    await hub.waitFor(a.id, pw.token);
    // A file encrypted with an empty user password is read like any other.
    const open = await hub.run(passwordPdf(''));
    expect(open.job.status).toBe('done');
    expect(open.result?.file).toMatchObject({ pages: 1 });
    const nt = await hub.run(fixture('no-tags'));
    expect(nt.job.status).toBe('done');
    expect((nt.result as Record<string, any>).tagged).toBe(false);
    expect((nt.result as Record<string, any>).notes).toContain('This PDF has no tags: a screen reader has only the plain text to go on.');
  });
});

describe('AC-18: the limits', () => {
  it('a 75-page PDF: pages 1 to 60 are read, and the result says so', async () => {
    const r = (await hub.run(fixture('seventy-five-pages'))).result as Record<string, any>;
    expect(r.file).toMatchObject({ pages: 75, pagesRead: 60 });
    expect(r.notes).toContain('Read the first 60 of 75 pages.');
    expect(Math.max(...heard(r).map((n: any) => n.p))).toBe(60);
  });

  it('many-glyphs.pdf passes the output cap: "This file is too large to read.", and health answers 200 at every poll', async () => {
    const { value, statuses, hub: hubS, checker } = await pollingHealth(() => hub.run(fixture('many-glyphs')));
    expect(value.job).toMatchObject({ status: 'failed', failure: { reason: 'output-cap', message: 'This file is too large to read.' } });
    expect(statuses.length).toBeGreaterThan(0);
    expect(statuses.every((s) => s === 200)).toBe(true);
    expect(hubS.every((s) => s === 200)).toBe(true);
    expect(checker.every((s) => s === 200)).toBe(true);
  });
});

describe('AC-21: a hostile structure tree', () => {
  it('deep-tree.pdf ends within 90 seconds with a plain message, health answering 200 at every poll; the cut is said', async () => {
    const t0 = Date.now();
    const { value, statuses } = await pollingHealth(() => hub.run(fixture('deep-tree')));
    expect(Date.now() - t0).toBeLessThan(95_000);
    expect(statuses.every((s) => s === 200)).toBe(true);
    if (value.job.status === 'done') {
      const r = value.result as Record<string, any>;
      expect(r.structCut).toBe(true);
      expect(r.notes).toContain('The structure tree is deeper than 40 levels; pdf.js reads only the first 40.');
    } else {
      expect(value.job.failure?.message).toMatch(/^[A-Z][^{}<>]+\.$/);
    }
  });
});

describe('AC-15: a hostile PDF', () => {
  it('pdf.js runs with font faces, eval and scripting off; no request leaves the page; no connection while veraPDF runs', async () => {
    const token = freshToken();
    const sub = await hub.submit(fixture('hostile'), token);
    const { id } = (await sub.json()) as { id: string };
    const seenDuringVerapdf: string[] = [];
    let validating = false;
    const job = await hub.waitFor(id, token, 120_000, async () => {
      const j = await hub.job(id, token);
      if (j.stage === 'validating') validating = true;
      if (validating) seenDuringVerapdf.push(...socketsOf(10002));
    });
    expect(job.status).toBe('done');
    const r = await hub.result(id, token);
    expect(r.pdfjsOptions).toEqual({ disableFontFace: true, isEvalSupported: false, enableScripting: false });
    expect(r.requests).toEqual({ outside: 0 });
    expect(seenDuringVerapdf).toEqual([]);
    expect(r.verapdf).not.toBeNull();
  });
});

describe('AC-26: ownership', () => {
  it('another person\'s token gets 404 and nothing of the job; no token 401', async () => {
    const sub = await hub.submit(fixture('basic'), TOKEN_A);
    expect(sub.status).toBe(202);
    const { id } = (await sub.json()) as { id: string };
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    await hub.waitFor(id, TOKEN_A);
    const b = await fetch(`${hub.base}/api/jobs/${id}/result`, { headers: { authorization: `Bearer ${TOKEN_B}` } });
    expect(b.status).toBe(404);
    expect(await b.text()).not.toContain('heard');
    expect((await fetch(`${hub.base}/api/jobs/${id}`)).status).toBe(401);
    expect((await fetch(`${hub.base}/api/jobs/${id}/result`, { headers: { authorization: `Bearer ${TOKEN_A}` } })).status).toBe(200);
  });
});

describe('AC-14 and AC-22: the job user, its folder and the clean-ups', () => {
  it('runs Chromium and veraPDF as uid 10002 with the sandbox on; its folder is unreadable to texjob and to nobody; the checker\'s clean-up leaves the capture alone', async () => {
    const token = freshToken();
    const sub = await hub.submit(fixture('stress'), token);
    const { id } = (await sub.json()) as { id: string };
    // While the capture runs.
    let sawChrome = '';
    let folder = '';
    for (let i = 0; i < 200 && (!sawChrome || !folder); i++) {
      sawChrome = hub.exec(['sh', '-c', 'ps -eo uid,args | grep -E "^ *10002 .*chrome-headless-shell" | grep -v grep | head -3 || true']).trim();
      folder = hub.exec(['sh', '-c', `ls -ld /hac-jobs/${id} 2>/dev/null || true`]).trim();
      if (!sawChrome || !folder) await new Promise((r) => setTimeout(r, 200));
    }
    expect(sawChrome).toContain('chrome-headless-shell');
    expect(sawChrome).not.toContain('--no-sandbox');
    expect(folder).toMatch(/^drwx------ \d+ hacjob hacjob /);
    for (const user of ['10001', '65534']) {
      const r = hub.execStatus(['ls', `/hac-jobs/${id}`], user);
      expect(r.status, user).not.toBe(0);
      expect(hub.execStatus(['cat', `/hac-jobs/${id}/in.pdf`], user).status, user).not.toBe(0);
    }
    // The checker's own clean-up after a TeX step, run now: it kills uid 10001 only and sweeps its files only.
    const swept = hub.exec(['node', '--disable-warning=ExperimentalWarning', '--input-type=module', '-e', "const m = await import('/app/tagging-doctor-worker/src/sandbox.ts'); console.log(m.killUserProcesses(10001), m.sweepOwned(['/tmp','/var/tmp','/dev/shm'], 10001));"]).trim();
    expect(swept).toBe('0 0');
    const job = await hub.waitFor(id, token);
    expect(job.status).toBe('done');
    // AC-22: the job's folder, its file and its profile are gone; no file of the job user is left anywhere.
    expect(hub.exec(['sh', '-c', `ls /hac-jobs`]).trim()).toBe('');
    expect(hub.exec(['sh', '-c', 'find / /dev/shm -xdev -user 10002 -not -path "/proc/*" 2>/dev/null || true']).trim()).toBe('');
    expect(hub.exec(['sh', '-c', 'ps -eo uid,pid,ppid,stat,args | grep -E "^ *10002 " || true']).trim()).toBe('');
    // The result waits for its owner, as bytes; once fetched it stays a minute for a retry (R3.F-2, D-134), and a DELETE drops it.
    expect((await fetch(`${hub.base}/api/jobs/${id}/result`, { headers: { authorization: `Bearer ${token}` } })).status).toBe(200);
    expect((await fetch(`${hub.base}/api/jobs/${id}/result`, { headers: { authorization: `Bearer ${token}` } })).status).toBe(200);
    expect((await fetch(`${hub.base}/api/jobs/${id}`, { method: 'DELETE', headers: { authorization: `Bearer ${token}` } })).status).toBe(204);
    expect((await fetch(`${hub.base}/api/jobs/${id}/result`, { headers: { authorization: `Bearer ${token}` } })).status).toBe(404);
  });

  it('the mount\'s clean-up leaves the checker\'s files and processes alone', async () => {
    hub.exec(['sh', '-c', 'install -d -m 0777 /dev/shm && su -s /bin/sh -c "echo tex > /dev/shm/hac-tex-file" texjob || setpriv --reuid=10001 --regid=10001 --clear-groups sh -c "echo tex > /dev/shm/hac-tex-file"']);
    await hub.run(fixture('basic'));
    expect(hub.exec(['cat', '/dev/shm/hac-tex-file']).trim()).toBe('tex');
    hub.exec(['rm', '-f', '/dev/shm/hac-tex-file']);
  });
});

describe('AC-20: the memory kill', () => {
  it('memory-bomb.pdf is killed: "needs more memory", the container\'s non-reclaimable memory stays under 480 MB, health and the other mounts answer', async () => {
    const container = sampler(() => hub.containerMemory(), 100);
    const { value, statuses, hub: hubS, checker } = await pollingHealth(() => hub.run(fixture('memory-bomb')));
    const c = container.stop();
    expect(value.job).toMatchObject({ status: 'failed', failure: { message: 'This file needs more memory than the checker has.' } });
    expect(['memory', 'container-memory']).toContain(value.job.failure?.reason);
    expect(c.peak).toBeLessThan(480 * MB);
    expect(hub.oomKills()).toBe(0);
    expect(statuses.every((s) => s === 200)).toBe(true);
    expect(hubS.every((s) => s === 200)).toBe(true);
    expect(checker.every((s) => s === 200)).toBe(true);
    expect((await fetch(`${hub.root}/mult-streak/api/health`)).status).toBe(200);
    // Nothing of the job is left running, and nothing is left a zombie of the hub (D-44).
    expect(hub.exec(['sh', '-c', 'ps -eo uid,pid,ppid,stat,args | grep -E "^ *10002 |<defunct>" | grep -v grep || true']).trim()).toBe('');
    const killed = hub.events('job-killed').at(-1);
    // AC-20 (CR-5): every job so far logged its monitor's largest gap, each under 250 ms.
    const gaps = hub.events('job-finished').map((e) => (e as { gapMs?: number }).gapMs);
    expect(gaps.length).toBeGreaterThan(0);
    for (const g of gaps) expect(g).toBeLessThan(250);
    console.log(JSON.stringify({ memoryBomb: { containerPeakMB: +(c.peak / MB).toFixed(1), samplerMaxGapMs: c.maxGap, killed } }));
  });
});

describe('R2.1-2: a process of the job user that tries to stay', () => {
  it('a fork-hopper started as uid 10002 during a job is stopped when the job ends; the next job runs and capture stays on', async () => {
    const token = freshToken();
    const sub = await hub.submit(fixture('stress'), token);
    const { id } = (await sub.json()) as { id: string };
    let sawChrome = '';
    for (let i = 0; i < 200 && !sawChrome; i++) {
      sawChrome = hub.exec(['sh', '-c', 'ps -eo uid,args | grep -E "^ *10002 .*chrome-headless-shell" | grep -v grep | head -1 || true']).trim();
      if (!sawChrome) await new Promise((r) => setTimeout(r, 200));
    }
    expect(sawChrome).toContain('chrome-headless-shell');
    // The reviewer's probe: 30 chains, each process forks a child and exits, for ever. It runs as uid 10002 below
    // a root reaper, as anything of the job user does in the mount (Chromium and veraPDF, D-44, D-50), so its
    // orphans are reaped; started bare by docker exec they would be zombies of the hub. The container's pids
    // limit (harness.ts) bounds it either way.
    const hop = 'for (1..29) { last unless fork(); } while (1) { my $p = fork(); next unless defined $p; exit 0 if $p > 0; }';
    const reaper = (await import('../../src/driver.ts')).REAPER;
    docker(['exec', '-d', hub.name, 'perl', '-e', reaper, 'setpriv', '--reuid=10002', '--regid=10002', '--clear-groups', '--', 'perl', '-e', hop]);
    const live = () => hub.exec(['sh', '-c', 'ps -eo uid,stat,args | awk \'$1 == 10002 && $2 !~ /^Z/\' || true']).trim();
    for (let i = 0; i < 50 && !live().includes('perl'); i++) await new Promise((r) => setTimeout(r, 100));
    expect(live()).toContain('perl');
    const job = await hub.waitFor(id, token);
    expect(['done', 'failed']).toContain(job.status);
    // Nothing of the job user is alive, and nothing is left a zombie.
    expect(live()).toBe('');
    for (let i = 0; i < 50 && hub.exec(['sh', '-c', 'ps -eo stat | grep -c "^Z" || true']).trim() !== '0'; i++) await new Promise((r) => setTimeout(r, 100));
    expect(hub.exec(['sh', '-c', 'ps -eo stat | grep -c "^Z" || true']).trim()).toBe('0');
    expect(hub.exec(['sh', '-c', `ls /hac-jobs`]).trim()).toBe('');
    const h = await hub.health();
    expect(h).toMatchObject({ capture: true });
    const next = await hub.run(fixture('basic'));
    expect(next.job.status).toBe('done');
  });
});

describe('R2.2-1: the kill from inside the uid really kills, in the image', () => {
  const node = (code: string) =>
    hub.exec(['node', '--disable-warning=ExperimentalWarning', '--input-type=module', '-e', `const m = await import('/app/heard-as-check-worker/src/sandbox.ts'); ${code}`]).trim();
  const live = () => hub.exec(['sh', '-c', 'ps -eo uid,stat,args | awk \'$1 == 10002 && $2 !~ /^Z/\' || true']).trim();

  it('killAsUser alone ends a sleep of uid 10002 (the helper\'s exit code 0)', async () => {
    docker(['exec', '-d', hub.name, 'setpriv', '--reuid=10002', '--regid=10002', '--clear-groups', '--', 'sleep', '300']);
    for (let i = 0; i < 50 && !live().includes('sleep'); i++) await new Promise((r) => setTimeout(r, 100));
    expect(live()).toContain('sleep 300');
    expect(node('console.log(await m.killAsUser(10002, 10002));')).toBe('0');
    for (let i = 0; i < 20 && live() !== ''; i++) await new Promise((r) => setTimeout(r, 50));
    expect(live()).toBe('');
  });

  it('stopUid clears a fork-hopper within 2 passes with the kill by pid turned off', async () => {
    const hop = 'for (1..29) { last unless fork(); } while (1) { my $p = fork(); next unless defined $p; exit 0 if $p > 0; }';
    const reaper = (await import('../../src/driver.ts')).REAPER;
    docker(['exec', '-d', hub.name, 'perl', '-e', reaper, 'setpriv', '--reuid=10002', '--regid=10002', '--clear-groups', '--', 'perl', '-e', hop]);
    for (let i = 0; i < 50 && !live().includes('perl'); i++) await new Promise((r) => setTimeout(r, 100));
    expect(live()).toContain('perl');
    const s = JSON.parse(node('console.log(JSON.stringify(await m.stopUid(10002, 10002, { kill: () => {} })));')) as { clear: boolean; passes: number };
    expect(s.clear).toBe(true);
    expect(s.passes).toBeLessThanOrEqual(2);
    expect(live()).toBe('');
    // The checker's user is never touched: refused outright.
    expect(node('try { await m.stopUid(10001, 10001); console.log("ran"); } catch (e) { console.log(String(e.message)); }')).toMatch(/refusing/);
    expect((await hub.health()).capture).toBe(true);
  });
});

describe('R2.3-1 and R2.3-2: the in-uid kill runs first, leaks nothing, and a one-chain hopper never gets a false clear', () => {
  /**
   * Runs `code` in the image's own Node, as root, with the image's sandbox.ts as `m` and REAPER, `asJob` and `scan`
   * defined; returns its last line as JSON. Asynchronous: a probe of a minute and more must not hold the test
   * worker's thread (vitest's own messages time out after 60 s).
   */
  const probe = async (code: string, env: Record<string, string> = {}): Promise<Record<string, any>> => {
    const prelude = `
      const m = await import('/app/heard-as-check-worker/src/sandbox.ts');
      const { REAPER } = await import('/app/heard-as-check-worker/src/driver.ts');
      const { spawn } = await import('node:child_process');
      const fs = await import('node:fs');
      const tick = (ms) => new Promise((r) => setTimeout(r, ms));
      // Starts argv as uid 10002 below a root reaper, as the mount starts everything of the job user (D-50).
      const asJob = (argv, env = { PATH: '/usr/bin:/bin' }) => {
        const c = spawn('perl', ['-e', REAPER, 'setpriv', '--reuid=10002', '--regid=10002', '--clear-groups', '--', ...argv], { stdio: 'ignore', env });
        return new Promise((r) => c.once('exit', () => r()));
      };
      // Ten scans over 200 ms: any live task of uid 10002 seen in any of them.
      const scan = async () => { let seen = 0; for (let i = 0; i < 10; i++) { seen = Math.max(seen, m.liveProcessesOf(10002).length); await tick(20); } return seen; };
      const waitLive = async () => { for (let i = 0; i < 200 && m.liveProcessesOf(10002).length === 0; i++) await tick(10); };
    `;
    const argv = ['exec', hub.name, 'env', ...Object.entries(env).map(([k, v]) => `${k}=${v}`), 'node', '--disable-warning=ExperimentalWarning', '--input-type=module', '-e', `${prelude}\n${code}`];
    const { stdout } = await promisify(execFile)('docker', argv, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    const out = stdout.trim().split('\n');
    return JSON.parse(out[out.length - 1]) as Record<string, any>;
  };
  const live = () => hub.exec(['sh', '-c', 'ps -eo uid,stat,args | awk \'$1 == 10002 && $2 !~ /^Z/\' || true']).trim();

  // The reviewer's watcher (round 3), as uid 10002: it reads the environ of every process it can, and appends any
  // SECRET_PROBE value it finds; with `stop`, it first sends SIGSTOP to every other process of its uid (a helper too).
  const WATCH = `my ($out, $beat, $stop) = @ARGV; while (1) { opendir(my $d, '/proc') or next; for my $p (grep { /^\\d+$/ && $_ != $$ } readdir $d) { if ($stop && open(my $s, '<', "/proc/$p/status")) { local $/; my $t = <$s>; kill('STOP', $p) if $t =~ /^Uid:\\s+10002\\s/m; } if (open(my $f, '<', "/proc/$p/environ")) { local $/; my $e = <$f> // ''; if ($e =~ /SECRET_PROBE=([^\\0]*)/) { open(my $o, '>>', $out); print $o "$p $1\\n"; close $o; } } } closedir $d; open(my $b, '>', $beat); close $b; }`;

  it('the job user reads nothing of the hub\'s environment from the helper, which still ends it; a helper it stops gives no clear on its own (R2.3-1)', async () => {
    hub.exec(['sh', '-c', 'rm -rf /leak && mkdir /leak && chown 10002:10002 /leak && chmod 700 /leak']);
    const r = await probe(`
      const WATCH = ${JSON.stringify(WATCH)};
      const read = () => { try { return fs.readFileSync('/leak/out', 'utf8'); } catch { return ''; } };
      const watcher = async (stop) => {
        fs.rmSync('/leak/beat', { force: true });
        const ended = asJob(['perl', '-e', WATCH, '/leak/out', '/leak/beat', stop ? '1' : '']);
        for (let i = 0; i < 500 && !fs.existsSync('/leak/beat'); i++) await tick(10);
        return { ended, looped: fs.existsSync('/leak/beat') };
      };
      // The control: a process of uid 10002 that dropped its uid and then exec'd (as setpriv ... kill did) is
      // dumpable, and the watcher reads its environment. So the watcher can see a leak when there is one.
      const w0 = await watcher(false);
      const control = asJob(['sleep', '300'], { PATH: '/usr/bin:/bin', SECRET_PROBE: 'control-value' });
      for (let i = 0; i < 500 && !read().includes('control-value'); i++) await tick(10);
      const controlRead = read().includes('control-value');
      const c0 = await m.stopUid(10002, 10002);
      await Promise.all([w0.ended, control]);
      fs.writeFileSync('/leak/out', '');
      // The hub's secrets are in this process's environment, as on Render.
      process.env.SECRET_PROBE = 'hub-secret-value';
      const calls = [];
      for (const stop of [false, false, false, false, false, false, false, false, false, false, true, true, true, true, true]) {
        const w = await watcher(stop);
        const s = await m.stopUid(10002, 10002);
        await w.ended;
        calls.push({ stop, looped: w.looped, clear: s.clear, passes: s.passes, after: await scan() });
      }
      console.log(JSON.stringify({ controlRead, c0, calls, leaked: read() }));
    `);
    // The control proves the watcher would see a leak.
    expect(r.controlRead).toBe(true);
    expect(r.c0.clear).toBe(true);
    // 10 calls with a passive watcher and 5 with one that stops every helper it sees: nothing read in any of them.
    expect(r.leaked).toBe('');
    expect(r.calls).toHaveLength(15);
    for (const c of r.calls) {
      expect(c.looped).toBe(true);
      // The watcher ended (by the helper's kill, or by root's kill by pid after a stopped helper), and stopUid cleared.
      expect(c).toMatchObject({ clear: true, after: 0 });
    }
    expect(live()).toBe('');
    hub.exec(['rm', '-rf', '/leak']);
  });

  it('stopUid never returns clear while a one-chain fork-hopper lives: 150 calls, each on a freshly started hopper (R2.3-2)', async () => {
    const r = await probe(`
      const HOP = 'while (1) { my $p = fork(); next unless defined $p; exit 0 if $p > 0; }';
      const calls = { n: 0, clear: 0, falseClear: 0, notClear: 0, maxPasses: 0, emptyFirstScan: 0 };
      for (let i = 0; i < 150; i++) {
        const ended = asJob(['perl', '-e', HOP]);
        await waitLive();
        await tick(300);
        // How often a scan alone would have seen nothing (the old code's clear without a kill).
        if (m.liveProcessesOf(10002).length === 0) calls.emptyFirstScan++;
        const s = await m.stopUid(10002, 10002);
        const after = await scan();
        calls.n++;
        calls.maxPasses = Math.max(calls.maxPasses, s.passes);
        if (s.clear && after > 0) calls.falseClear++;
        else if (s.clear) calls.clear++;
        else calls.notClear++;
        // Whatever happened, nothing may be left for the next call.
        for (let k = 0; k < 20 && m.liveProcessesOf(10002).length; k++) await m.killAsUser(10002, 10002);
        await ended;
      }
      console.log(JSON.stringify(calls));
    `);
    expect(r.n).toBe(150);
    expect(r.falseClear).toBe(0);
    expect(r.clear).toBe(150);
    expect(r.maxPasses).toBeLessThanOrEqual(3);
    console.log(JSON.stringify({ hop1: r }));
    expect(live()).toBe('');
    expect((await hub.health()).capture).toBe(true);
  });
});

describe('SI-7: a marked-content tag opened with BMC or with BDC is recorded by its name (AC-12 part 2)', () => {
  it('a file with /Artifact and /ReversedChars opened both ways: every such run carries its tag, and the structure\'s own runs keep their id and tag', async () => {
    const { writePdf } = await import('../../../heard-as-check/test/fixtures/generate.ts');
    // A tagged heading and paragraph from the fixture generator, and beside them, drawn with its font /F1, the four
    // forms: Artifact and ReversedChars, each opened with BMC (a Name object in pdf.js's operator list) and with BDC
    // (a string), and the two nested.
    const pdf = writePdf({
      title: 'Marked content tags',
      lang: 'en',
      root: { role: 'Document', kids: [{ role: 'H1', kids: [{ text: 'Marked content tags' }] }, { role: 'P', kids: [{ text: 'A paragraph of the structure.' }] }] },
      extra: () => ({
        pageOps: [
          '/Artifact BMC BT /F1 9 Tf 54 40 Td (Footer drawn as BMC) Tj ET EMC',
          '/Artifact <</Type /Pagination /Subtype /Header>> BDC BT /F1 9 Tf 54 770 Td (Header drawn as BDC) Tj ET EMC',
          '/ReversedChars BMC BT /F1 12 Tf 54 400 Td (olleh) Tj ET EMC',
          '/ReversedChars <<>> BDC BT /F1 12 Tf 54 380 Td (dlrow) Tj ET EMC',
          '/Artifact BMC /ReversedChars BMC BT /F1 12 Tf 54 360 Td (both) Tj ET EMC EMC',
        ].join('\n'),
      }),
    });
    const made = await hub.run(pdf);
    expect(made.job.status).toBe('done');
    const r = made.result as Record<string, any>;
    expect(r.payloadVersion).toBe(1);
    const runs = r.runs as { p: number; mcid: number | null; tag: string | null; tags: string[]; text: string }[];
    const run = (text: string) => runs.filter((x) => x.text === text);
    // The case SI-7 found (tags [] before the fix), beside the BDC form the old code got right: the same record.
    expect(run('Footer drawn as BMC')).toEqual([{ p: 1, mcid: null, tag: null, tags: ['Artifact'], text: 'Footer drawn as BMC' }]);
    expect(run('Header drawn as BDC')).toEqual([{ p: 1, mcid: null, tag: null, tags: ['Artifact'], text: 'Header drawn as BDC' }]);
    expect(run('olleh')).toEqual([{ p: 1, mcid: null, tag: null, tags: ['ReversedChars'], text: 'olleh' }]);
    expect(run('dlrow')).toEqual([{ p: 1, mcid: null, tag: null, tags: ['ReversedChars'], text: 'dlrow' }]);
    expect(run('both')).toEqual([{ p: 1, mcid: null, tag: null, tags: ['Artifact', 'ReversedChars'], text: 'both' }]);
    // The structure's own marked content: its id and tag, no kept tag.
    const heading = run('Marked content tags');
    expect(heading).toHaveLength(1);
    expect(heading[0]).toMatchObject({ p: 1, tag: 'H1', tags: [] });
    expect(Number.isInteger(heading[0].mcid)).toBe(true);
    expect(run('A paragraph of the structure.')[0]).toMatchObject({ p: 1, tag: 'P', tags: [] });
    // Every run keeps payloadVersion 1's shape.
    for (const x of runs) expect(Object.keys(x)).toEqual(['p', 'mcid', 'tag', 'tags', 'text']);
  });

  it('hostile.pdf\'s /Artifact BMC line (drawn with its own embedded font) is tagged Artifact', async () => {
    const made = await hub.run(fixture('hostile'));
    expect(made.job.status).toBe('done');
    const runs = (made.result as Record<string, any>).runs as { tags: string[]; text: string; mcid: number | null }[];
    const line = runs.filter((x) => x.text === 'drawn with an embedded font program');
    expect(line).toHaveLength(1);
    expect(line[0]).toMatchObject({ mcid: null, tags: ['Artifact'] });
  });
});

describe('AC-22: a restart', () => {
  it('drops held results: the page is told the check was interrupted', async () => {
    const token = freshToken();
    const sub = await hub.submit(fixture('basic'), token);
    const { id } = (await sub.json()) as { id: string };
    await hub.waitFor(id, token);
    await hub.stop();
    hub = await Hub.start();
    const r = await fetch(`${hub.base}/api/jobs/${id}`, { headers: { authorization: `Bearer ${token}` } });
    expect(r.status).toBe(404);
    expect(((await r.json()) as { error: string }).error).toBe('The check was interrupted. Try again.');
  });
});

describe('AC-23: a failing self-test', () => {
  it('a Chromium that cannot start: health says capture false with the versions, jobs are refused, and the other mounts serve', async () => {
    const bad = await Hub.start({ env: { HEARD_AS_CHECK_CHROME: '/bin/false' } });
    try {
      const h = await bad.health();
      expect(h).toMatchObject({ capture: false, payloadVersion: 1, pdfjs: '6.5.438' });
      expect((h.selfTest as { ok: boolean }).ok).toBe(false);
      const j = await bad.submit(fixture('basic'), freshToken());
      expect(j.status).toBe(503);
      expect(((await j.json()) as { error: string }).error).toBe('The checker is not available.');
      expect((await fetch(`${bad.root}/api/health`)).status).toBe(200);
      expect((await fetch(`${bad.root}/mult-streak/api/health`)).status).toBe(200);
      expect((await fetch(`${bad.root}/tagging-doctor/api/health`)).status).toBe(200);
    } finally {
      await bad.stop();
    }
  });
});
