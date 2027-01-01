import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRepoInput, mergeAiDraft, heuristicStory, assembleStory, detectSetup, guessDesk } from '../assets/js/core.js';

const bundle = {
  repo: {
    full_name: 'acme/postbot', name: 'postbot', html_url: 'https://github.com/acme/postbot',
    description: 'Schedule Instagram and TikTok posts with AI captions', stargazers_count: 4200, forks_count: 300,
    open_issues_count: 40, language: 'TypeScript', license: { spdx_id: 'MIT' },
    created_at: '2026-06-01T00:00:00Z', pushed_at: new Date().toISOString(), topics: ['social-media-automation'],
  },
  readme: 'Postbot schedules posts across Instagram, TikTok and X with AI-written captions and analytics.\n\n```\ndocker compose up -d\n```',
  issues: [
    { number: 12, title: 'Instagram account got banned after bulk posting', state: 'open', reactions: 9, comments: 20, labels: ['bug'], url: 'https://github.com/acme/postbot/issues/12' },
    { number: 7, title: 'Feature request: LinkedIn support', state: 'closed', reactions: 14, comments: 3, labels: ['enhancement'], url: 'https://github.com/acme/postbot/issues/7' },
  ],
};

test('parseRepoInput handles links and short forms', () => {
  assert.equal(parseRepoInput('https://github.com/ollama/ollama'), 'ollama/ollama');
  assert.equal(parseRepoInput('github.com/n8n-io/n8n/tree/master/packages'), 'n8n-io/n8n');
  assert.equal(parseRepoInput('git@github.com:D4Vinci/Scrapling.git'), 'D4Vinci/Scrapling');
  assert.equal(parseRepoInput('ollama/ollama'), 'ollama/ollama');
  assert.equal(parseRepoInput('not a repo'), null);
});

test('heuristic story guesses desk, setup and cites real issues', () => {
  const d = heuristicStory(bundle);
  assert.equal(d.desk, 'social');
  assert.equal(d.setup, '5-Min Docker');
  assert.ok(d.headline.length > 10 && d.headline !== 'acme/postbot');
  assert.ok(d.fieldNotes.friction.some((n) => n.issue === 12));
  assert.equal(d.verdict, 'Watchlist'); // ban risk keeps it off "Worth Installing"
});

test('AI draft cannot cite issues it was not given, and bad enums fall back', () => {
  const fallback = heuristicStory(bundle);
  const raw = JSON.stringify({
    headline: 'Postbot wants to be your social media intern', subhead: 'A scheduler with AI captions.', hook: 'One. Two.',
    dispatch: ['Para one.', 'Para two.'], desk: 'social', verdict: 'Must Buy', setup: '5-Min Docker',
    fieldNotes: { praise: [{ text: 'LinkedIn shipped', issue: 7 }], friction: [{ text: 'Made-up issue', issue: 999 }] },
  });
  const d = mergeAiDraft('```json\n' + raw + '\n```', fallback, bundle.issues);
  assert.equal(d.method, 'ai');
  assert.equal(d.verdict, fallback.verdict);
  assert.equal(d.fieldNotes.praise[0].issue, 7);
  assert.equal(d.fieldNotes.friction[0].issue, null);
  const story = assembleStory(bundle, d);
  assert.equal(story.fieldNotes.praise[0].url, 'https://github.com/acme/postbot/issues/7');
  assert.equal(story.fieldNotes.friction[0].url, undefined);
});

test('invalid AI JSON falls back to the automatic draft', () => {
  const fallback = heuristicStory(bundle);
  const d = mergeAiDraft('sorry, I cannot', fallback, bundle.issues);
  assert.equal(d.method, 'heuristic');
  assert.equal(d.headline, fallback.headline);
});

test('setup and desk detection', () => {
  assert.equal(detectSetup('pip install foo'), 'Moderate');
  assert.equal(detectSetup('clone and build from source'), 'Dev-Only');
  assert.equal(guessDesk('Run GGUF models locally with Ollama'), 'local');
  assert.equal(guessDesk('Visual workflow automation like Zapier'), 'workflows');
  assert.equal(guessDesk('GitOps continuous deployment for Kubernetes with Helm'), 'devops');
  assert.equal(guessDesk('Automates changelog and release notes with semantic versioning'), 'release');
  assert.equal(guessDesk('A Flutter app for Android and iOS'), 'mobile');
  assert.equal(guessDesk('Next.js SaaS starter with a full-stack dashboard'), 'webapps');
});

