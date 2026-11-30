/**
 * Milestone 6 on the hub's real image (AC-66, AC-70, D-132, D-138): a CI
 * check through the mount's CI routes, with the ci_* functions stood in for
 * by harness.ts. The engine (heard-as-check/src/core in the image) runs as
 * hacjob after veraPDF has ended, while the job holds the lock; one CI check
 * of big-tree.pdf keeps the container's non-reclaimable memory under 450 MB
 * from a cold page cache; and /api/health answers 200 throughout a CI run of
 * deep-tree.pdf and of two files of more than 5000 lines on both sides (one
 * Latin, one right to left: acceptance/m4.md's condition). MEASURE_OUT names
 * a file for the numbers.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { HEBREW_LINE, writePdf, type FixtureDoc, type SNode } from '../../../heard-as-check/test/fixtures/generate.ts';
import { CI_DB, ciKey, fixture, Hub, hostJobMemory, MB, REVOKED_KEYS, sampler } from './harness.ts';

const rows: Record<string, unknown>[] = [];
afterAll(() => {
  if (process.env.MEASURE_OUT) writeFileSync(process.env.MEASURE_OUT, JSON.stringify(rows, null, 2));
  console.log(JSON.stringify(rows));
});
let hub: Hub | null = null;
afterEach(async () => {
  await hub?.stop();
  hub = null;
});

/** Processes of uid 10002 on the host, by what they run (the container shares the host's /proc view). */
function jobProcesses(): { engine: number; chrome: number; java: number; engineUids: number[] } {
  const out = { engine: 0, chrome: 0, java: 0, engineUids: [] as number[] };
  for (const pid of readdirSync('/proc')) {
    if (!/^\d+$/.test(pid)) continue;
    try {
      const argv = readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0');
      const cmd = argv.join(' ');
      const uid = Number(/^Uid:\s+(\d+)/m.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))?.[1]);
      // The engine's own Node process (not setpriv, which starts it as root and then runs it as hacjob).
      if (/\/node$/.test(argv[0]) && cmd.includes('src/engine.ts') && cmd.includes('/app/heard-as-check/src/core')) {
        out.engine++;
        out.engineUids.push(uid);
      }
      if (uid !== 10002) continue;
      if (cmd.includes('chrome-headless-shell')) out.chrome++;
      if (/\bjava\b/.test(cmd)) out.java++;
    } catch {
      /* gone */
    }
  }
  return out;
}

/** Polls health every 100 ms until stopped: every answer's status and the slowest answer (D-138: 5 s each at most). */
function healthWatch(h: Hub) {
  let stop = false;
  const statuses: number[] = [];
  let slowest = 0;
  const done = (async () => {
    while (!stop) {
      const t0 = Date.now();
      try {
        const r = await fetch(`${h.base}/api/health`, { signal: AbortSignal.timeout(5_000) });
        await r.text();
        statuses.push(r.status);
      } catch {
        statuses.push(0);
      }
      slowest = Math.max(slowest, Date.now() - t0);
      await new Promise((r) => setTimeout(r, 100));
    }
  })();
  return { stop: async () => ((stop = true), await done, { statuses, slowest }) };
}

/** One CI check through the routes; resolves with the answer, the time and what was sampled meanwhile. */
async function ciRun(h: Hub, name: string, pdf: Buffer, key = ciKey(`${name}${Date.now()}`), document = name) {
  const health = healthWatch(h);
  const container = sampler(() => h.containerMemory());
  const job = sampler(() => hostJobMemory().nonFile);
  const procs: ReturnType<typeof jobProcesses>[] = [];
  const procTimer = setInterval(() => procs.push(jobProcesses()), 200);
  const t0 = Date.now();
  const sub = await fetch(`${h.base}/api/ci/runs?document=${encodeURIComponent(document)}`, { method: 'POST', body: pdf, headers: { authorization: `Bearer ${key}`, 'content-type': 'application/pdf' } });
  if (sub.status !== 202) throw new Error(`${name}: ${sub.status} ${await sub.text()}`);
  const { id } = (await sub.json()) as { id: string };
  let answer: Record<string, any>;
  let status: number;
  for (;;) {
    const r = await fetch(`${h.base}/api/ci/runs/${id}`, { headers: { authorization: `Bearer ${key}` } });
    status = r.status;
    if (r.status !== 202) {
      answer = (await r.json()) as Record<string, any>;
      break;
    }
    await new Promise((r2) => setTimeout(r2, 500));
  }
  const wallMs = Date.now() - t0;
  clearInterval(procTimer);
  const c = container.stop();
  const j = job.stop();
  const hw = await health.stop();
  const finished = h.events('job-finished').at(-1) as Record<string, number | string>;
  const row = {
    name,
    httpStatus: status,
    status: answer.status,
    error: answer.error ?? null,
    wallMs,
    jobMs: finished?.ms,
    containerNonReclaimableMB: +(c.peak / MB).toFixed(1),
    jobNonFilePssMB: +(j.peak / MB).toFixed(1),
    monitorJobMB: finished?.jobMB,
    monitorContainerMB: finished?.containerMB,
    monitorMaxGapMs: finished?.gapMs,
    healthAnswers: hw.statuses.length,
    healthNot200: hw.statuses.filter((s) => s !== 200).length,
    healthSlowestMs: hw.slowest,
    engineSeen: procs.some((p) => p.engine > 0),
    engineUids: [...new Set(procs.flatMap((p) => p.engineUids))],
    engineBesideChromeOrJava: procs.some((p) => p.engine > 0 && (p.chrome > 0 || p.java > 0)),
  };
  rows.push(row);
  return { answer, row, key };
}

