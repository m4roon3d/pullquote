// GitHub REST helpers. Work in the browser and in Node 20+ (global fetch).

const API = 'https://api.github.com';

export class GitHubError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

function headers(token, accept = 'application/vnd.github+json') {
  const h = { Accept: accept, 'X-GitHub-Api-Version': '2022-11-28' };
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

async function gh(path, { token, accept, signal } = {}) {
  const res = await fetch(API + path, { headers: headers(token, accept), signal });
  if (!res.ok) {
    let msg = `GitHub answered ${res.status}`;
    if (res.status === 404) msg = 'That repository was not found, or it is private.';
    else if (res.status === 403 || res.status === 429) {
      const reset = Number(res.headers.get('x-ratelimit-reset'));
      const when = reset ? new Date(reset * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'later';
      msg = `GitHub’s rate limit was reached. Add a GitHub token in settings, or try again after ${when}.`;
    }
    throw new GitHubError(msg, res.status);
  }
  return accept && accept.includes('raw') ? res.text() : res.json();
}

const slimIssue = (i) => ({
  number: i.number,
  title: i.title,
  state: i.state,
  reactions: i.reactions?.total_count || 0,
  comments: i.comments || 0,
  labels: (i.labels || []).map((l) => (typeof l === 'string' ? l : l.name)).filter(Boolean),
  url: i.html_url,
  createdAt: i.created_at,
});

export async function fetchRepo(full, opts = {}) {
  return gh(`/repos/${full}`, opts);
}

export async function fetchReadme(full, opts = {}) {
  try {
    return await gh(`/repos/${full}/readme`, { ...opts, accept: 'application/vnd.github.raw+json' });
  } catch (e) {
    if (e.status === 404) return '';
    throw e;
  }
}

/** Most-reacted issues (open and closed) plus the busiest open threads. */
export async function fetchIssues(full, opts = {}) {
  const q = encodeURIComponent(`repo:${full} is:issue`);
  const qOpen = encodeURIComponent(`repo:${full} is:issue is:open`);
  const [top, busy] = await Promise.all([
    gh(`/search/issues?q=${q}&sort=reactions&order=desc&per_page=12`, opts).catch(() => ({ items: [] })),
    gh(`/search/issues?q=${qOpen}&sort=comments&order=desc&per_page=8`, opts).catch(() => ({ items: [] })),
  ]);
  const seen = new Map();
  for (const i of [...(top.items || []), ...(busy.items || [])]) if (!seen.has(i.number)) seen.set(i.number, slimIssue(i));
  return [...seen.values()];
}

export async function fetchBundle(full, opts = {}) {
  const repo = await fetchRepo(full, opts);
  const [readme, issues] = await Promise.all([
    fetchReadme(repo.full_name, opts).catch(() => ''),
    fetchIssues(repo.full_name, opts).catch(() => []),
  ]);
  return { repo, readme, issues };
}

export async function searchRepos(query, { perPage = 20, ...opts } = {}) {
  const res = await gh(`/search/repositories?q=${encodeURIComponent(query)}&sort=stars&order=desc&per_page=${perPage}`, opts);
  return res.items || [];
}

/** The account that owns a repository: age, public repo count. */
export async function fetchOwner(login, opts = {}) {
  return gh(`/users/${encodeURIComponent(login)}`, opts);
}

/** The owner's newest public repositories, to spot accounts that churn out copies. */
export async function fetchOwnerRepos(login, opts = {}) {
  return gh(`/users/${encodeURIComponent(login)}/repos?sort=created&direction=desc&per_page=30`, opts);
}

/** Latest published release, or null when the project has none. */
export async function fetchLatestRelease(full, opts = {}) {
  try {
    const r = await gh(`/repos/${full}/releases/latest`, opts);
    return { tag: r.tag_name, name: r.name || r.tag_name, url: r.html_url, publishedAt: r.published_at };
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}
