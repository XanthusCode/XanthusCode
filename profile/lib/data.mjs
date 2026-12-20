// Loads fetched GitHub data, or deterministic sample data (flagged sample: true) when none was fetched.
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export function rng(seed) {
  let h = 2166136261;
  for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DAY = 864e5;
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const ms = (date) => Date.parse(date + 'T00:00:00Z');

export async function loadData(config, dir) {
  try {
    const data = JSON.parse(await readFile(path.join(dir, 'data', 'github.json'), 'utf8'));
    return { ...data, sample: false };
  } catch {
    return sampleData(config);
  }
}

function sampleData(config) {
  const rand = rng(config.username + ':sample');
  const today = ms(iso(Date.now()));
  let start = today - 364 * DAY;
  start -= new Date(start).getUTCDay() * DAY; // calendar weeks start on Sunday
  const days = [];
  for (let t = start; t <= today; t += DAY) {
    const weekend = [0, 6].includes(new Date(t).getUTCDay());
    const r = rand();
    const count = r < (weekend ? 0.6 : 0.35) ? 0 : 1 + Math.floor(rand() ** 2 * 11);
    days.push({ date: iso(t), count });
  }
  // A visible run so the streak animation has something to light up.
  const runStart = days.length - 70;
  for (let i = runStart; i < runStart + 16; i++) days[i].count ||= 1 + Math.floor(rand() * 4);
  const nonzero = days.map((d) => d.count).filter(Boolean).sort((a, b) => a - b);
  const q = (f) => nonzero[Math.floor(f * (nonzero.length - 1))];
  const [q1, q2, q3] = [q(0.25), q(0.5), q(0.75)];
  for (const d of days) d.level = d.count === 0 ? 0 : d.count <= q1 ? 1 : d.count <= q2 ? 2 : d.count <= q3 ? 3 : 4;
  const total = days.reduce((s, d) => s + d.count, 0);
  return {
    sample: true,
    login: config.username,
    totals: { commits: Math.round(total * 0.8), prs: 18, issues: 7, stars: 9, repos: 25, followers: 11 },
    calendar: { total, days },
    history: days.map(({ date, count }) => ({ date, count })),
    languages: [
      { name: 'Java', size: 410000 },
      { name: 'JavaScript', size: 260000 },
      { name: 'Vue', size: 120000 },
      { name: 'CSS', size: 90000 },
      { name: 'HTML', size: 70000 },
      { name: 'Python', size: 30000 },
    ],
  };
}

// Fill gaps so every calendar day is present, oldest first.
function contiguous(days) {
  if (!days.length) return [];
  const map = new Map(days.map((d) => [d.date, d.count]));
  const out = [];
  for (let t = ms(days[0].date); t <= ms(days[days.length - 1].date); t += DAY) out.push({ date: iso(t), count: map.get(iso(t)) ?? 0 });
  return out;
}

export function streaks(history) {
  const days = contiguous([...history].sort((a, b) => (a.date < b.date ? -1 : 1)));
  let longest = { len: 0, start: null, end: null };
  let run = null;
  for (const d of days) {
    if (d.count > 0) {
      run = run ? { ...run, end: d.date, len: run.len + 1 } : { start: d.date, end: d.date, len: 1 };
      if (run.len > longest.len) longest = run;
    } else run = null;
  }
  // Today may have no contributions yet; that doesn't break the current streak.
  let i = days.length - 1;
  if (i >= 0 && days[i].count === 0) i--;
  const current = { len: 0, start: null, end: null };
  for (; i >= 0 && days[i].count > 0; i--) {
    current.len++;
    current.start = days[i].date;
    current.end ??= days[i].date;
  }
  const total = days.reduce((s, d) => s + d.count, 0);
  return { current, longest, total, first: days[0]?.date ?? null };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function fmtDate(date, withYear = true) {
  const d = new Date(ms(date));
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}${withYear ? ', ' + d.getUTCFullYear() : ''}`;
}
export function fmtRange(a, b) {
  if (!a) return 'no streak yet';
  if (a === b) return fmtDate(a);
  const sameYear = a.slice(0, 4) === b.slice(0, 4);
  return `${fmtDate(a, !sameYear)} – ${fmtDate(b)}`;
}
export const monthName = (date) => MONTHS[new Date(ms(date)).getUTCMonth()];
