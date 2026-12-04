// Rebuild out/dossier.json from out/dashboard/ + out/screenshots/ only.
//
// main.ts does this as its last step, but it needs the sealed snapshot at
// /input/snapshot.json. The v8 changes are dashboard-only (model frozen, data
// unchanged), so this script re-runs just the dossier step with the same caps
// main.ts uses. Run: node build-dossier.ts [--output <dir, default out>]
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildDossier } from './vendor/makefun-board.ts';

const out = process.argv.includes('--output')
  ? process.argv[process.argv.indexOf('--output') + 1]!
  : 'out';
const bytes = buildDossier(out, {
  text_max_bytes: 65_536,
  screenshots: { max: 4, max_bytes: 524_288 },
  dashboard: { max_files: 400, max_bytes: 4_194_304 },
});
writeFileSync(join(out, 'dossier.json'), bytes);
process.stdout.write(`dossier: wrote ${join(out, 'dossier.json')} (${bytes.length} bytes)\n`);
