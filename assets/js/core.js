// Shared editorial core. Pure functions, no DOM, so the browser (Scan drawer)
// and Node (scripts/daily-scan.mjs) build stories the same way.

export const SITE = {
  name: 'pullquote',
  tagline: 'The daily read on the open-source automation boom',
};

export const DESKS = [
  { id: 'all', label: 'All' },
  { id: 'agents', label: 'AI Agents' },
  { id: 'social', label: 'Social Automation' },
  { id: 'growth', label: 'Content & Growth Bots' },
  { id: 'local', label: 'Local AI' },
  { id: 'workflows', label: 'Workflows' },
  { id: 'devops', label: 'DevOps' },
  { id: 'release', label: 'Release Management' },
  { id: 'mobile', label: 'Mobile Apps' },
  { id: 'webapps', label: 'Web Apps' },
];
export const DESK_IDS = DESKS.filter((d) => d.id !== 'all').map((d) => d.id);
export const deskLabel = (id) => (DESKS.find((d) => d.id === id) || {}).label || 'Dispatch';

export const VERDICTS = ['Worth Installing', 'Watchlist', 'Hype Alert'];
export const SETUPS = ['5-Min Docker', 'Moderate', 'Dev-Only'];

const DAY = 86400000;

export function daysBetween(a, b = Date.now()) {
  const t = typeof a === 'string' ? Date.parse(a) : a;
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.round((b - t) / DAY));
}

export function formatCount(n) {
  if (n == null || !Number.isFinite(n)) return '—';
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(n >= 1e5 ? 0 : 1).replace(/\.0$/, '') + 'k';
  return String(n);
}

export function freshnessLabel(days) {
  if (days == null) return 'Unknown';
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  if (days < 730) return `${Math.round(days / 30)} months ago`;
  return `${Math.round(days / 365)} years ago`;
}

export function readingTime(story) {
  const words = [story.headline, story.subhead, story.hook, ...(story.dispatch || []),
    ...((story.fieldNotes?.praise || []).map((p) => p.text)),
    ...((story.fieldNotes?.friction || []).map((p) => p.text))]
    .filter(Boolean).join(' ').split(/\s+/).length;
  return Math.max(1, Math.round(words / 220));
}

