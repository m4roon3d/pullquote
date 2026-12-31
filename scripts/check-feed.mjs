#!/usr/bin/env node
// Validates feed.json before it is published. Exits non-zero on problems.
import fs from 'node:fs';
import { DESK_IDS, VERDICTS, SETUPS } from '../assets/js/core.js';

const feed = JSON.parse(fs.readFileSync(new URL('../feed.json', import.meta.url), 'utf8'));
const errors = [];
const need = (cond, msg) => { if (!cond) errors.push(msg); };

need(feed.edition && /^\d{4}-\d{2}-\d{2}$/.test(feed.edition.date || ''), 'edition.date must be YYYY-MM-DD');
need(Array.isArray(feed.stories) && feed.stories.length >= 1, 'stories must be a non-empty array');
const ids = new Set();
for (const s of feed.stories || []) {
  const where = s.repo || '(unknown repo)';
  need(s.id && !ids.has(s.id), `${where}: id missing or duplicated`);
  ids.add(s.id);
  need(/^[\w.-]+\/[\w.-]+$/.test(s.repo || ''), `${where}: repo must be owner/name`);
  need(DESK_IDS.includes(s.desk), `${where}: unknown desk ${s.desk}`);
  need(typeof s.headline === 'string' && s.headline.length > 10 && s.headline !== s.repo, `${where}: headline missing or just the repo name`);
  need(typeof s.subhead === 'string' && s.subhead.length > 10, `${where}: subhead missing`);
  need(Array.isArray(s.dispatch) && s.dispatch.length >= 2, `${where}: dispatch needs 2+ paragraphs`);
  need(VERDICTS.includes(s.scorecard?.verdict), `${where}: bad verdict`);
  need(SETUPS.includes(s.scorecard?.setup), `${where}: bad setup`);
  need(Number.isFinite(s.stats?.stars), `${where}: stars missing`);
  for (const n of [...(s.fieldNotes?.praise || []), ...(s.fieldNotes?.friction || [])]) {
    need(typeof n.text === 'string' && n.text.length > 5, `${where}: empty field note`);
    if (n.url) need(n.url.startsWith(`https://github.com/${s.repo}/issues/`), `${where}: field note links outside its repo: ${n.url}`);
  }
}
for (const r of feed.radar || []) need(r.stars < 500, `radar ${r.repo}: ${r.stars} stars is not under 500`);

if (errors.length) {
  console.error(`feed.json has ${errors.length} problem(s):\n- ` + errors.join('\n- '));
  process.exit(1);
}
console.log(`feed.json OK: ${feed.stories.length} stories, ${(feed.radar || []).length} radar items, edition ${feed.edition.date}`);