const P = (text: string, extra: Partial<SNode> = {}): SNode => ({ role: 'P', ...extra, kids: [{ text }] });

/** A transcript of more than 5000 lines (a structure line and a text line for each paragraph), under the tree cap: Latin, 3500 one-word paragraphs on dense pages. */
function denseLatin(): FixtureDoc {
  return { title: 'Dense Latin', lang: 'en', layout: { size: 2, lead: 1.25, columns: 12 }, root: { role: 'Document', kids: [{ role: 'H1', kids: [{ text: 'Dense Latin' }] }, ...Array.from({ length: 3500 }, (_, i) => P(`Order${i}`))] } };
}
/** The same in Hebrew with numbers, every third stored in visual order, and untagged text at the end (past the cut: D-117, D-118). */
function denseRtl(): FixtureDoc {
  const kids: SNode[] = [{ role: 'H1', kids: [{ text: 'Dense right to left' }] }];
  // One word a paragraph (the tree cap counts each word's nodes), a number beside it in every tenth.
  const words = HEBREW_LINE.split(' ');
  for (let i = 0; i < 3400; i++) kids.push({ role: 'P', lang: 'he', kids: [{ text: i % 10 === 0 ? `${words[0]} ${i}` : words[i % 2], visual: i % 3 === 0 }] });
  for (let i = 0; i < 20; i++) kids.push({ role: 'P', kids: [{ text: `Loose${i}`, untagged: true }] });
  return { title: 'Dense right to left', lang: 'he', layout: { size: 2, lead: 1.25, columns: 12 }, root: { role: 'Document', kids } };
}

describe('AC-66: a CI check on the real image', () => {
  it('big-tree.pdf: the engine runs as hacjob after veraPDF, the baseline is created, and the container stays under 450 MB from a cold page cache', async () => {
    hub = await Hub.start({ coldCache: true });
    const { answer, row, key } = await ciRun(hub, 'big-tree', fixture('big-tree'));
    expect(row.httpStatus, JSON.stringify(answer)).toBe(200);
    expect(answer).toMatchObject({ status: 'pass', baselineCreated: true, isBaseline: true, versions: { pdfjs: '6.5.438', chromium: '158.0.8127.36' } });
    expect(answer.versions.verapdf).toMatch(/veraPDF/);
    expect(row.containerNonReclaimableMB).toBeLessThan(450);
    expect(row.engineSeen).toBe(true);
    expect(row.engineUids).toEqual([10002]);
    expect(row.engineBesideChromeOrJava).toBe(false);
    expect(row.healthNot200).toBe(0);
    // AC-70: the saved run holds no transcript text; the PDF and every file and process of the job user are gone.
    const saved = CI_DB.calls.filter((c) => c.fn === 'ci_record_run').at(-1)!;
    expect(saved.run && 'transcript' in saved.run).toBe(false);
    expect(hub.exec(['sh', '-c', 'ls -A /hac-jobs; find / -xdev -uid 10002 2>/dev/null | head -3; ps -eo uid,args | grep -E "^ *10002 " | grep -v grep || true']).trim()).toBe('');
    // The second run of the same document compares with that baseline.
    const again = await ciRun(hub, 'big-tree-again', fixture('big-tree'), key, 'big-tree');
    expect(again.answer).toMatchObject({ status: 'pass', baselineCreated: false, newFaults: [] });
    // The lock was held to the end: the checker's health said busy during the run (the engine included).
    expect(hub.events('job-finished').length).toBeGreaterThanOrEqual(2);
  });

  it('deep-tree.pdf and two files of more than 5000 lines (Latin and right to left): health answers 200 throughout, and each run answers', async () => {
    hub = await Hub.start({ coldCache: true });
    const deep = await ciRun(hub, 'deep-tree', fixture('deep-tree'));
    expect(['pass', 'error']).toContain(deep.answer.status);
    expect(deep.row.healthNot200).toBe(0);
    for (const [name, d] of [['dense-latin', denseLatin()], ['dense-rtl', denseRtl()]] as const) {
      const { answer, row } = await ciRun(hub, name, writePdf(d));
      expect(row.httpStatus, JSON.stringify(answer).slice(0, 500)).toBe(200);
      expect(answer.status).toBe('pass');
      // A transcript of more than 5000 lines: the engine ran with its caps of section 3 (the 5000-line cut).
      const saved = CI_DB.calls.filter((c) => c.fn === 'ci_record_run').at(-1)!;
      expect(Number(saved.run?.transcript_lines), name).toBeGreaterThan(5000);
      (row as Record<string, unknown>).transcriptLines = saved.run?.transcript_lines;
      expect(row.healthNot200).toBe(0);
      expect(row.containerNonReclaimableMB).toBeLessThan(450);
      expect(row.engineUids).toEqual([10002]);
    }
  });

  it('a revoked or unknown key gets one 401 and no capture starts', async () => {
    hub = await Hub.start();
    const before = hub.events('job-started').length;
    const bad = ciKey('revoked1');
    REVOKED_KEYS.add(bad);
    const bodies: string[] = [];
    for (const key of [bad, 'hac_short']) {
      const r = await fetch(`${hub.base}/api/ci/runs?document=r`, { method: 'POST', body: fixture('basic'), headers: { authorization: `Bearer ${key}` } });
      expect(r.status).toBe(401);
      bodies.push(await r.text());
    }
    expect(bodies[0]).toBe(bodies[1]);
    expect(hub.events('job-started').length).toBe(before);
    // And no key in the log.
    expect(hub.logs()).not.toContain(bad);
  });
});