export function slug(repo) {
  return String(repo).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function parseRepoInput(input) {
  const s = String(input || '').trim().replace(/\.git$/, '').replace(/\/+$/, '');
  const m = s.match(/(?:github\.com[/:])?([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)(?:[/?#].*)?$/);
  if (!m) return null;
  const owner = m[1];
  const name = m[2];
  if (!owner || !name || owner === 'github.com') return null;
  return `${owner}/${name}`;
}

/* ---------- desk guess ---------- */

const DESK_SIGNALS = {
  social: ['instagram', 'tiktok', 'twitter', 'x.com', 'threads', 'linkedin', 'facebook', 'mastodon', 'bluesky',
    'social media', 'social-media', 'scheduler', 'scheduling posts', 'reddit', 'telegram', 'whatsapp', 'wechat', 'xiaohongshu', 'douyin'],
  growth: ['short video', 'shorts', 'youtube', 'reels', 'content creation', 'content generation', 'seo', 'marketing',
    'video generat', 'faceless', 'newsletter', 'copywriting', 'growth'],
  local: ['local llm', 'local-llm', 'ollama', 'llama.cpp', 'gguf', 'on-device', 'offline', 'self-hosted llm', 'inference engine',
    'run models locally', 'mlx', 'vllm', 'local ai', 'quantiz'],
  workflows: ['workflow', 'zapier', 'n8n', 'automation platform', 'integrations', 'no-code', 'low-code', 'pipeline', 'durable execution', 'orchestrat'],
  devops: ['devops', 'kubernetes', 'k8s', 'terraform', 'helm', 'infrastructure as code', 'infrastructure-as-code', 'observability',
    'monitoring', 'gitops', 'ansible', 'ci/cd', 'platform engineering', 'opentelemetry'],
  release: ['release management', 'release automation', 'release notes', 'changelog', 'semantic-release', 'semantic version', 'semver',
    'versioning', 'continuous delivery', 'feature flag', 'canary', 'rollout'],
  mobile: ['android', 'ios', 'iphone', 'flutter', 'react native', 'react-native', 'kotlin multiplatform', 'swiftui', 'mobile app',
    'expo', 'apk', 'play store', 'app store'],
  webapps: ['web app', 'webapp', 'next.js', 'nextjs', 'sveltekit', 'svelte', 'nuxt', 'pwa', 'progressive web app', 'saas',
    'full-stack', 'fullstack', 'frontend', 'remix'],
  agents: ['agent', 'autonomous', 'browser automation', 'browser-use', 'scrap', 'crawl', 'mcp', 'computer use', 'multi-agent', 'playwright', 'puppeteer'],
};

export function guessDesk(text, topics = []) {
  const hay = (String(text || '') + ' ' + topics.join(' ')).toLowerCase();
  let best = 'agents';
  let bestScore = 0;
  for (const [desk, words] of Object.entries(DESK_SIGNALS)) {
    const score = words.reduce((s, w) => s + (hay.includes(w) ? 1 : 0), 0);
    if (score > bestScore) { best = desk; bestScore = score; }
  }
  return best;
}

/* ---------- README helpers ---------- */

export function cleanReadme(md, max = 6000) {
  if (!md) return '';
  return String(md)
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/&[a-z]+;/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
}

function firstProse(md) {
  const lines = cleanReadme(md, 8000).split('\n').map((l) => l.trim());
  for (const l of lines) {
    if (l.length < 60) continue;
    if (/^[#>|`\-*\d]/.test(l)) continue;
    if (/https?:\/\//.test(l)) continue;
    return l.replace(/\*\*/g, '');
  }
  return '';
}

export function detectSetup(readme = '') {
  const r = readme.toLowerCase();
  if (/docker (run|compose)|docker-compose|compose up/.test(r)) return '5-Min Docker';
  if (/pip install|npm i(nstall)? |npx |brew install|uv tool install|curl -fssl|go install|cargo install|winget/.test(r)) return 'Moderate';
  return 'Dev-Only';
}

/* ---------- issue themes (for Field Notes) ---------- */

const FRICTION_THEMES = [
  { id: 'ban', re: /\b(ban|banned|suspend|challenge|checkpoint|login_required|blocked|captcha|rate.?limit|shadowban|disabled account)\b/i, label: 'account and blocking risk' },
  { id: 'install', re: /\b(install|pip|npm|dependency|dependencies|build fails?|module not found|modulenotfound|import error|version conflict|wheel)\b/i, label: 'installation and dependency trouble' },
  { id: 'docker', re: /\b(docker|compose|helm|kubernetes|k8s|container)\b/i, label: 'container and deployment issues' },
  { id: 'auth', re: /\b(oauth|login|log in|sign.?in|token|auth|credential|password|sso)\b/i, label: 'sign-in and auth breakage' },
  { id: 'hang', re: /\b(hang|hangs|stuck|freez|timeout|time out|timed out|infinite|loop)\b/i, label: 'hangs and timeouts' },
  { id: 'crash', re: /\b(crash|error|exception|fails?|failed|broken|500|400|403|404|bug)\b/i, label: 'errors in everyday use' },
  { id: 'memory', re: /\b(memory|oom|leak|ram|vram|gpu)\b/i, label: 'memory and hardware limits' },
  { id: 'cost', re: /\b(cost|price|pricing|paid|key|quota|billing)\b/i, label: 'cost and API-key gates' },
];

export function themeOf(title) {
  for (const t of FRICTION_THEMES) if (t.re.test(title)) return t;
  return null;
}

const isRequest = (i) => /feat|feature|request|support|proposal|enhance|add /i.test(i.title + ' ' + (i.labels || []).join(' '));
const isBug = (i) => /\bbug\b|error|fail|broken|crash|stuck|hang|cannot|can't|unable|not work/i.test(i.title + ' ' + (i.labels || []).join(' '));

/** Turn GitHub issues into Field Notes items, citing each issue. Never invents quotes. */
export function heuristicFieldNotes(issues = []) {
  const praise = [];
  const friction = [];
  const sorted = [...issues].sort((a, b) => (b.reactions || 0) + (b.comments || 0) / 3 - ((a.reactions || 0) + (a.comments || 0) / 3));
  for (const i of sorted) {
    if (i.state === 'closed' && isRequest(i) && !isBug(i) && praise.length < 3) {
      praise.push({ text: `Shipped after community demand: “${trimTitle(i.title)}” drew ${i.reactions || 0} reactions before it closed.`, issue: i.number });
    } else if (isBug(i) && friction.length < 4) {
      const t = themeOf(i.title);
      friction.push({ text: `${t ? cap(t.label) + ': ' : ''}“${trimTitle(i.title)}” (${i.state}, ${i.comments || 0} comments).`, issue: i.number });
    }
  }
  if (!praise.length) {
    const asks = sorted.filter((i) => i.state === 'open' && isRequest(i)).slice(0, 2);
    for (const i of asks) praise.push({ text: `Users are invested enough to ask for more: “${trimTitle(i.title)}” (${i.reactions || 0} reactions).`, issue: i.number });
  }
  return { praise, friction };
}

function trimTitle(t) {
  const s = String(t).replace(/^\[[^\]]+\]:?\s*/g, '').replace(/\s+/g, ' ').trim();
  return s.length > 110 ? s.slice(0, 107).trimEnd() + '…' : s;
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/* ---------- scorecard ---------- */

export function scoreVerdict({ stars = 0, pushedDays = 0, ageDays = 1, archived = false, frictionCount = 0, banRisk = false }) {
  const perDay = stars / Math.max(ageDays, 1);
  if (archived || pushedDays > 240) return 'Hype Alert';
  if (perDay > 150 && pushedDays > 60) return 'Hype Alert';
  if (banRisk) return 'Watchlist';
  if (ageDays < 45 || stars < 800) return 'Watchlist';
  if (pushedDays <= 30 && frictionCount <= 3) return 'Worth Installing';
  return 'Watchlist';
}

export function starVelocity(stars, ageDays, prev) {
  if (prev && Number.isFinite(prev.stars) && prev.at) {
    const d = Math.max(1, daysBetween(prev.at));
    const delta = stars - prev.stars;
    return { perDay: Math.round(delta / d), basis: 'since last scan' };
  }
  return { perDay: Math.round(stars / Math.max(1, ageDays)), basis: 'average since launch' };
}

/* ---------- heuristic article (no AI key) ---------- */

export function heuristicStory(bundle) {
  const { repo, readme, issues } = bundle;
  const name = prettyName(repo.name);
  const desc = (repo.description || '').replace(/\s+/g, ' ').trim();
  const desk = guessDesk(`${desc} ${cleanReadme(readme, 3000)}`, repo.topics || []);
  const ageDays = daysBetween(repo.created_at) || 1;
  const pushedDays = daysBetween(repo.pushed_at);
  const notes = heuristicFieldNotes(issues);
  const banRisk = (issues || []).some((i) => themeOf(i.title)?.id === 'ban');
  const setup = detectSetup(readme);
  const verdict = scoreVerdict({ stars: repo.stargazers_count, pushedDays, ageDays, archived: repo.archived, frictionCount: notes.friction.length, banRisk });
  const lede = firstProse(readme) || desc;
  const themes = [...new Set((issues || []).map((i) => themeOf(i.title)?.label).filter(Boolean))].slice(0, 2);

  return {
    desk,
    headline: desc ? `${name}: ${stripEmoji(desc).replace(/\.$/, '')}` : `${name} is climbing GitHub. Here is what it does`,
    subhead: `${formatCount(repo.stargazers_count)} stars, ${repo.language || 'mixed-language'} code, last commit ${freshnessLabel(pushedDays).toLowerCase()}.`,
    hook: `${name} ${ageDays < 60 ? 'is new' : 'has been around ' + freshnessLabel(ageDays).replace(' ago', '')} and ${repo.stargazers_count > 10000 ? 'already counts' : 'counts'} ${formatCount(repo.stargazers_count)} stars. This draft was assembled from its README and issue tracker without an AI model.`,
    dispatch: [
      lede ? `In its own words: ${stripEmoji(lede).slice(0, 420)}` : `The project describes itself as “${desc}”.`,
      `Setup looks ${setup === '5-Min Docker' ? 'quick: the README offers a Docker route' : setup === 'Moderate' ? 'moderate: a package-manager install, then configuration' : 'developer-only: expect to read the code before it runs'}. It is ${repo.license?.spdx_id && repo.license.spdx_id !== 'NOASSERTION' ? 'licensed ' + repo.license.spdx_id : 'under a custom or unstated licence'}, with ${formatCount(repo.open_issues_count)} open issues and pull requests.`,
      themes.length ? `The issue tracker’s loudest threads are about ${themes.join(' and ')}. Read the Field Notes before you put it near anything that matters.` : `The issue tracker is quiet on recurring complaints, which is either good news or a small user base.`,
    ],
    fieldNotes: notes,
    verdict,
    setup,
    method: 'heuristic',
  };
}

export function prettyName(n) {
  const s = String(n || '');
  if (/[A-Z]/.test(s)) return s;
  return s.split(/[-_]/).map((p) => (p ? p[0].toUpperCase() + p.slice(1) : p)).join(' ');
}
const stripEmoji = (s) => String(s).replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '').replace(/\s+/g, ' ').trim();

/* ---------- AI prompt ---------- */

export function buildPrompt(bundle) {
  const { repo, readme, issues } = bundle;
  const facts = {
    repo: repo.full_name,
    description: repo.description,
    stars: repo.stargazers_count,
    forks: repo.forks_count,
    open_issues_and_prs: repo.open_issues_count,
    language: repo.language,
    license: repo.license?.spdx_id || null,
    created: repo.created_at,
    last_push: repo.pushed_at,
    topics: repo.topics || [],
    archived: !!repo.archived,
  };
  const issueLines = (issues || []).slice(0, 18).map((i) =>
    `#${i.number} [${i.state}] reactions=${i.reactions || 0} comments=${i.comments || 0} labels=${(i.labels || []).join(',') || '-'} :: ${i.title}`).join('\n');
  return `You are the editor of ${SITE.name}, an opinionated tech newsroom in the style of The Verge, Ars Technica and Stratechery. Write a crisp 60-second news story about one GitHub repository for readers who build with AI agents, social media automation, content bots, local AI, workflow automation, DevOps, release tooling, mobile apps and web apps.

Rules:
- Plain English. Explain what problem it solves, how it works, and how it compares with paid SaaS tools in the same space.
- Be honest and specific. Call out account-ban risk, setup pain and hype where the evidence supports it.
- Field Notes must come ONLY from the issues listed below. Paraphrase; never invent quotes, numbers or users. Cite each note with the issue number it comes from.
- Do not invent star counts, benchmarks, prices or features that are not in the facts or README.
- headline: journalistic, max 90 characters, never just "owner/repo".
- subhead: one sentence, max 160 characters.
- hook: exactly two sentences.
- dispatch: 2 or 3 paragraphs, 45 to 90 words each.
- desk: one of ${DESK_IDS.join(', ')}.
- verdict: one of ${VERDICTS.map((v) => `"${v}"`).join(', ')}.
- setup: one of ${SETUPS.map((v) => `"${v}"`).join(', ')}.

Return JSON only, with this shape:
{"headline":"","subhead":"","hook":"","dispatch":["",""],"desk":"","verdict":"","setup":"","tags":[""],"fieldNotes":{"praise":[{"text":"","issue":0}],"friction":[{"text":"","issue":0}]}}

FACTS:
${JSON.stringify(facts, null, 1)}

ISSUES (most reacted and most discussed):
${issueLines || '(none returned)'}

README (trimmed):
${cleanReadme(readme, 7000)}`;
}

/** Parse and validate model output. Anything off-spec falls back to the heuristic draft. */
export function mergeAiDraft(raw, fallback, issues = []) {
  let j;
  try {
    const text = String(raw).trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    j = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  } catch {
    return { ...fallback, method: 'heuristic', aiError: 'The AI answer was not valid JSON, so this is the automatic draft.' };
  }
  const known = new Set((issues || []).map((i) => i.number));
  const cleanNotes = (arr) => (Array.isArray(arr) ? arr : [])
    .filter((n) => n && typeof n.text === 'string' && n.text.trim())
    .slice(0, 4)
    .map((n) => ({ text: n.text.trim().slice(0, 300), issue: known.has(Number(n.issue)) ? Number(n.issue) : null }));
  const str = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
  const dispatch = Array.isArray(j.dispatch) ? j.dispatch.filter((p) => typeof p === 'string' && p.trim()).slice(0, 3).map((p) => p.trim()) : [];
  return {
    ...fallback,
    headline: str(j.headline, 120) || fallback.headline,
    subhead: str(j.subhead, 220) || fallback.subhead,
    hook: str(j.hook, 400) || fallback.hook,
    dispatch: dispatch.length >= 2 ? dispatch : fallback.dispatch,
    desk: DESK_IDS.includes(j.desk) ? j.desk : fallback.desk,
    verdict: VERDICTS.includes(j.verdict) ? j.verdict : fallback.verdict,
    setup: SETUPS.includes(j.setup) ? j.setup : fallback.setup,
    tags: Array.isArray(j.tags) ? j.tags.filter((t) => typeof t === 'string').slice(0, 5) : [],
    fieldNotes: {
      praise: cleanNotes(j.fieldNotes?.praise).length ? cleanNotes(j.fieldNotes?.praise) : fallback.fieldNotes.praise,
      friction: cleanNotes(j.fieldNotes?.friction).length ? cleanNotes(j.fieldNotes?.friction) : fallback.fieldNotes.friction,
    },
    method: 'ai',
  };
}

/* ---------- final story assembly ---------- */

export function assembleStory(bundle, draft, { prev = null, source = 'scan', model = null, now = new Date() } = {}) {
  const { repo, issues } = bundle;
  const ageDays = daysBetween(repo.created_at) || 1;
  const pushedDays = daysBetween(repo.pushed_at);
  const byNum = new Map((issues || []).map((i) => [i.number, i]));
  const link = (n) => {
    const i = byNum.get(n.issue);
    return i ? { ...n, url: i.url, state: i.state } : { text: n.text };
  };
  const story = {
    id: slug(repo.full_name),
    repo: repo.full_name,
    url: repo.html_url || `https://github.com/${repo.full_name}`,
    homepage: repo.homepage || null,
    desk: draft.desk,
    headline: draft.headline,
    subhead: draft.subhead,
    hook: draft.hook,
    dispatch: draft.dispatch,
    tags: draft.tags || [],
    fieldNotes: {
      praise: (draft.fieldNotes?.praise || []).map(link),
      friction: (draft.fieldNotes?.friction || []).map(link),
    },
    scorecard: {
      verdict: draft.verdict,
      setup: draft.setup,
      velocity: starVelocity(repo.stargazers_count, ageDays, prev),
      lastCommit: repo.pushed_at,
      license: repo.license?.spdx_id && repo.license.spdx_id !== 'NOASSERTION' ? repo.license.spdx_id : (repo.license ? 'Custom' : 'None stated'),
      language: repo.language || null,
    },
    stats: {
      stars: repo.stargazers_count,
      forks: repo.forks_count,
      openIssues: repo.open_issues_count,
      createdAt: repo.created_at,
      pushedAt: repo.pushed_at,
      ageDays,
      pushedDays,
    },
    method: draft.method,
    model,
    source,
    scannedAt: now.toISOString(),
  };
  story.readingTime = readingTime(story);
  return story;
}

/** Momentum score used to rank the front page. */
export function momentum(story) {
  const v = story.scorecard?.velocity?.perDay || 0;
  const fresh = story.stats?.pushedDays ?? 30;
  const verdictBoost = { 'Worth Installing': 1.15, Watchlist: 1, 'Hype Alert': 0.9 }[story.scorecard?.verdict] || 1;
  return (Math.log10(1 + Math.max(0, v)) * 3 + Math.log10(1 + (story.stats?.stars || 0))) * verdictBoost / (1 + fresh / 60);
}

export function techBrief(story) {
  const s = story.scorecard || {};
  return [
    story.headline,
    story.subhead,
    '',
    (story.dispatch || [])[0] || story.hook || '',
    '',
    `Verdict: ${s.verdict} · Setup: ${s.setup} · ${formatCount(story.stats?.stars)} stars · ${s.license || ''}`,
    `${story.repo}: ${story.url}`,
    `via ${SITE.name}`,
  ].join('\n');
}
