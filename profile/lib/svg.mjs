// Shared SVG building blocks: escaping, the looping animation scheduler, font embedding and the card frame.
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import subsetFont from 'subset-font';

const require = createRequire(import.meta.url);

export const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// JetBrains Mono advances every glyph by 0.6em, so text width is exact.
export const textWidth = (s, size) => [...String(s)].length * size * 0.6;

export const r2 = (n) => Math.round(n * 100) / 100;

/*
 * Every card loops on one clock of T seconds. Each animated element gets an absolute schedule:
 * hidden until it appears at d, visible until it clears at c, hidden again until T, then it repeats.
 * Elements with the same (type, d, c) share one @keyframes rule. The element's own style is always
 * the finished state, so prefers-reduced-motion (which removes the animations) shows the finished card.
 */
const TYPES = {
  pop: { h: 'opacity:0;transform:scale(.2)', mid: 'opacity:1;transform:scale(1.18)', s: 'opacity:1;transform:scale(1)', dur: 0.34 },
  fade: { h: 'opacity:0', s: 'opacity:1', dur: 0.4 },
  rise: { h: 'opacity:0;transform:translateY(10px)', s: 'opacity:1;transform:translateY(0)', dur: 0.45 },
  drop: { h: 'opacity:0;transform:translateY(-80px)', mid: 'opacity:1;transform:translateY(3px)', s: 'opacity:1;transform:translateY(0)', dur: 0.42 },
  flip: { h: 'opacity:0;transform:scaleX(0)', mid: 'opacity:1;transform:scaleX(1.06)', s: 'opacity:1;transform:scaleX(1)', dur: 0.5 },
  grow: { h: 'transform:scaleY(0)', s: 'transform:scaleY(1)', dur: 0.4, origin: 'ot' },
  // Shown only while animating: hidden at rest (used for the random graph that gives way to the name).
  flash: { h: 'opacity:0', s: 'opacity:1', dur: 0.2, base: 'opacity:0' },
};

const Q = (t) => Math.round(t * 50) / 50;

export class Anim {
  constructor({ T = 12, clear } = {}) {
    this.T = T;
    this.clear = clear ?? T - 1.5;
    this.rules = new Map();
    this.custom = [];
  }

  // When an element appearing at d clears: in the same order it appeared, done before the loop restarts.
  clearFor(d) {
    return Math.min(this.clear + d * 0.15, this.T - 0.45);
  }

  cls(type, d, c) {
    const spec = TYPES[type];
    d = Q(Math.max(0, d));
    c = Q(c ?? this.clearFor(d));
    if (c < d + spec.dur + 0.05) c = Q(d + spec.dur + 0.05);
    const key = `${type}|${d}|${c}`;
    let rule = this.rules.get(key);
    if (!rule) {
      rule = { name: 'k' + this.rules.size.toString(36), type, d, c };
      this.rules.set(key, rule);
    }
    return `a ${rule.name}${spec.origin ? ' ' + spec.origin : ''}`;
  }

  p(t) {
    return `${r2(Math.min(Math.max(t / this.T, 0), 1) * 100)}%`;
  }

  // A hand-written keyframe rule; base is the element's resting style.
  addCustom(name, frames, base = '') {
    this.custom.push(`@keyframes ${name}{${frames}}.${name}{${base}animation:${name} ${this.T}s linear infinite}`);
    return `a ${name}`;
  }

  css() {
    const out = [];
    for (const { name, type, d, c } of this.rules.values()) {
      const s = TYPES[type];
      const end = Math.min(c + 0.3, this.T);
      const frames = [`0%,${this.p(d)}{${s.h}}`];
      if (s.mid) frames.push(`${this.p(d + s.dur * 0.7)}{${s.mid}}`);
      frames.push(`${this.p(d + s.dur)},${this.p(c)}{${s.s}}`);
      frames.push(`${this.p(end)},100%{${s.h}}`);
      out.push(`@keyframes ${name}{${frames.join('')}}.${name}{${s.base ? s.base + ';' : ''}animation:${name} ${this.T}s linear infinite}`);
    }
    return out.join('') + this.custom.join('');
  }
}

// --- fonts -----------------------------------------------------------------------------------

const fontFiles = {
  400: require.resolve('@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2'),
  700: require.resolve('@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2'),
};
const fontCache = new Map();

async function fontFace(weight, chars) {
  const key = `${weight}|${chars}`;
  if (!fontCache.has(key)) {
    const subset = await subsetFont(await readFile(fontFiles[weight]), chars, { targetFormat: 'woff2' });
    fontCache.set(
      key,
      `@font-face{font-family:'JBM';font-weight:${weight};src:url(data:font/woff2;base64,${subset.toString('base64')}) format('woff2')}`,
    );
  }
  return fontCache.get(key);
}

const decode = (s) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

// Every character that appears inside <text> elements, split by weight.
function usedChars(body) {
  const sets = { 400: new Set(), 700: new Set() };
  for (const m of body.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)) {
    const bold = /font-weight="700"/.test(m[1]);
    // tspans may switch weight on their own.
    for (const part of m[2].split(/(?=<tspan)/)) {
      const tsBold = /^<tspan[^>]*font-weight="700"/.test(part) || (bold && !/^<tspan[^>]*font-weight="400"/.test(part));
      for (const ch of decode(part.replace(/<[^>]+>/g, ''))) sets[tsBold ? 700 : 400].add(ch);
    }
  }
  return sets;
}

// --- card frame ------------------------------------------------------------------------------

export async function svgDoc({ w, h, t, label, body, anim, defs = '' }) {
  const sets = usedChars(body);
  const faces = [];
  for (const weight of [400, 700]) {
    if (sets[weight].size) faces.push(await fontFace(weight, [...sets[weight]].sort().join('')));
  }
  const css = [
    ...faces,
    `text{font-family:'JBM',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}`,
    `.a{transform-box:fill-box;transform-origin:50% 50%}.ot{transform-origin:50% 0}`,
    anim.css(),
    `@media (prefers-reduced-motion:reduce){.a{animation:none!important}}`,
  ].join('');
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}">`,
    `<title>${esc(label)}</title>`,
    `<style>${css}</style>`,
    defs ? `<defs>${defs}</defs>` : '',
    `<rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="14" fill="${t.background}" stroke="${t.border}"/>`,
    body,
    `</svg>`,
  ].join('\n');
}

// Section label: three squares rising in shade, then a path-like name.
export function heading(x, y, label, t, anim, d = 0.05) {
  const squares = [2, 3, 4]
    .map((s, i) => `<rect x="${x + i * 11}" y="${y - 11}" width="9" height="9" rx="2" fill="${t.squares[s]}"/>`)
    .join('');
  return `<g class="${anim.cls('fade', d)}">${squares}<text x="${x + 42}" y="${y - 1}" font-size="16" fill="${t.secondary}">${esc(label)}</text></g>`;
}

// Small "Sample data" label, top right, for cards drawn without fetched numbers.
export function sampleBadge(w, t, y = 22) {
  const label = 'Sample data';
  const bw = textWidth(label, 12) + 20;
  const x = w - 24 - bw;
  return `<g><rect x="${x}" y="${y}" width="${bw}" height="24" rx="6" fill="none" stroke="${t.secondary}" stroke-dasharray="3 3"/><text x="${x + 10}" y="${y + 16}" font-size="12" fill="${t.secondary}">${label}</text></g>`;
}
