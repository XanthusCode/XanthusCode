// Draws every card in light and dark into profile/cards/, then writes README.md (and a local preview page).
import { readFile, writeFile, mkdir, readdir, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import sharp from 'sharp';
import { Anim, esc, textWidth, svgDoc, heading, sampleBadge, r2 } from './lib/svg.mjs';
import { pixelWord } from './lib/pixelfont.mjs';
import { icon } from './lib/icons.mjs';
import { loadData, streaks, fmtDate, fmtRange, monthName, rng } from './lib/data.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(dir);
const config = JSON.parse(await readFile(path.join(dir, 'config.json'), 'utf8'));
const data = await loadData(config, dir);
// Generated files use CRLF line endings, like the rest of the repo (.gitattributes).
const crlf = (s) => s.replace(/\r?\n/g, '\r\n');
const FULL = 1280;
const HALF = 630;

const accentText = (t, mode) => (mode === 'dark' ? t.squares[4] : t.squares[3]);
const fmtNum = (n) => (n >= 10000 ? `${r2(n / 1000).toFixed(1).replace(/\.0$/, '')}k` : n.toLocaleString('en-US'));
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// --- photo -> 40x40 brightness grid (null = background) ---------------------------------------

async function faceGrid(N = 40) {
  const { file, crop = { left: 0, top: 0, size: 1 }, backgroundTolerance = 60 } = config.photo;
  const src = path.join(dir, file);
  const meta = await sharp(src).metadata();
  const side = Math.round(Math.min(meta.width, meta.height) * Math.min(crop.size, 1));
  const left = Math.max(0, Math.min(meta.width - side, Math.round(meta.width * crop.left)));
  const top = Math.max(0, Math.min(meta.height - side, Math.round(meta.height * crop.top)));
  const S = N * 4; // 4x4 samples per cell
  const { data: px } = await sharp(src)
    .extract({ left, top, width: side, height: side })
    .resize(S, S, { kernel: 'lanczos3' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const at = (x, y) => px.subarray((y * S + x) * 4, (y * S + x) * 4 + 4);

  // Background colour: per-channel median of the image border.
  const border = [];
  for (let i = 0; i < S; i++) border.push(at(i, 0), at(i, S - 1), at(0, i), at(S - 1, i));
  const median = (c) => border.map((p) => p[c]).sort((a, b) => a - b)[border.length >> 1];
  const bg = [median(0), median(1), median(2)];
  const isBg = (p) => p[3] < 128 || Math.hypot(p[0] - bg[0], p[1] - bg[1], p[2] - bg[2]) < backgroundTolerance;

  const lum = [];
  for (let cy = 0; cy < N; cy++)
    for (let cx = 0; cx < N; cx++) {
      let fg = 0;
      let sum = 0;
      for (let y = 0; y < 4; y++)
        for (let x = 0; x < 4; x++) {
          const p = at(cx * 4 + x, cy * 4 + y);
          if (isBg(p)) continue;
          fg++;
          sum += 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2];
        }
      lum.push(fg >= 8 ? sum / fg : null);
    }
  // Stretch contrast between the 3rd and 97th percentile so all 7 shades get used.
  const vals = lum.filter((v) => v != null).sort((a, b) => a - b);
  const lo = vals[Math.floor(vals.length * 0.03)] ?? 0;
  const hi = vals[Math.floor(vals.length * 0.97)] ?? 255;
  return lum.map((v) => (v == null ? null : Math.max(0, Math.min(1, (v - lo) / Math.max(1, hi - lo)))));
}

// --- 1. header ---------------------------------------------------------------------------------

async function header(t, mode, face) {
  const W = FULL;
  const H = 420;
  const anim = new Anim({ T: 13, clear: 11.2 });
  const out = [];

  // Face: 40x40 rounded squares, rippling out from the centre. Shades are ordered dark -> light in
  // both themes and picked by brightness, so the face reads the same way on light and dark.
  const N = 40;
  const pitch = 8.5;
  const cell = 7;
  const fx = 44;
  const fy = (H - N * pitch) / 2;
  const maxDist = Math.hypot(N / 2, N / 2);
  face.forEach((v, i) => {
    const x = i % N;
    const y = Math.floor(i / N);
    const fill = v == null ? t.squares[0] : t.face[Math.min(t.face.length - 1, Math.floor(v * t.face.length))];
    const d = 0.05 + (Math.hypot(x - N / 2 + 0.5, y - N / 2 + 0.5) / maxDist) * 1.3;
    out.push(`<rect class="${anim.cls('pop', d)}" x="${r2(fx + x * pitch)}" y="${r2(fy + y * pitch)}" width="${cell}" height="${cell}" rx="1.6" fill="${fill}"/>`);
  });

  // Name on a contribution-style grid.
  const word = pixelWord(config.name);
  const cols = 51;
  const rows = 11;
  const gp = 15;
  const gc = 12;
  const gx = 444;
  const gy = 54;
  const offC = Math.floor((cols - word.cols) / 2);
  const offR = 2;
  const lit = new Set(word.cells.map(([c, r]) => `${c + offC},${r + offR}`));
  const rand = rng(config.username + ':grid');
  const nameDelay = (c, r) => 1.5 + (c - offC) * 0.03 + r * 0.008;
  const clips = [];
  for (let c = 0; c < cols; c++)
    for (let r = 0; r < rows; r++) {
      const x = gx + c * gp;
      const y = gy + r * gp;
      const d = 0.05 + c * 0.018 + r * 0.012;
      out.push(`<rect class="${anim.cls('pop', d)}" x="${x}" y="${y}" width="${gc}" height="${gc}" rx="2.5" fill="${t.squares[0]}"/>`);
      // The random graph shows while building, then gives way to the name from left to right.
      const roll = rand();
      const level = roll < 0.42 ? 0 : 1 + Math.floor(rand() * 4);
      if (level) out.push(`<rect class="${anim.cls('flash', d + 0.12, 1.35 + (c - offC) * 0.03)}" x="${x}" y="${y}" width="${gc}" height="${gc}" rx="2.5" fill="${t.squares[level]}"/>`);
      if (lit.has(`${c},${r}`)) {
        out.push(`<rect class="${anim.cls('pop', nameDelay(c, r))}" x="${x}" y="${y}" width="${gc}" height="${gc}" rx="2.5" fill="${t.squares[3]}"/>`);
        clips.push(`<rect x="${x}" y="${y}" width="${gc}" height="${gc}" rx="2.5"/>`);
      }
    }
  // Soft light sweeping across the lit squares once they are all on.
  const sweepLen = cols * gp + 220;
  const sw = anim.addCustom(
    'sw',
    `0%,${anim.p(3.2)}{opacity:0;transform:translateX(0)}${anim.p(3.3)}{opacity:1;transform:translateX(0)}${anim.p(4.6)}{opacity:1;transform:translateX(${sweepLen}px)}${anim.p(4.7)},100%{opacity:0;transform:translateX(${sweepLen}px)}`,
    'opacity:0;',
  );
  out.push(`<g clip-path="url(#nm)"><rect class="${sw}" x="${gx - 180}" y="${gy}" width="140" height="${rows * gp}" fill="url(#band)"/></g>`);

  // Role, location, handle.
  const ty = gy + rows * gp + 64;
  const roleSize = Math.min(28, Math.floor((W - gx - 40) / (config.role.length * 0.6)));
  out.push(`<text class="${anim.cls('rise', 3.0)}" x="${gx}" y="${ty}" font-size="${roleSize}" font-weight="700" fill="${t.text}">${esc(config.role)}</text>`);
  out.push(
    `<g class="${anim.cls('rise', 3.15)}"><rect x="${gx}" y="${ty + 30}" width="12" height="12" rx="2.5" fill="${accentText(t, mode)}"/><text x="${gx + 22}" y="${ty + 42}" font-size="20" fill="${t.secondary}">${esc(config.location)}</text></g>`,
  );
  out.push(
    `<g class="${anim.cls('rise', 3.3)}"><rect x="${gx}" y="${ty + 66}" width="12" height="12" rx="2.5" fill="${t.squares[2]}"/><text x="${gx + 22}" y="${ty + 78}" font-size="20" fill="${t.secondary}">github.com/${esc(config.username)}</text></g>`,
  );

  const defs = `<clipPath id="nm">${clips.join('')}</clipPath><linearGradient id="band" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity="${mode === 'dark' ? 0.55 : 0.7}"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>`;
  return svgDoc({ w: W, h: H, t, anim, defs, label: `${config.name}: ${config.role}, ${config.location}`, body: out.join('\n') });
}

// --- 2. about: git log --graph -------------------------------------------------------------------

async function about(t, mode) {
  const W = FULL;
  const entries = config.about;
  const top = 140;
  const gap = 56;
  const H = top + (entries.length - 1) * gap + 56;
  const anim = new Anim({ T: 12, clear: 10.3 });
  const acc = accentText(t, mode);
  const out = [heading(36, 48, '~/about', t, anim)];
  out.push(`<text class="${anim.cls('fade', 0.2)}" x="36" y="94" font-size="19" fill="${t.text}"><tspan fill="${acc}" font-weight="700">$</tspan> git log --graph --oneline</text>`);

  const gx = 52;
  const ys = entries.map((_, i) => top + i * gap);
  const dn = (i) => 0.55 + i * 0.5;
  // Branch line: a column of small squares drawing down between the commits.
  for (let i = 0; i < entries.length - 1; i++)
    for (let y = ys[i] + 12; y < ys[i + 1] - 9; y += 8) {
      const d = dn(i) + ((y - ys[i]) / gap) * 0.5;
      out.push(`<rect class="${anim.cls('pop', d)}" x="${gx - 2.5}" y="${y}" width="5" height="5" rx="1" fill="${t.squares[2]}"/>`);
    }
  entries.forEach((e, i) => {
    const y = ys[i];
    const hash = createHash('sha1').update(`${e.message}\n${e.date}`).digest('hex').slice(0, 7);
    if (i === 0) out.push(`<rect class="${anim.cls('pop', dn(i) + 0.1)}" x="${gx - 12}" y="${y - 12}" width="24" height="24" rx="5" fill="none" stroke="${acc}" stroke-width="2"/>`);
    out.push(`<rect class="${anim.cls('pop', dn(i))}" x="${gx - 7}" y="${y - 7}" width="14" height="14" rx="3" fill="${i === 0 ? acc : t.squares[3]}"/>`);
    const head = i === 0 ? `<tspan fill="${acc}" font-weight="700">(HEAD -&gt; main)</tspan> ` : '';
    out.push(
      `<g class="${anim.cls('rise', dn(i) + 0.12)}"><text x="86" y="${y + 6}" font-size="19" fill="${t.text}"><tspan fill="${t.secondary}">${hash}</tspan> ${head}${esc(e.message)}</text><text x="${W - 40}" y="${y + 6}" font-size="17" text-anchor="end" fill="${t.secondary}">${esc(e.date)}</text></g>`,
    );
  });
  return svgDoc({ w: W, h: H, t, anim, label: `About: ${entries.map((e) => e.message).join('; ')}`, body: out.join('\n') });
}

// --- 3. stack ------------------------------------------------------------------------------------

async function stack(t) {
  const W = FULL;
  const perRow = 8;
  const gapX = 16;
  const x0 = 36;
  const tile = (W - 2 * x0 - gapX * (perRow - 1)) / perRow;
  const y0 = 76;
  const rows = Math.ceil(config.stack.length / perRow);
  const H = y0 + rows * (tile + gapX) + 20;
  const anim = new Anim({ T: 12, clear: 10.3 });
  const out = [heading(36, 48, '~/stack', t, anim)];
  config.stack.slice(0, 16).forEach((s, i) => {
    const x = x0 + (i % perRow) * (tile + gapX);
    const y = y0 + Math.floor(i / perRow) * (tile + gapX);
    const size = Math.min(18, Math.floor((tile - 16) / (s.name.length * 0.6)));
    out.push(
      `<g class="${anim.cls('flip', 0.25 + i * 0.11)}"><rect x="${r2(x)}" y="${y}" width="${r2(tile)}" height="${r2(tile)}" rx="12" fill="${t.squares[0]}" stroke="${t.border}"/>${icon(s.icon, r2(x + tile / 2 - 24), y + 26, 48, t.text)}<text x="${r2(x + tile / 2)}" y="${r2(y + tile - 24)}" font-size="${size}" text-anchor="middle" fill="${t.text}">${esc(s.name)}</text></g>`,
    );
  });
  return svgDoc({ w: W, h: H, t, anim, label: `Stack: ${config.stack.map((s) => s.name).join(', ')}`, body: out.join('\n') });
}

// --- 4. stats towers ------------------------------------------------------------------------------

async function stats(t, mode) {
  const W = HALF;
  const H = 440;
  const anim = new Anim({ T: 11, clear: 9.4 });
  const out = [heading(32, 48, '~/stats', t, anim)];
  if (data.sample) out.push(sampleBadge(W, t));
  const items = [
    ['commits', data.totals.commits],
    ['PRs', data.totals.prs],
    ['issues', data.totals.issues],
    ['stars', data.totals.stars],
    ['repos', data.totals.repos],
  ];
  const maxV = Math.max(...items.map(([, v]) => v), 1);
  const MAXB = 10;
  const bs = 21;
  const bp = 25;
  const baseY = 356;
  const colW = (W - 64) / items.length;
  items.forEach(([label, v], i) => {
    const cx = 32 + colW * (i + 0.5);
    const n = v > 0 ? Math.max(1, Math.round((MAXB * Math.log10(v + 1)) / Math.log10(maxV + 1))) : 0;
    for (let j = 0; j < n; j++) {
      const level = 1 + Math.min(3, Math.floor(((j + 1) / n) * 3.999));
      const d = 0.25 + i * 0.16 + j * 0.07;
      for (const dx of [-bp / 2, bp / 2])
        out.push(`<rect class="${anim.cls('drop', d)}" x="${r2(cx + dx - bs / 2)}" y="${baseY - (j + 1) * bp + (bp - bs)}" width="${bs}" height="${bs}" rx="4" fill="${t.squares[level]}"/>`);
    }
    if (n === 0)
      out.push(`<rect x="${r2(cx - bp / 2 - bs / 2)}" y="${baseY - bs}" width="${bs + bp}" height="${bs}" rx="4" fill="none" stroke="${t.border}" stroke-dasharray="3 3"/>`);
    const topY = baseY - Math.max(n, 1) * bp - 10;
    out.push(`<text class="${anim.cls('rise', 0.4 + i * 0.16 + n * 0.07)}" x="${r2(cx)}" y="${topY}" font-size="24" font-weight="700" text-anchor="middle" fill="${t.text}">${fmtNum(v)}</text>`);
    out.push(`<text class="${anim.cls('fade', 0.2 + i * 0.16)}" x="${r2(cx)}" y="${baseY + 30}" font-size="17" text-anchor="middle" fill="${t.secondary}">${label}</text>`);
  });
  out.push(`<text x="32" y="${H - 22}" font-size="13" fill="${t.secondary}">all time · public · tower height on a log scale</text>`);
  const label = `GitHub stats: ${items.map(([l, v]) => `${v} ${l}`).join(', ')}${data.sample ? ' (sample data)' : ''}`;
  return svgDoc({ w: W, h: H, t, anim, label, body: out.join('\n') });
}

// --- 5. languages 10x10 ---------------------------------------------------------------------------

function languageShares() {
  const langs = data.languages.filter((l) => l.size > 0);
  const total = langs.reduce((s, l) => s + l.size, 0) || 1;
  let groups = langs.length > 5 ? [...langs.slice(0, 4), { name: 'Other', size: langs.slice(4).reduce((s, l) => s + l.size, 0) }] : langs;
  groups = groups.map((g) => ({ ...g, pct: (g.size / total) * 100 }));
  // Largest remainder, so exactly 100 squares.
  const floors = groups.map((g) => Math.floor(g.pct));
  let left = 100 - floors.reduce((a, b) => a + b, 0);
  groups
    .map((g, i) => [g.pct - floors[i], i])
    .sort((a, b) => b[0] - a[0])
    .forEach(([, i]) => left-- > 0 && floors[i]++);
  return groups.map((g, i) => ({ ...g, squares: floors[i] }));
}

async function languages(t) {
  const W = HALF;
  const H = 440;
  const anim = new Anim({ T: 12, clear: 10.3 });
  const out = [heading(32, 48, '~/languages', t, anim)];
  if (data.sample) out.push(sampleBadge(W, t));
  const groups = languageShares();
  const colors = [t.squares[4], t.squares[3], t.squares[2], t.squares[1], t.secondary];
  const gx = 32;
  const gy = 84;
  const pitch = 28;
  let k = 0;
  groups.forEach((g, gi) => {
    for (let s = 0; s < g.squares; s++, k++) {
      const x = gx + (k % 10) * pitch;
      const y = gy + Math.floor(k / 10) * pitch;
      out.push(`<rect class="${anim.cls('pop', 0.2 + k * 0.017)}" x="${x}" y="${y}" width="24" height="24" rx="4" fill="${colors[gi]}"/>`);
    }
  });
  for (; k < 100; k++) out.push(`<rect x="${gx + (k % 10) * pitch}" y="${gy + Math.floor(k / 10) * pitch}" width="24" height="24" rx="4" fill="${t.squares[0]}"/>`);
  const lx = 346;
  groups.forEach((g, gi) => {
    const y = gy + 22 + gi * 50;
    const name = g.name.length > 12 ? g.name.slice(0, 11) + '…' : g.name;
    out.push(
      `<g class="${anim.cls('rise', 1.2 + gi * 0.14)}"><rect x="${lx}" y="${y - 15}" width="18" height="18" rx="4" fill="${colors[gi]}"/><text x="${lx + 30}" y="${y}" font-size="18" fill="${t.text}">${esc(name)}</text><text x="${W - 32}" y="${y}" font-size="16" text-anchor="end" fill="${t.secondary}">${g.pct.toFixed(1)}%</text></g>`,
    );
  });
  out.push(`<text x="32" y="${H - 22}" font-size="13" fill="${t.secondary}">1 square = 1% of code · public repos</text>`);
  const label = `Languages: ${groups.map((g) => `${g.name} ${g.pct.toFixed(1)}%`).join(', ')}${data.sample ? ' (sample data)' : ''}`;
  return svgDoc({ w: W, h: H, t, anim, label, body: out.join('\n') });
}

// --- 6. streak -----------------------------------------------------------------------------------

async function streak(t, mode) {
  const W = FULL;
  const H = 320;
  const anim = new Anim({ T: 14, clear: 12 });
  const acc = accentText(t, mode);
  const out = [heading(36, 48, '~/contributions', t, anim)];
  if (data.sample) out.push(sampleBadge(W, t));
  const days = data.calendar.days;
  const s = streaks(data.history?.length ? data.history : days);
  const offset = days.length ? new Date(days[0].date + 'T00:00:00Z').getUTCDay() : 0;
  const pitch = 15;
  const gx = 80;
  const gy = 104;
  const pos = (i) => [gx + Math.floor((i + offset) / 7) * pitch, gy + ((i + offset) % 7) * pitch];

  // Which days light up: the all-time longest streak, or the longest within this year if that one isn't shown.
  let inView = days.map((d, i) => [d, i]).filter(([d]) => s.longest.start && d.date >= s.longest.start && d.date <= s.longest.end);
  if (!inView.length) {
    const ys = streaks(days).longest;
    inView = days.map((d, i) => [d, i]).filter(([d]) => ys.start && d.date >= ys.start && d.date <= ys.end);
  }

  let lastLabelCol = -9;
  days.forEach((d, i) => {
    const [x, y] = pos(i);
    const col = Math.floor((i + offset) / 7);
    const row = (i + offset) % 7;
    out.push(`<rect class="${anim.cls('pop', 0.05 + col * 0.024 + row * 0.01)}" x="${x}" y="${y}" width="12" height="12" rx="2.5" fill="${t.squares[d.level]}"/>`);
    if (d.date.slice(8) <= '07' && row === 0 && col - lastLabelCol >= 3) {
      lastLabelCol = col;
      out.push(`<text x="${x}" y="${gy - 12}" font-size="13" fill="${t.secondary}">${monthName(d.date)}</text>`);
    }
  });
  ['Mon', 'Wed', 'Fri'].forEach((w, k) => out.push(`<text x="36" y="${gy + (1 + 2 * k) * pitch + 10}" font-size="12" fill="${t.secondary}">${w}</text>`));
  const step = inView.length ? Math.min(0.15, 2.4 / inView.length) : 0;
  inView.forEach(([, i], k) => {
    const [x, y] = pos(i);
    out.push(`<rect class="${anim.cls('pop', 1.6 + k * step)}" x="${x + 0.6}" y="${y + 0.6}" width="10.8" height="10.8" rx="2.2" fill="${t.squares[4]}" stroke="${t.text}" stroke-width="1.2"/>`);
  });

  // Legend.
  const weeks = Math.ceil((days.length + offset) / 7);
  const ly = gy + 7 * pitch + 30;
  const lEnd = gx + weeks * pitch - 3;
  out.push(`<text x="${lEnd - 5 * pitch - 8}" y="${ly}" font-size="13" text-anchor="end" fill="${t.secondary}">Less</text>`);
  t.squares.forEach((c, k) => out.push(`<rect x="${lEnd - (5 - k) * pitch + 3}" y="${ly - 11}" width="12" height="12" rx="2.5" fill="${c}"/>`));
  out.push(`<text x="${lEnd + 8}" y="${ly}" font-size="13" fill="${t.secondary}">More</text>`);
  out.push(`<rect x="${gx}" y="${ly - 11}" width="12" height="12" rx="2.2" fill="${t.squares[4]}" stroke="${t.text}" stroke-width="1.2"/><text x="${gx + 20}" y="${ly}" font-size="13" fill="${t.secondary}">longest streak</text>`);

  const px = 950;
  const rowsInfo = [
    [fmtNum(s.total), 'total contributions', s.first ? `${fmtDate(s.first)} – today` : ''],
    [plural(s.current.len, 'day'), 'current streak', s.current.len ? fmtRange(s.current.start, s.current.end) : 'starts with the next commit'],
    [plural(s.longest.len, 'day'), 'longest streak', fmtRange(s.longest.start, s.longest.end)],
  ];
  rowsInfo.forEach(([num, label, dates], k) => {
    const y = 110 + k * 72;
    const nw = textWidth(num, 30);
    out.push(
      `<g class="${anim.cls('rise', 0.6 + k * 0.2)}"><rect x="${px - 20}" y="${y - 20}" width="8" height="8" rx="2" fill="${t.squares[2 + k]}"/><text x="${px}" y="${y}" font-size="30" font-weight="700" fill="${acc}">${esc(num)}</text><text x="${px + nw + 12}" y="${y}" font-size="17" fill="${t.text}">${label}</text><text x="${px}" y="${y + 26}" font-size="15" fill="${t.secondary}">${esc(dates)}</text></g>`,
    );
  });
  const label = `Contributions: ${s.total} total, current streak ${s.current.len} days, longest streak ${s.longest.len} days${data.sample ? ' (sample data)' : ''}`;
  return svgDoc({ w: W, h: H, t, anim, label, body: out.join('\n') });
}

// --- 7. projects ---------------------------------------------------------------------------------

async function projectsHeading(t) {
  const W = FULL;
  const H = 92;
  const anim = new Anim({ T: 10, clear: 8.6 });
  const out = [heading(36, 54, '~/projects', t, anim)];
  const text = `${config.projects.length} repositories · each card opens the repo`;
  const tx = W - 36;
  out.push(`<text class="${anim.cls('fade', 0.5)}" x="${tx}" y="53" font-size="16" text-anchor="end" fill="${t.secondary}">${esc(text)}</text>`);
  const sx = 220;
  const ex = tx - textWidth(text, 16) - 30;
  for (let i = 0, x = sx; x < ex; i++, x += 16) {
    const level = Math.max(0, 4 - Math.floor((i / ((ex - sx) / 16)) * 5));
    out.push(`<rect class="${anim.cls('pop', 0.15 + i * 0.03)}" x="${x}" y="42" width="12" height="12" rx="2.5" fill="${t.squares[level]}"/>`);
  }
  return svgDoc({ w: W, h: H, t, anim, label: 'Projects', body: out.join('\n') });
}

function wrap(text, max, lines) {
  const words = text.split(/\s+/);
  const out = [''];
  for (const w of words) {
    const cur = out[out.length - 1];
    if (!cur) out[out.length - 1] = w;
    else if ((cur + ' ' + w).length <= max) out[out.length - 1] = cur + ' ' + w;
    else out.push(w);
  }
  if (out.length > lines) {
    out.length = lines;
    out[lines - 1] = out[lines - 1].slice(0, max - 1).replace(/\s*\S*$/, '') + '…';
  }
  return out;
}

const ARROW = ['.####', '...##', '..#.#', '.#..#', '#....'];

async function project(t, mode, p, idx) {
  const W = HALF;
  const H = 210;
  const anim = new Anim({ T: 10, clear: 8.6 });
  const o = (idx % 2) * 0.15;
  const acc = accentText(t, mode);
  const out = [];
  [[0, 0, 4], [1, 0, 3], [0, 1, 2], [1, 1, 3]].forEach(([cx, cy, l], k) =>
    out.push(`<rect class="${anim.cls('pop', o + 0.1 + k * 0.06)}" x="${32 + cx * 11}" y="${34 + cy * 11}" width="9" height="9" rx="2" fill="${t.squares[l]}"/>`),
  );
  const name = p.name.length > 30 ? p.name.slice(0, 29) + '…' : p.name;
  out.push(`<text class="${anim.cls('rise', o + 0.3)}" x="66" y="53" font-size="24" font-weight="700" fill="${t.text}">${esc(name)}</text>`);
  ARROW.forEach((row, ry) =>
    [...row].forEach((c, rx) => c === '#' && out.push(`<rect class="${anim.cls('pop', o + 0.9 + (rx + 4 - ry) * 0.04)}" x="${W - 62 + rx * 6}" y="${32 + ry * 6}" width="5" height="5" rx="1" fill="${acc}"/>`)),
  );
  wrap(p.description, 52, 2).forEach((line, k) =>
    out.push(`<text class="${anim.cls('rise', o + 0.45 + k * 0.1)}" x="32" y="${96 + k * 26}" font-size="18" fill="${t.text}">${esc(line)}</text>`),
  );
  const by = 172;
  out.push(
    `<g class="${anim.cls('rise', o + 0.7)}"><rect x="32" y="${by - 13}" width="14" height="14" rx="3" fill="${acc}"/><text x="54" y="${by}" font-size="16" fill="${t.secondary}">${esc(p.language)}</text></g>`,
  );
  let tx = 54 + textWidth(p.language, 16) + 22;
  (p.tags ?? []).slice(0, 3).forEach((tag, k) => {
    const tw = textWidth(tag, 14) + 20;
    if (tx + tw > W - 32) return;
    out.push(
      `<g class="${anim.cls('pop', o + 0.8 + k * 0.1)}"><rect x="${r2(tx)}" y="${by - 18}" width="${r2(tw)}" height="26" rx="6" fill="${t.squares[0]}" stroke="${t.border}"/><text x="${r2(tx + 10)}" y="${by}" font-size="14" fill="${t.secondary}">${esc(tag)}</text></g>`,
    );
    tx += tw + 10;
  });
  return svgDoc({ w: W, h: H, t, anim, label: `${p.name}: ${p.description} (${p.language})`, body: out.join('\n') });
}

// --- 8. link buttons -----------------------------------------------------------------------------

async function linkButton(t, mode, l, idx) {
  const W = 300;
  const H = 84;
  const anim = new Anim({ T: 10, clear: 8.6 });
  const o = idx * 0.12;
  const acc = accentText(t, mode);
  const out = [`<g class="${anim.cls('pop', o + 0.15)}">${icon(l.icon, 26, 26, 32, t.text)}</g>`];
  out.push(`<text class="${anim.cls('rise', o + 0.3)}" x="76" y="51" font-size="22" font-weight="700" fill="${t.text}">${esc(l.label)}</text>`);
  ARROW.forEach((row, ry) =>
    [...row].forEach((c, rx) => c === '#' && out.push(`<rect class="${anim.cls('pop', o + 0.5 + (rx + 4 - ry) * 0.04)}" x="${W - 52 + rx * 5}" y="${30 + ry * 5}" width="4" height="4" rx="1" fill="${acc}"/>`)),
  );
  return svgDoc({ w: W, h: H, t, anim, label: l.label, body: out.join('\n') });
}

// --- 9. footer -----------------------------------------------------------------------------------

async function footer(t, mode) {
  const W = FULL;
  const H = 210;
  const anim = new Anim({ T: 12, clear: 10.3 });
  const acc = accentText(t, mode);
  const out = [];
  const cmd = 'git push origin main';
  const chars = [...cmd].map((c, i) => `<tspan class="${anim.cls('fade', 0.3 + i * 0.06)}">${esc(c)}</tspan>`).join('');
  out.push(`<text x="40" y="64" font-size="22" fill="${t.text}" xml:space="preserve"><tspan fill="${acc}" font-weight="700">$ </tspan>${chars}</text>`);
  const t0 = 0.3 + cmd.length * 0.06 + 0.2;
  out.push(`<text class="${anim.cls('fade', t0)}" x="40" y="110" font-size="17" fill="${t.secondary}">Writing objects:</text>`);
  const bx = 240;
  const n = 40;
  for (let i = 0; i < n; i++) {
    const x = bx + i * 20;
    out.push(`<rect x="${x}" y="95" width="16" height="16" rx="3" fill="${t.squares[0]}"/>`);
    const level = 1 + Math.min(3, Math.floor((i / n) * 4));
    out.push(`<rect class="${anim.cls('pop', t0 + 0.1 + i * 0.045)}" x="${x}" y="95" width="16" height="16" rx="3" fill="${t.squares[level]}"/>`);
  }
  const t1 = t0 + 0.1 + n * 0.045;
  out.push(`<text class="${anim.cls('fade', t1)}" x="${bx + n * 20 + 12}" y="110" font-size="17" fill="${t.secondary}">100%</text>`);
  out.push(`<text class="${anim.cls('rise', t1 + 0.3)}" x="40" y="158" font-size="22" font-weight="700" fill="${t.text}">Everything up-to-date</text>`);
  out.push(`<text x="${W - 40}" y="186" font-size="13" text-anchor="end" fill="${t.secondary}">made of squares · rendered from profile/config.json</text>`);
  return svgDoc({ w: W, h: H, t, anim, label: 'git push origin main: Everything up-to-date', body: out.join('\n') });
}

// --- write everything ----------------------------------------------------------------------------

const cardsDir = path.join(dir, 'cards');
await mkdir(cardsDir, { recursive: true });
for (const f of await readdir(cardsDir)) if (f.endsWith('.svg')) await rm(path.join(cardsDir, f));

const face = await faceGrid();
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const cards = [];
const add = (name, fn) => cards.push({ name, fn });
add('header', (t, m) => header(t, m, face));
add('about', about);
add('stack', stack);
add('stats', stats);
add('languages', languages);
add('streak', streak);
config.links.slice(0, 4).forEach((l, i) => add(`link-${slug(l.label)}`, (t, m) => linkButton(t, m, l, i)));
// Not in the README for now. To bring them back, re-add these and their lines in the README below:
// add('projects', projectsHeading);
// config.projects.slice(0, 4).forEach((p, i) => add(`project-${slug(p.name)}`, (t, m) => project(t, m, p, i)));
// add('footer', footer);

for (const c of cards)
  for (const mode of ['light', 'dark']) {
    const svg = await c.fn(config.theme[mode], mode);
    await writeFile(path.join(cardsDir, `${c.name}-${mode}.svg`), crlf(svg));
  }

// README -----------------------------------------------------------------------------------------

const s = streaks(data.history?.length ? data.history : data.calendar.days);
const groups = languageShares();
const sampleNote = data.sample ? ' (sample data)' : '';
const pic = (name, width, alt) =>
  `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg"><source media="(prefers-color-scheme: light)" srcset="profile/cards/${name}-light.svg"><img src="profile/cards/${name}-light.svg" width="${width}" alt="${esc(alt)}"></picture>`;
const link = (url, inner) => `<a href="${esc(url)}">${inner}</a>`;
// Link buttons share one row: 23% each for 4, 31% for 3, 47% for 2 or 1.
const links = config.links.slice(0, 4);
const linkWidth = `${Math.min(47, Math.floor(94 / Math.max(1, links.length)))}%`;

const readme = [
  `<!-- Generated by profile/render.mjs from profile/config.json. Edit the config, not this file. -->`,
  `<div align="center">`,
  '',
  pic('header', '100%', `${config.name}: ${config.role}, ${config.location}`),
  '',
  links
    .slice(0, 4)
    .map((l) => link(l.url, pic(`link-${slug(l.label)}`, linkWidth, l.label)))
    .join('\n'),
  '',
  pic('about', '100%', `About me as a git log: ${config.about.map((e) => `${e.message} (${e.date})`).join('; ')}`),
  pic('stack', '100%', `Stack: ${config.stack.map((x) => x.name).join(', ')}`),
  '',
  `${pic('stats', '49%', `Stats${sampleNote}: ${data.totals.commits} commits, ${data.totals.prs} pull requests, ${data.totals.issues} issues, ${data.totals.stars} stars, ${data.totals.repos} repositories`)}`,
  `${pic('languages', '49%', `Languages${sampleNote}: ${groups.map((g) => `${g.name} ${g.pct.toFixed(1)}%`).join(', ')}`)}`,
  '',
  pic('streak', '100%', `Contributions${sampleNote}: ${s.total} total, current streak ${s.current.len} days, longest streak ${s.longest.len} days`),
  `</div>`,
  '',
].join('\n');
await writeFile(path.join(root, 'README.md'), crlf(readme));

// Local preview: light and dark side by side at GitHub's README width (ignored by git).
const previewBlock = (mode) => {
  const img = (name, width) => `<img src="/profile/cards/${name}-${mode}.svg" style="width:${width}">`;
  return `<section class="${mode}"><h2>${mode}</h2><div class="readme">
${img('header', '100%')}
<div class="row">${links.map((l) => img(`link-${slug(l.label)}`, linkWidth)).join(' ')}</div>
${img('about', '100%')}${img('stack', '100%')}
<div class="row">${img('stats', '49%')} ${img('languages', '49%')}</div>
${img('streak', '100%')}</div></section>`;
};
await mkdir(path.join(dir, 'data'), { recursive: true });
await writeFile(
  path.join(dir, 'data', 'preview.html'),
  `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Profile cards preview</title><style>
body{margin:0;font:14px system-ui,sans-serif;display:flex;flex-wrap:wrap;gap:24px;justify-content:center;background:#888;padding:24px}
section{padding:24px 32px;border-radius:8px}section.light{background:#fff;color:#1f2328}section.dark{background:#0d1117;color:#e6edf3}
h2{margin:0 0 16px;font-size:14px;text-transform:uppercase;letter-spacing:.08em}
.readme{width:838px;text-align:center}.readme img{display:inline-block;vertical-align:top;max-width:100%}.row{margin:4px 0}
</style></head><body>${previewBlock('light')}${previewBlock('dark')}</body></html>`,
);

console.log(`render: ${cards.length * 2} cards written to profile/cards/${data.sample ? ' (sample data: no profile/data/github.json)' : ''}; README.md updated.`);
