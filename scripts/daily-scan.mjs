#!/usr/bin/env node
// Scanner: finds trending repos on each desk, reads their README and issues,
// writes the stories and commits feed.json (see .github/workflows/daily-scan.yml).
// It runs every hour. Each run refreshes the day's rolling edition: stories already filed
// today can stay, new breakouts come in, and AI-written stories are reused so a model is
// asked about each repo once a day.
//
// Env:
//   GITHUB_TOKEN      required in Actions (provided automatically)
//   GEMINI_API_KEY    optional, AI-written stories with Gemini
//   OPENAI_API_KEY    optional, AI-written stories with OpenAI or a compatible API
//   OPENAI_BASE_URL   optional, for OpenAI-compatible providers
//   AI_MODEL          optional, model name override
//   MAX_STORIES       default from scripts/desks.json
//   DRY_RUN=1         print the plan, write nothing

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DESK_IDS, heuristicStory, buildPrompt, mergeAiDraft, assembleStory, momentum, daysBetween, starVelocity, lookalikeCheck, SITE,
} from '../assets/js/core.js';
import { fetchBundle, searchRepos, fetchOwner, fetchOwnerRepos } from '../assets/js/github.js';
import { huggingFace, showHN } from './beyond.mjs';
import { complete, PROVIDERS } from '../assets/js/llm.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = (p) => path.join(root, p);
const readJSON = (p, fallback) => { try { return JSON.parse(fs.readFileSync(file(p), 'utf8')); } catch { return fallback; } };
const writeJSON = (p, v) => fs.writeFileSync(file(p), JSON.stringify(v, null, p.endsWith('history.json') ? 1 : 2) + '\n');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const config = readJSON('scripts/desks.json');
const brands = readJSON('scripts/brands.json', {});
const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';
const MAX = Number(process.env.MAX_STORIES || config.maxStories || 10);
const DRY = process.env.DRY_RUN === '1';
const ai = process.env.GEMINI_API_KEY
  ? { provider: 'gemini', apiKey: process.env.GEMINI_API_KEY, model: process.env.AI_MODEL || PROVIDERS.gemini.defaultModel }
  : process.env.OPENAI_API_KEY
    ? { provider: 'openai', apiKey: process.env.OPENAI_API_KEY, model: process.env.AI_MODEL || PROVIDERS.openai.defaultModel, baseUrl: process.env.OPENAI_BASE_URL }
    : null;

const today = new Date();
const isoDay = (d) => d.toISOString().slice(0, 10);
// The edition's day follows India time, the reader's clock (midnight IST starts a new edition).
const editionDay = (d) => new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 10);
const TODAY = editionDay(today);
const daysAgo = (n) => isoDay(new Date(today.getTime() - n * 86400000));

const history = readJSON('data/history.json', {});
const covered = readJSON('data/covered.json', {});
const prevFeed = readJSON('feed.json', { edition: {}, stories: [] });

function lastSnapshot(repo) {
  const h = history[repo] || [];
  // newest snapshot at least ~20 hours old, so velocity spans about a day
  return [...h].reverse().find((s) => Date.now() - Date.parse(s.at) > 20 * 3600000) || null;
}

function velocity(r) {
  const prev = lastSnapshot(r.full_name);
  if (prev) {
    const d = Math.max(1, (Date.now() - Date.parse(prev.at)) / 86400000);
    return { perDay: (r.stargazers_count - prev.stars) / d, measured: true };
  }
  const age = Math.max(1, daysBetween(r.created_at));
  // Lifetime averages flatter old repos, so discount them until we have a real measurement.
  const perDay = r.stargazers_count / age;
  return { perDay: age > 90 ? perDay * 0.25 : perDay, measured: false };
}

async function search(q, retry = true) {
  try {
    const items = await searchRepos(q, { token, perPage: 15 });
    await sleep(token ? 3000 : 7000); // search API: 30/min with a token, 10/min without
    return items;
  } catch (e) {
    if (retry && (e.status === 403 || e.status === 429)) {
      log('rate limited, waiting a minute');
      await sleep(61000);
      return search(q, false);
    }
    log('search failed', q, e.message);
    return [];
  }
}

