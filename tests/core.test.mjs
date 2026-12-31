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
