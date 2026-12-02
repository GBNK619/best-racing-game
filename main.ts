// main.ts: the entrypoint (Node 22, standard library only). It copies game/ and
// screenshots/ from beside this file to /output and writes /output/dossier.json
// with buildDossier from the vendored make.fun library, exactly as the kit's
// starter does. Outside the grader, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Every path resolves from this file's own directory, so the grader may run it
// from any working directory and get the same bytes.

import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';
import { DOSSIER_MAX_BYTES, DOSSIER_MAX_IMAGES, DossierError, GAME_PATH_MAX_BYTES, INDEX_HTML_MAX_BYTES, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });

// The scorer's own caps: only text_max_bytes shapes the dossier bytes; the
// others refuse an entry the scorer would refuse (more than 4 screenshots or
// one over 256 KiB; more than 993 files in game/ or 48 MiB of game files in
// all, or a path under game/ over 1000 bytes).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  const dossier = buildDossier(out, caps);
  writeFileSync(join(out, 'dossier.json'), dossier);
  console.log(`main.ts: wrote dossier.json (${dossier.length} bytes)`);
  const shotCount = readdirSync(join(out, 'screenshots')).filter((n) => !n.startsWith('.')).length;
  console.log(`main.ts: game/ holds ${countFiles(join(out, 'game'))} files, screenshots/ holds ${shotCount} images`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(refusalReport(out, caps, err));
  process.exitCode = 1;
}

// ---- dossier refusals: every refusal buildDossier would make, one line each ----
// buildDossier stops at its first refusal; this walk finds them all, so a local
// run shows everything to fix at once instead of one error at a time.

// Count plain files under a directory, for the success line above.
function countFiles(dir: string): number {
  let total = 0;
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop()!;
    for (const e of readdirSync(current, { withFileTypes: true })) {
      if (e.isDirectory()) stack.push(join(current, e.name));
      else if (e.isFile()) total++;
    }
  }
  return total;
}

function walkFiles(dir: string, base: string, found: string[]): { path: string; bytes: number }[] {
  const files: { path: string; bytes: number }[] = [];
  const stack = [''];
  while (stack.length > 0) {
    const rel = stack.pop()!;
    let entries;
    try {
      entries = readdirSync(rel === '' ? dir : join(dir, rel), { withFileTypes: true });
    } catch {
      found.push(`dossier: ${base}${rel === '' ? '' : `/${rel}`}/ cannot be read`);
      continue;
    }
    for (const e of entries) {
      const path = rel === '' ? e.name : `${rel}/${e.name}`;
      const full = join(dir, path);
      let st;
      try {
        st = lstatSync(full);
      } catch {
        found.push(`dossier: ${base}/${path} cannot be read`);
        continue;
      }
      if (Buffer.byteLength(path) > GAME_PATH_MAX_BYTES) {
        found.push(`dossier cap: ${base}/${path} is a path of ${Buffer.byteLength(path)} bytes (max ${GAME_PATH_MAX_BYTES})`);
      }
      if (st.isDirectory()) stack.push(path);
      else if (st.isFile()) files.push({ path, bytes: st.size });
      else found.push(`dossier: ${base}/${path} is a symbolic link or special file (${base}/ holds plain files and directories only)`);
    }
  }
  return files;
}

function dossierRefusals(dir: string, caps: DossierCaps): string[] {
  const found: string[] = [];
  const gameFiles = walkFiles(join(dir, 'game'), 'game', found);
  if (gameFiles.length === 0 && !existsSync(join(dir, 'game'))) {
    found.push('dossier: game/ is missing or not a directory (it is a directory of static files, its index.html at its root)');
  }
  if (gameFiles.length + 1 > (caps.game_max_files ?? 993)) {
    found.push(`dossier cap: game/ has more than ${caps.game_max_files ?? 993} files and directories`);
  }
  const gameBytes = gameFiles.reduce((sum, f) => sum + f.bytes, 0);
  if (gameBytes > (caps.game_max_bytes ?? 50331648)) {
    found.push(`dossier cap: game/'s files come to ${gameBytes} bytes (max ${caps.game_max_bytes ?? 50331648})`);
  }
  const index = gameFiles.find((f) => f.path === 'index.html');
  if (!index) found.push('dossier: game/index.html is missing (the page a browser opens, at game/\'s root)');
  else if (index.bytes > INDEX_HTML_MAX_BYTES) {
    found.push(`dossier cap: game/index.html is ${index.bytes} bytes (max ${INDEX_HTML_MAX_BYTES})`);
  }

  const shotsDir = join(dir, 'screenshots');
  if (!existsSync(shotsDir)) {
    found.push('dossier: screenshots/ is missing or not a directory (it holds your PNG or JPEG screenshots, the first by name the cover)');
  } else {
    const maxShots = Math.min(caps.screenshots?.max ?? DOSSIER_MAX_IMAGES, DOSSIER_MAX_IMAGES);
    const maxShotBytes = Math.min(caps.screenshots?.max_bytes ?? DOSSIER_MAX_BYTES, DOSSIER_MAX_BYTES);
    const shots = readdirSync(shotsDir, { withFileTypes: true })
      .filter((e) => e.isFile() && !e.name.startsWith('.'))
      .map((e) => e.name)
      .sort();
    if (shots.length === 0) found.push('dossier: screenshots/ holds no image (the first by name is the cover)');
    if (shots.length > maxShots) found.push(`dossier cap: screenshots/ has ${shots.length} files (max ${maxShots}): ${shots.join(', ')}`);
    for (const name of shots) {
      if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name)) {
        found.push(`dossier: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters, not starting with . or -`);
      }
      const path = join(shotsDir, name);
      const bytes = lstatSync(path).size;
      if (bytes > maxShotBytes) found.push(`dossier cap: screenshots/${name} is ${bytes} bytes (max ${maxShotBytes})`);
      const head = readFileSync(path).subarray(0, 8);
      const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      if (!head.equals(png) && !(head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)) {
        found.push(`dossier: screenshots/${name} is neither a PNG nor a JPEG (screenshots/ holds only the images)`);
      }
    }
  }
  return found;
}

/** What main.ts prints on stderr when buildDossier refuses: every refusal found, then buildDossier's own words. */
function refusalReport(dir: string, caps: DossierCaps, err: Error): string {
  let found: string[] = [];
  try {
    found = dossierRefusals(dir, caps);
  } catch {
    // A file that went away mid-walk: buildDossier's own words below still name what it refused.
  }
  if (found.length === 0) return `main.ts: no dossier.json written: ${err.message}`;
  return [
    `main.ts: no dossier.json written: buildDossier refuses this entry (${found.length === 1 ? '1 reason' : `${found.length} reasons`}):`,
    ...found.map((line) => `  ${line}`),
    `(buildDossier stopped at the first it met: ${err.message})`,
  ].join('\n');
}