async function gather() {
  const pool = new Map();
  const radarPool = new Map();
  for (const desk of DESK_IDS) {
    const d = config.desks[desk];
    if (!d) continue;
    for (const topic of d.topics) {
      const breakouts = await search(`topic:${topic} created:>${daysAgo(config.breakoutDays || 45)} stars:>=${config.minStarsBreakout || 150} archived:false`);
      const movers = await search(`topic:${topic} pushed:>${daysAgo(3)} stars:>=${config.minStarsMover || 1500} archived:false`);
      const small = await search(`topic:${topic} created:>${daysAgo(30)} stars:25..499 archived:false`);
      for (const r of [...breakouts, ...movers]) {
        if (r.fork || r.archived) continue;
        const e = pool.get(r.full_name) || { repo: r, desks: new Set() };
        e.desks.add(desk);
        pool.set(r.full_name, e);
      }
      for (const r of small) if (!r.fork && !radarPool.has(r.full_name)) radarPool.set(r.full_name, { repo: r, desk });
    }
  }
  return { pool, radarPool };
}

// Editorial policy: skip repos whose name, description or topics match these words.
const excludeWords = (config.excludeKeywords || []).map((w) => w.toLowerCase());
function excluded(repo) {
  const hay = `${repo.full_name} ${repo.description || ''} ${(repo.topics || []).join(' ')}`.toLowerCase();
  return excludeWords.some((w) => hay.includes(w));
}

function pick(pool) {
  const blocked = new Set((config.exclude || []).map((s) => s.toLowerCase()));
  const scored = [...pool.values()]
    .filter(({ repo }) => !blocked.has(repo.full_name.toLowerCase()) && !excluded(repo))
    .filter(({ repo }) => repo.description && repo.description.length > 12)
    .map((e) => {
      const v = velocity(e.repo);
      const last = covered[e.repo.full_name];
      // Today's stories may stay on the rolling front page; earlier days' stories rest for a week.
      const recentlyCovered = last && last !== TODAY && daysBetween(last) < (config.coverCooldownDays || 7);
      return { ...e, v, score: recentlyCovered ? -1 : v.perDay };
    })
    .filter((e) => e.score > 0)
    .sort((a, b) => b.score - a.score);

  const perDesk = {};
  const chosen = [];
  // First pass: the best repo on each desk, so every desk gets a story.
  for (const desk of DESK_IDS) {
    const best = scored.find((e) => e.desks.has(desk) && !chosen.includes(e));
    if (best) { chosen.push(best); perDesk[desk] = (perDesk[desk] || 0) + 1; best.desk = desk; }
  }
  // Second pass: fill by momentum, max 3 per desk.
  for (const e of scored) {
    if (chosen.length >= MAX) break;
    if (chosen.includes(e)) continue;
    const desk = [...e.desks].sort((a, b) => (perDesk[a] || 0) - (perDesk[b] || 0))[0];
    if ((perDesk[desk] || 0) >= 3) continue;
    perDesk[desk] = (perDesk[desk] || 0) + 1;
    e.desk = desk;
    chosen.push(e);
  }
  return chosen.slice(0, MAX);
}

// An AI-written story filed earlier today is kept, with its numbers refreshed,
// so the model is asked about a repo at most once a day.
const filedToday = new Map((prevFeed.edition?.date === TODAY ? prevFeed.stories || [] : [])
  .filter((s) => s.method === 'ai' && s.scannedAt && editionDay(new Date(s.scannedAt)) === TODAY)
  .map((s) => [s.repo, s]));

function refreshed(story, repo) {
  const ageDays = daysBetween(repo.created_at) || 1;
  return {
    ...story,
    scorecard: { ...story.scorecard, velocity: starVelocity(repo.stargazers_count, ageDays, lastSnapshot(repo.full_name)), lastCommit: repo.pushed_at },
    stats: {
      ...story.stats,
      stars: repo.stargazers_count, forks: repo.forks_count, openIssues: repo.open_issues_count,
      pushedAt: repo.pushed_at, ageDays, pushedDays: daysBetween(repo.pushed_at),
    },
  };
}

