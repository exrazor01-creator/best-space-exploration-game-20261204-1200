// Kestrel Deep — the entry program (Node 22, standard library only).
// It hands the game in: copies game/ and screenshots/ from beside this
// file into /output and writes /output/dossier.json with the vendored
// make.fun library. Play it locally with `node serve.ts`
// (http://localhost:8080). Outside the grader, MAKEFUN_OUTPUT_DIR
// stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync, readdirSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, INDEX_HTML_MAX_BYTES, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's own caps: only text_max_bytes shapes the dossier bytes;
// the rest refuse an entry the scorer would refuse (more than 4
// screenshots or one over 256 KiB; more than 993 files in game/ or
// 48 MiB of game files).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function copyTree() {
  mkdirSync(out, { recursive: true });
  cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
  mkdirSync(join(out, 'screenshots'), { recursive: true });
  if (existsSync(join(here, 'screenshots'))) {
    cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
  }
}

// A short second opinion: every refusal buildDossier would make of this
// entry, so a local run shows them all instead of only the first.
function listRefusals(dir: string, caps: DossierCaps): string[] {
  const found: string[] = [];
  const countFiles = (d: string): number => {
    let n = 0;
    for (const e of readdirSync(d, { withFileTypes: true })) {
      n += e.isDirectory() ? countFiles(join(d, e.name)) : 1;
    }
    return n;
  };
  try {
    const n = countFiles(join(dir, 'game'));
    if (n > (caps.game_max_files ?? Infinity)) found.push(`game/ has ${n} files (max ${caps.game_max_files})`);
    const idx = join(dir, 'game', 'index.html');
    if (!existsSync(idx)) found.push('game/index.html is missing');
    else if (lstatSync(idx).size > INDEX_HTML_MAX_BYTES) found.push(`game/index.html is over ${INDEX_HTML_MAX_BYTES} bytes`);
  } catch { found.push('game/ cannot be read'); }
  try {
    const shots = readdirSync(join(dir, 'screenshots')).filter((f) => !f.startsWith('.')).sort();
    if (shots.length === 0) found.push('screenshots/ holds no image');
    if (shots.length > 4) found.push(`screenshots/ has ${shots.length} files (max 4)`);
    for (const s of shots) {
      if (lstatSync(join(dir, 'screenshots', s)).size > 262144) found.push(`screenshots/${s} is over 256 KiB`);
    }
  } catch { found.push('screenshots/ cannot be read'); }
  return found;
}

copyTree();
try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`main.ts: no dossier.json written: ${err.message}`);
  const rest = listRefusals(out, caps);
  if (rest.length) console.error(`other refusals:\n${rest.map((f) => `  ${f}`).join('\n')}`);
  process.exitCode = 1;
}