test('howToUse picks setup commands, requirements and deploy buttons from the README', async () => {
  const { howToUse } = await import('../assets/js/core.js');
  const fs = await import('node:fs');
  const repo = { html_url: 'https://github.com/a/b', default_branch: 'main', homepage: '' };
  const h = howToUse(fs.readFileSync(new URL('./fixtures/readme-setup.md', import.meta.url), 'utf8'), repo);
  assert.deepEqual(h.steps.map((s) => s.label), ['Clone the repo', 'Install dependencies', 'Run it with Docker']);
  assert.equal(h.steps[0].code, 'git clone https://github.com/a/b\ncd b');
  assert.ok(!h.steps.some((s) => s.code.includes('cache clean')), 'troubleshooting commands are left out');
  assert.ok(!h.steps.some((s) => s.code.includes('"not"')), 'non-shell blocks are left out');
  assert.deepEqual(h.needs, ['Node.js 20 or newer', 'A Postgres database']);
  assert.deepEqual(h.deploy.map((d) => d.name), ['Vercel', 'Render']);
  assert.equal(h.guides[0].url, 'https://github.com/a/b/blob/main/docs/deploy.md');
  assert.deepEqual(h.runsWith, ['Docker', 'Node.js']);

  const mp = howToUse(fs.readFileSync(new URL('./fixtures/readme.md', import.meta.url), 'utf8'), repo);
  assert.equal(mp.steps[0].code, 'ollama serve\nollama pull llama3.1:8b');
  assert.ok(!mp.steps.some((s) => s.code.includes('playsound')), 'FAQ fixes are left out');
  assert.equal(howToUse('# Nothing here\n\nJust words.', repo), null);
});

test('lookalikeCheck flags copies of known products but not the real makers', async () => {
  const { lookalikeCheck } = await import('../assets/js/core.js');
  const fs = await import('node:fs');
  const brands = JSON.parse(fs.readFileSync(new URL('../scripts/brands.json', import.meta.url), 'utf8'));
  const now = new Date('2027-01-01T00:00:00Z');
  const young = { login: 'newacct', created_at: '2026-12-20T00:00:00Z' };
  const old = { login: 'oldacct', created_at: '2019-01-01T00:00:00Z' };
  const burst = Array.from({ length: 6 }, (_, i) => ({ created_at: `2026-12-2${i}T00:00:00Z` }));
  const copy = { full_name: 'newacct/redgate-sql-toolbelt-free', name: 'redgate-sql-toolbelt-free', description: 'Redgate SQL Toolbelt full version', homepage: 'https://newacct.github.io/redgate-sql-toolbelt-free', stargazers_count: 900, forks_count: 2 };
  const r = lookalikeCheck(copy, { owner: young, ownerRepos: burst, brands, now });
  assert.equal(r.level, 'lookalike');
  assert.ok(r.score >= 3 && r.reasons.length >= 2);
  const real = { full_name: 'langfuse/langfuse-python', name: 'langfuse-python', description: 'Langfuse Python SDK', homepage: 'https://langfuse.com', stargazers_count: 800, forks_count: 200 };
  assert.equal(lookalikeCheck(real, { owner: { login: 'langfuse', created_at: '2023-01-01T00:00:00Z' }, ownerRepos: [], brands, now }), null);
  const plain = { full_name: 'oldacct/paperclip', name: 'paperclip', description: 'Orchestrate agents', homepage: '', stargazers_count: 5000, forks_count: 600 };
  assert.equal(lookalikeCheck(plain, { owner: old, ownerRepos: [], brands, now }), null);
  const fresh = { full_name: 'newacct/stickman', name: 'stickman', description: 'Video director', homepage: 'https://newacct.github.io/stickman', stargazers_count: 400, forks_count: 30 };
  assert.equal(lookalikeCheck(fresh, { owner: young, ownerRepos: burst, brands, now }), null, 'a new account alone is not a lookalike');
});

test('automatic headlines leave out links from the description', () => {
  const b = (d) => ({ repo: { name: 'rea', full_name: 'm/rea', description: d, stargazers_count: 10, created_at: '2026-01-01', pushed_at: '2026-12-01' }, readme: '', issues: [] });
  assert.equal(heuristicStory(b('Rea: Reverse engineer anything. Discord: https://discord.gg/x')).headline, 'Rea: Reverse engineer anything');
  assert.equal(heuristicStory(b('A fast tool (see www.x.com/docs)')).headline, 'Rea: A fast tool');
});