async function write(entry) {
  const name = entry.repo.full_name;
  const earlier = filedToday.get(name);
  if (earlier) {
    log('keeping', name);
    return { ...refreshed(earlier, entry.repo), desk: entry.desk };
  }
  log('reading', name);
  const bundle = await fetchBundle(name, { token });
  await sleep(token ? 2500 : 7000);
  const fallback = { ...heuristicStory(bundle), desk: entry.desk };
  let draft = fallback;
  let model = null;
  if (ai) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const raw = await complete({ ...ai, prompt: buildPrompt(bundle) });
        draft = mergeAiDraft(raw, fallback, bundle.issues);
        model = draft.method === 'ai' ? ai.model : null;
        break;
      } catch (e) {
        log('AI failed', name, `attempt ${attempt}:`, e.message);
        await sleep(attempt * 15000);
      }
    }
    await sleep(ai.provider === 'gemini' ? 4500 : 1000);
  }
  const prev = lastSnapshot(name);
  return assembleStory(bundle, draft, { prev, source: 'daily-scan', model, now: today });
}

function radarItems(radarPool, takenRepos) {
  return [...radarPool.values()]
    .filter(({ repo }) => !takenRepos.has(repo.full_name) && repo.description && !excluded(repo))
    .map(({ repo, desk }) => {
      const age = Math.max(1, daysBetween(repo.created_at));
      return {
        repo: repo.full_name, url: repo.html_url, desk,
        line: repo.description.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 140),
        stars: repo.stargazers_count, perDay: Math.round(repo.stargazers_count / age),
        createdAt: repo.created_at, pushedAt: repo.pushed_at, license: repo.license?.spdx_id || null,
      };
    })
    .sort((a, b) => b.perDay - a.perDay)
    .slice(0, config.radarSize || 7);
}

function recordHistory(repos) {
  const at = today.toISOString();
  for (const r of repos) {
    const h = history[r.full_name] || [];
    // One snapshot every ~6 hours is enough for day-over-day velocity and keeps the file small.
    const last = h[h.length - 1];
    if (last && today.getTime() - Date.parse(last.at) < 5.5 * 3600000) continue;
    h.push({ at, stars: r.stargazers_count });
    history[r.full_name] = h.slice(-30);
  }
  // Forget repos not seen for 60 days.
  for (const [k, h] of Object.entries(history)) {
    if (!h.length || daysBetween(h[h.length - 1].at) > 60) delete history[k];
  }
}

