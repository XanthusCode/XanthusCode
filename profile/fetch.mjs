// Reads public GitHub data for the configured user and saves it to profile/data/github.json.
// Needs GITHUB_TOKEN. Without one it prints a message and exits cleanly, and render.mjs
// falls back to sample data (marked "Sample data" on the cards).
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dir = path.dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(await readFile(path.join(dir, 'config.json'), 'utf8'));
const token = process.env.GITHUB_TOKEN;

if (!token) {
  console.log('fetch: GITHUB_TOKEN is not set, skipping. render.mjs will use sample data.');
  process.exit(0);
}

async function gql(query, variables) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'profile-cards',
    },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) throw new Error(`GraphQL HTTP ${res.status}: ${await res.text()}`);
  const json = await res.json();
  if (json.errors) throw new Error(`GraphQL: ${JSON.stringify(json.errors)}`);
  return json.data;
}

const login = config.username;

// 1. Profile, all-time PR/issue counts and the last year's calendar.
const base = await gql(
  `query($login: String!) {
    user(login: $login) {
      login name createdAt
      followers { totalCount }
      pullRequests { totalCount }
      issues { totalCount }
      contributionsCollection {
        contributionCalendar {
          totalContributions
          weeks { contributionDays { date contributionCount contributionLevel } }
        }
      }
    }
  }`,
  { login },
);
const user = base.user;
if (!user) throw new Error(`User ${login} not found`);

// 2. Owned public repositories (stars, language sizes), paginated.
const repos = [];
let after = null;
do {
  const page = await gql(
    `query($login: String!, $after: String) {
      user(login: $login) {
        repositories(first: 100, after: $after, ownerAffiliations: OWNER, privacy: PUBLIC) {
          totalCount
          pageInfo { hasNextPage endCursor }
          nodes {
            name isFork stargazerCount
            languages(first: 20, orderBy: { field: SIZE, direction: DESC }) {
              edges { size node { name color } }
            }
          }
        }
      }
    }`,
    { login, after },
  );
  const r = page.user.repositories;
  repos.push(...r.nodes);
  after = r.pageInfo.hasNextPage ? r.pageInfo.endCursor : null;
} while (after);

// 3. All-time commits and contribution days, one year at a time since the account was made.
const LEVEL = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };
const allDays = new Map();
let commits = 0;
const now = new Date();
for (let start = new Date(user.createdAt); start < now; ) {
  const end = new Date(Math.min(now.getTime(), start.getTime() + 365 * 864e5));
  const y = await gql(
    `query($login: String!, $from: DateTime!, $to: DateTime!) {
      user(login: $login) {
        contributionsCollection(from: $from, to: $to) {
          totalCommitContributions
          restrictedContributionsCount
          contributionCalendar { weeks { contributionDays { date contributionCount } } }
        }
      }
    }`,
    { login, from: start.toISOString(), to: end.toISOString() },
  );
  const c = y.user.contributionsCollection;
  commits += c.totalCommitContributions;
  for (const w of c.contributionCalendar.weeks)
    for (const d of w.contributionDays) allDays.set(d.date, d.contributionCount);
  start = end;
}

const languages = new Map();
for (const repo of repos) {
  if (repo.isFork) continue;
  for (const e of repo.languages.edges) {
    const cur = languages.get(e.node.name) ?? { name: e.node.name, color: e.node.color, size: 0 };
    cur.size += e.size;
    languages.set(e.node.name, cur);
  }
}

const cal = user.contributionsCollection.contributionCalendar;
const data = {
  fetchedAt: now.toISOString(),
  login: user.login,
  name: user.name,
  createdAt: user.createdAt,
  totals: {
    commits,
    prs: user.pullRequests.totalCount,
    issues: user.issues.totalCount,
    stars: repos.reduce((s, r) => s + r.stargazerCount, 0),
    repos: repos.length,
    followers: user.followers.totalCount,
  },
  calendar: {
    total: cal.totalContributions,
    days: cal.weeks.flatMap((w) =>
      w.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount, level: LEVEL[d.contributionLevel] ?? 0 })),
    ),
  },
  history: [...allDays].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, count]) => ({ date, count })),
  languages: [...languages.values()].sort((a, b) => b.size - a.size),
};

await mkdir(path.join(dir, 'data'), { recursive: true });
await writeFile(path.join(dir, 'data', 'github.json'), JSON.stringify(data, null, 2) + '\n');
console.log(
  `fetch: saved ${data.calendar.days.length} days, ${repos.length} repos, ${data.languages.length} languages, ${commits} commits.`,
);
