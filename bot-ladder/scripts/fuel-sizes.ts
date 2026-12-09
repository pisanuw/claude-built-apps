// node --experimental-strip-types scripts/fuel-sizes.ts: measures AC-79's sizes in the bot sandbox with the current
// constants and writes src/lib/fuel-sizes.json, which the /docs page reads. Run it again after limits.json or
// rules.json's fuel changes; test/m6-docs.test.ts fails until then.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { measureAll } from '../src/lib/fuel-sizes.ts';
import { quickjsForNode } from '../src/worker/quickjs-node.ts';

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'lib', 'fuel-sizes.json');
const sizes = await measureAll(quickjsForNode());
fs.writeFileSync(out, `${JSON.stringify(sizes, null, 2)}\n`);
console.log(`${out}: ${JSON.stringify(sizes)}`);
