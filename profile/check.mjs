// Checks every card: valid XML/SVG (parsed and rasterised by librsvg via sharp), GitHub-safe
// (no scripts, no outside files, no foreignObject), reduced-motion fallback present, README images exist.
// Writes a PNG of each card's resting (finished) state to profile/data/png/ for a quick look.
import { readFile, readdir, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import sharp from 'sharp';

const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(dir);
const cardsDir = path.join(dir, 'cards');
const pngDir = path.join(dir, 'data', 'png');
await mkdir(pngDir, { recursive: true });

const problems = [];
const files = (await readdir(cardsDir)).filter((f) => f.endsWith('.svg')).sort();
for (const f of files) {
  const svg = await readFile(path.join(cardsDir, f), 'utf8');
  const bad = (msg) => problems.push(`${f}: ${msg}`);
  if (/<script/i.test(svg)) bad('contains <script>');
  if (/<foreignObject/i.test(svg)) bad('contains <foreignObject>');
  if (/\son\w+=/i.test(svg)) bad('contains an event handler attribute');
  if (/(?:href|src)="(?!#|data:)/i.test(svg) || /url\((?!#|data:)/i.test(svg)) bad('references an outside file');
  if (!/prefers-reduced-motion/.test(svg)) bad('missing prefers-reduced-motion rule');
  if (/:hover/.test(svg)) bad('uses :hover');
  if (!/<title>/.test(svg)) bad('missing <title>');
  try {
    const meta = await sharp(Buffer.from(svg)).metadata();
    const [, w, h] = svg.match(/<svg[^>]*width="(\d+)" height="(\d+)"/) ?? [];
    if (meta.width !== +w || meta.height !== +h) bad(`size ${meta.width}x${meta.height} != ${w}x${h}`);
    await sharp(Buffer.from(svg)).png().toFile(path.join(pngDir, f.replace('.svg', '.png')));
  } catch (e) {
    bad(`does not parse: ${e.message}`);
  }
  console.log(`${f.padEnd(40)} ${(svg.length / 1024).toFixed(0).padStart(4)} KB`);
}

const readme = await readFile(path.join(root, 'README.md'), 'utf8');
for (const [, src] of readme.matchAll(/(?:src|srcset)="([^"]+)"/g)) if (!existsSync(path.join(root, src))) problems.push(`README.md: missing ${src}`);
for (const m of readme.matchAll(/<img\b[^>]*>/g)) if (!/alt="[^"]+"/.test(m[0])) problems.push(`README.md: image without alt text`);

if (problems.length) {
  console.error(`\n${problems.length} problem(s):\n` + problems.join('\n'));
  process.exit(1);
}
console.log(`\ncheck: ${files.length} SVGs valid; README.md images all exist and have alt text.`);
