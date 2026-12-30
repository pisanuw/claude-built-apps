// CI jobs get their Postgres from .github/actions/postgres, not from a
// container image: runners pull images without signing in, and the registries
// refuse them now and then (Docker Hub on 16 Dec 2026, ECR Public's "Data
// limit exceeded" from 26 Dec), which failed jobs that had nothing wrong.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const ci = read('.github/workflows/ci.yml');
const code = ci.replace(/^\s*#.*$/gm, '');
const jobs = code.slice(code.indexOf('\njobs:\n')).split(/^(?= {2}[\w-]+:$)/m).slice(1);

test('no job in ci.yml pulls a container image', () => {
  const pulls = code.match(/^\s*(services:|container:|image:).*$|docker:\/\/.*$|\bdocker (run|pull|build|compose)\b.*$/gm);
  assert.equal(pulls, null, `use .github/actions/postgres instead of: ${pulls}`);
});

test('each job with a *_PG_URL starts the shared Postgres, before the tests, on the port of that address', () => {
  const withPostgres = jobs.filter((job) => /_PG_URL:/.test(job));
  assert.ok(withPostgres.length >= 5, `found ${withPostgres.length} jobs`);
  for (const job of withPostgres) {
    const name = job.match(/^ {2}([\w-]+):/)[1];
    const start = job.match(/uses: \.\/\.github\/actions\/postgres\n\s+with:\n\s+port: (\d+)\n/);
    assert.ok(start, `${name} starts .github/actions/postgres`);
    const url = job.match(/_PG_URL: postgres:\/\/postgres:race@127\.0\.0\.1:(\d+)\/postgres\n/);
    assert.ok(url, `${name} names the address of its Postgres`);
    assert.equal(url[1], start[1], `${name}: the port of the address is the port of the server`);
    assert.ok(start.index < url.index, `${name} starts Postgres before the tests`);
  }
});

test('the action runs Postgres 17 and never passes without a server', () => {
  const script = read('.github/actions/postgres/start.sh');
  assert.match(script, /^set -euo pipefail$/m);
  assert.match(script, /^MAJOR=17$/m);
  assert.doesNotMatch(read('.github/actions/postgres/action.yml'), /continue-on-error|\n\s+if:/);
});