/* ---------- past editions ---------- */
// editions/<day>.json keeps the latest copy of each day's edition (India time);
// editions/index.json lists them with each story's headline, for the archive and search.
function writeEditions(feed) {
  const dir = file('editions');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${feed.edition.date}.json`), JSON.stringify(feed) + '\n');
  const days = fs.readdirSync(dir).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().reverse();
  for (const old of days.slice(120)) fs.rmSync(path.join(dir, old));
  const index = days.slice(0, 120).map((f) => {
    const e = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    return {
      date: e.edition?.date || f.slice(0, 10),
      issueNo: e.edition?.issueNo ?? null,
      generatedAt: e.edition?.generatedAt || null,
      stories: (e.stories || []).map((s) => ({ id: s.id, headline: s.headline, repo: s.repo, desk: s.desk })),
    };
  });
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify({ editions: index }) + '\n');
}

async function main() {
  const freshMin = Number(process.env.SKIP_IF_FRESH_MIN || 0);
  const age = (Date.now() - Date.parse(prevFeed.edition?.generatedAt || 0)) / 60000;
  if (freshMin && age < freshMin) {
    log(`edition is ${Math.round(age)} minutes old; skipping this timed run`);
    return;
  }
  log(`scan start, AI: ${ai ? ai.provider + ' ' + ai.model : 'none (automatic drafts)'}, token: ${token ? 'yes' : 'no'}`);
  const { pool, radarPool } = await gather();
  log(`candidates ${pool.size}, radar pool ${radarPool.size}`);
  const chosen = pick(pool);
  log('picked', chosen.map((c) => `${c.repo.full_name} (${c.desk}, ${Math.round(c.v.perDay)}/day${c.v.measured ? '' : ' est.'})`).join(', '));
  // Owner lookups for the lookalike guard, cached per account.
  const owners = new Map();
  const ownerInfo = async (login) => {
    if (!owners.has(login)) {
      owners.set(login, (async () => {
        try { return { owner: await fetchOwner(login, { token }), ownerRepos: await fetchOwnerRepos(login, { token }) }; }
        catch (e) { log('owner lookup failed', login, e.message); return {}; }
      })());
    }
    return owners.get(login);
  };
  if (DRY) {
    for (const c of chosen) {
      const r = lookalikeCheck(c.repo, { ...(await ownerInfo(c.repo.full_name.split('/')[0])), brands });
      if (r) log('lookalike', c.repo.full_name, r.reasons.join('; '));
    }
    const [hf, hn] = await Promise.all([huggingFace(log), showHN(log)]);
    log(`beyond: ${hf.length} Hugging Face (${hf.slice(0, 3).map((x) => x.id).join(', ')}), ${hn.length} Show HN (${hn.slice(0, 3).map((x) => x.title).join(' | ')})`);
    return;
  }

  const stories = [];
  for (const entry of chosen) {
    try {
      stories.push(await write(entry));
    } catch (e) {
      log('skip', entry.repo.full_name, e.message);
    }
  }
  if (stories.length < Math.min(4, MAX)) {
    console.error(`Only ${stories.length} stories written. Keeping the current edition.`);
    process.exit(1);
  }
  stories.sort((a, b) => momentum(b) - momentum(a)).forEach((s, i) => { s.rank = i + 1; });

  const radar = radarItems(radarPool, new Set(stories.map((s) => s.repo)));

  // Lookalike guard: flag copycats of known products so readers see a warning.
  const repoOf = new Map([...pool.values(), ...radarPool.values()].map((e) => [e.repo.full_name, e.repo]));
  for (const item of [...stories, ...radar]) {
    const repo = repoOf.get(item.repo) || { full_name: item.repo, homepage: item.homepage, stargazers_count: item.stats?.stars ?? item.stars, forks_count: item.stats?.forks };
    const risk = lookalikeCheck(repo, { ...(await ownerInfo(item.repo.split('/')[0])), brands });
    if (risk) { item.risk = risk; log('lookalike', item.repo, risk.reasons.join('; ')); } else delete item.risk;
  }

  // Beyond GitHub: keep the last good lists if a source is down.
  const [hf, hn] = await Promise.all([huggingFace(log), showHN(log)]);
  const beyond = {
    huggingface: hf.length ? hf : prevFeed.beyond?.huggingface || [],
    showhn: hn.length ? hn : prevFeed.beyond?.showhn || [],
    fetchedAt: today.toISOString(),
  };
  log(`beyond: ${beyond.huggingface.length} Hugging Face, ${beyond.showhn.length} Show HN`);
  const aiCount = stories.filter((s) => s.method === 'ai').length;
  const feed = {
    edition: {
      date: TODAY,
      generatedAt: today.toISOString(),
      kind: 'scan',
      // One issue number per day; hourly runs update the same issue.
      issueNo: (prevFeed.edition?.issueNo || 0) + (prevFeed.edition?.date === TODAY ? 0 : 1),
      method: `Filed automatically by the ${SITE.name} scanner from GitHub search, READMEs and the most-reacted and most-discussed issues. ${aiCount ? `${aiCount} of ${stories.length} stories were written by ${ai.model} and checked against those sources; ` : ''}${aiCount < stories.length ? 'automatic drafts are assembled without AI. ' : ''}Star velocity is measured day over day where we have yesterday’s count.`,
    },
    stories,
    radar,
    beyond,
  };

  recordHistory([...pool.values()].map((e) => e.repo).concat([...radarPool.values()].map((e) => e.repo)));
  for (const s of stories) covered[s.repo] = TODAY;
  writeJSON('feed.json', feed);
  writeEditions(feed);
  writeJSON('data/history.json', history);
  writeJSON('data/covered.json', covered);
  log(`wrote ${stories.length} stories (${aiCount} AI), ${radar.length} radar`);
}

main().catch((e) => { console.error(e); process.exit(1); });
