import {
  SITE, DESKS, VERDICTS, SETUPS, deskLabel, formatCount, freshnessLabel, daysBetween,
  parseRepoInput, heuristicStory, buildPrompt, mergeAiDraft, assembleStory, techBrief, momentum,
} from './core.js';
import { fetchBundle, fetchRepo, fetchLatestRelease } from './github.js';
import { complete, PROVIDERS } from './llm.js';
import { store } from './store.js';
import { loadFeed, onResume, isNative, canAlert, allowNotifications, syncBackground, checkInBackgroundNow, fetchData } from './native.js';
import { enablePullToRefresh } from './pull.js';

/* ---------- helpers ---------- */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = (u) => (/^https:\/\//i.test(String(u || '')) ? u : null);
const verdictClass = (v) => ({ 'Worth Installing': 'v-worth', Watchlist: 'v-watch', 'Hype Alert': 'v-hype' }[v] || 'plain');
const badge = (v) => `<span class="badge ${verdictClass(v)}">${esc(v)}</span>`;
const riskBadge = (x) => (x?.risk ? '<span class="badge v-risk" title="Named after a known product but not from its makers">Possible lookalike</span>' : '');
const isTyping = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;

const ICON = {
  bookmark: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 3.5h11v17l-5.5-4-5.5 4z"/></svg>',
  copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5v-3a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3"/></svg>',
  gh: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 19c-4.3 1.4-4.3-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12.3 12.3 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21"/></svg>',
  up: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10v11M7 10l4-7a2 2 0 0 1 2 2v4h5.5a2 2 0 0 1 2 2.3l-1.2 7.5a2 2 0 0 1-2 1.7H7"/><path d="M3 10h4v11H3z"/></svg>',
  warn: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17.2v.1"/></svg>',
  x: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  terminal: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="m7 9.5 3 2.5-3 2.5M12.5 15H17"/></svg>',
  rocket: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 15c-1.5 1.5-2 5-2 5s3.5-.5 5-2M9 11a13 13 0 0 1 11-8 13 13 0 0 1-8 11l-3 1-1-1z"/><circle cx="15" cy="9" r="1.5"/></svg>',
  eye: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/></svg>',
  tag: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 12.5V4.5a1 1 0 0 1 1-1h8l8 8-9 9z"/><circle cx="8.5" cy="8.5" r="1.3"/></svg>',
  book: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5zM4 20.5A2.5 2.5 0 0 0 6.5 23H20"/></svg>',
};

/* ---------- state ---------- */
const state = {
  feed: null,
  desk: 'all',
  verdicts: new Set(),
  setups: new Set(),
  order: [], // ids of stories in visible order, for j/k
  current: null,
};

const allStories = () => [...(state.feed?.stories || []), ...store.scans()];
const byId = (id) => allStories().find((s) => s.id === id);

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('show'), 2200);
}

/* ---------- boot ---------- */
async function boot() {
  wireChrome();
  await refreshFeed({ source: 'boot' });
  updateSavedCount();
  route();
  const auto = () => refreshFeed({ source: 'auto' });
  onResume(auto);
  window.addEventListener('online', auto);
  // Check for a newer edition every 5 minutes while the page is on screen, and on return.
  setInterval(() => { if (document.visibilityState === 'visible') auto(); }, 5 * 60 * 1000);
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') hiddenAt = Date.now();
    else if (hiddenAt && Date.now() - hiddenAt > 2 * 60 * 1000) auto();
  });
  enablePullToRefresh(() => refreshFeed({ source: 'pull' }));
  updateWatchCount();
  if (isNative) pushBackgroundPrefs();
}

const stamp = (f) => String(f?.edition?.generatedAt || f?.edition?.date || '');

/**
 * Loads the newest edition. source: 'boot' (first load), 'auto' (timer, resume, back online)
 * or 'pull' (pull down / refresh button). An automatic update that arrives while the reader
 * is scrolled down or has a story open waits behind the "new stories" button instead of
 * reshuffling the page under them.
 */
async function refreshFeed({ source = 'auto' } = {}) {
  if (refreshFeed.running) return refreshFeed.running;
  refreshFeed.running = (async () => {
    let res;
    try {
      res = await loadFeed();
    } catch {
      if (source === 'pull') toast('Couldn’t reach the edition. Check your connection.');
      if (state.feed?.stories?.length) return;
      applyFeed({ edition: {}, stories: [], radar: [] });
      showNotice('Today’s edition could not be loaded. Your scans and reading list still work.');
      return;
    }
    const { feed, offline } = res;
    if (state.archive && source !== 'pull') { state.today = feed; return; }
    clearTimeout(refreshFeed.retry);
    if (offline) {
      // Try the live edition again shortly, and as soon as the phone is back online.
      refreshFeed.retry = setTimeout(() => refreshFeed({ source: 'auto' }), 20000);
      const d = feed.edition?.date ? new Date(feed.edition.date + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric' }) : 'an earlier day';
      showNotice(`You’re offline, so this is the edition from ${d}. Your scans and reading list still work.`);
      if (source === 'pull') toast('You’re offline');
    } else $('#notice').hidden = true;

    if (state.archive) {
      // Reading a past edition: a pull takes the reader back to today.
      state.archive = null;
      state.today = null;
      applyFeed(feed);
      toast('Back to today’s edition');
      return;
    }
    const current = state.pending || state.feed;
    if (current?.stories?.length && stamp(current) === stamp(feed)) {
      if (source === 'pull' && !offline) toast('You’re up to date');
      return;
    }
    const first = !state.feed?.stories?.length;
    const oldIds = new Set((state.feed?.stories || []).map((s) => s.id));
    const added = (feed.stories || []).filter((s) => !oldIds.has(s.id)).length;
    const busy = document.querySelector('dialog[open]') || window.scrollY > 240;
    if (!first && source === 'auto' && busy) {
      state.pending = feed;
      showNewPill(added);
      return;
    }
    applyFeed(feed);
    if (!first) toast(added ? `${added} new ${added === 1 ? 'story' : 'stories'}` : 'Edition updated');
  })();
  try { return await refreshFeed.running; } finally { refreshFeed.running = null; }
}

function applyFeed(feed) {
  state.feed = feed;
  state.pending = null;
  hideNewPill();
  state.feed.stories = (state.feed.stories || []).slice().sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || momentum(b) - momentum(a));
  renderEdition();
  renderAll();
}

function showNewPill(added) {
  const b = $('#new-pill');
  b.querySelector('span').textContent = added ? `${added} new ${added === 1 ? 'story' : 'stories'}` : 'Edition updated';
  b.hidden = false;
}
function hideNewPill() { $('#new-pill').hidden = true; }

function showNotice(msg, html = false) {
  const n = $('#notice');
  if (html) n.innerHTML = msg; else n.textContent = msg;
  n.hidden = false;
}
function hideNotice() { $('#notice').hidden = true; }

function renderEdition() {
  const e = state.feed.edition || {};
  const d = e.date ? new Date(e.date + 'T12:00:00') : new Date();
  const long = d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  const short = d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const label = $('#edition-label');
  // Hourly scans refresh the day's edition, so show when it was last updated.
  const gen0 = e.generatedAt && e.kind === 'scan' ? new Date(e.generatedAt) : null;
  const at = gen0 ? gen0.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : '';
  const shortDay = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const fit = () => {
    label.textContent = matchMedia('(max-width: 560px)').matches
      ? (at ? `${shortDay} · ${at}` : short)
      : `Daily Edition · ${long}${at ? ` · Updated ${at}` : ''}`;
  };
  fit();
  if (renderEdition.fit) matchMedia('(max-width: 560px)').removeEventListener('change', renderEdition.fit);
  renderEdition.fit = fit;
  matchMedia('(max-width: 560px)').addEventListener('change', fit);
  if (e.method) $('#method-text').textContent = e.method;
  const gen = e.generatedAt ? new Date(e.generatedAt) : null;
  $('#foot-meta').textContent = [
    e.issueNo ? `No. ${e.issueNo}` : null,
    gen ? `Data pulled ${gen.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}` : null,
    e.kind === 'launch' ? 'Launch edition' : e.kind === 'scan' ? 'Automated scan' : null,
  ].filter(Boolean).join(' · ');
}

/* ---------- desks + filters ---------- */
function visible(stories) {
  return stories.filter((s) =>
    (state.desk === 'all' || s.desk === state.desk) &&
    (!state.verdicts.size || state.verdicts.has(s.scorecard?.verdict)) &&
    (!state.setups.size || state.setups.has(s.scorecard?.setup)));
}

function renderTabs() {
  const counts = {};
  for (const s of state.feed.stories) counts[s.desk] = (counts[s.desk] || 0) + 1;
  $('#desk-tabs').innerHTML = DESKS.map((d) => {
    const n = d.id === 'all' ? state.feed.stories.length : counts[d.id] || 0;
    return `<button class="tab" role="tab" data-desk="${d.id}" aria-selected="${state.desk === d.id}">${esc(d.label)}<span class="n">${n}</span></button>`;
  }).join('');
}

function renderFilters() {
  const chip = (group, v) => `<button class="chip" data-group="${group}" data-value="${esc(v)}" aria-pressed="${state[group].has(v)}">${esc(v)}</button>`;
  $('#f-verdict').innerHTML = VERDICTS.map((v) => chip('verdicts', v)).join('');
  $('#f-setup').innerHTML = SETUPS.map((v) => chip('setups', v)).join('');
  const n = state.verdicts.size + state.setups.size;
  $('#filter-count').hidden = !n;
  $('#filter-count').textContent = n;
}

/* ---------- front page ---------- */
function renderAll() {
  renderTabs();
  renderFilters();
  const list = visible(state.feed.stories);
  const scans = visible(store.scans());
  const [lead, ...rest] = list;

  $('#hero').innerHTML = lead ? heroHTML(lead) : emptyHTML();
  $('#featured').innerHTML = rest.map((s) => cardHTML(s)).join('');
  $('#featured-meta').textContent = rest.length ? `${rest.length} ${rest.length === 1 ? 'story' : 'stories'}` : '';
  $('.section-rule', $('.col-main')).hidden = !rest.length;

  $('#your-scans').hidden = !scans.length;
  $('#scans-grid').innerHTML = scans.map((s) => cardHTML(s, true)).join('');

  renderRadar();
  renderBeyond();
  state.order = [...list, ...scans].map((s) => s.id);
}

function emptyHTML() {
  return `<div class="empty"><h3>Nothing on this desk with these filters</h3><p>Try another desk, or <button class="link-btn" data-action="clear-filters">clear the filters</button>.</p></div>`;
}

function metaRow(s, { mini = false } = {}) {
  const v = s.scorecard?.velocity;
  return `<div class="meta-row">
    ${badge(s.scorecard?.verdict)}
    <span class="mono">${esc(s.repo)}</span>
    <span class="mono">★ ${formatCount(s.stats?.stars)}</span>
    ${!mini && v ? `<span class="mono">+${formatCount(v.perDay)}/day</span>` : ''}
    <span class="mono">${s.readingTime || 1} min read</span>
  </div>`;
}

function heroHTML(s) {
  const v = s.scorecard?.velocity || {};
  return `<article class="hero" data-open="${esc(s.id)}">
    <div>
      <span class="kicker">${esc(deskLabel(s.desk))}<span class="sep"></span><span class="plain">Lead story</span>${riskBadge(s)}</span>
      <h2><a href="#/story/${esc(s.id)}">${esc(s.headline)}</a></h2>
      <p class="dek">${esc(s.subhead)}</p>
      <p class="hook">${esc(s.hook)}</p>
      ${metaRow(s)}
    </div>
    <div class="hero-side" aria-label="At a glance">
      <div class="stat"><span class="k">Stars</span><span class="v">${formatCount(s.stats?.stars)}</span></div>
      <div class="stat"><span class="k">Star velocity</span><span class="v">+${formatCount(v.perDay)}<small>/day</small></span></div>
      <div class="stat"><span class="k">Last commit</span><span class="v">${esc(freshnessLabel(daysBetween(s.stats?.pushedAt)))}</span></div>
      <div class="stat"><span class="k">Setup</span><span class="v">${esc(s.scorecard?.setup)}</span></div>
    </div>
  </article>`;
}

function cardHTML(s, isScan = false) {
  const saved = store.isSaved(s.id);
  return `<article class="card" data-open="${esc(s.id)}">
    <span class="kicker">${esc(deskLabel(s.desk))}${isScan ? '<span class="sep"></span><span class="plain tag-scan">Your scan</span>' : ''}${riskBadge(s)}</span>
    <h3><a href="#/story/${esc(s.id)}">${esc(s.headline)}</a></h3>
    <p class="dek">${esc(s.subhead)}</p>
    <div class="meta-row">
      ${badge(s.scorecard?.verdict)}
      <span class="mono">${esc(s.scorecard?.setup)}</span>
      <span class="mono">${s.readingTime || 1} min</span>
      <button class="icon-btn save-mini" data-action="save" data-id="${esc(s.id)}" aria-pressed="${saved}" aria-label="${saved ? 'Remove from' : 'Save to'} reading list">${ICON.bookmark}</button>
    </div>
  </article>`;
}

function renderBeyond() {
  const b = state.feed.beyond || {};
  const hf = b.huggingface || [];
  const hn = b.showhn || [];
  const show = state.desk === 'all' && (hf.length || hn.length);
  $('#beyond').hidden = !show;
  if (!show) return;
  const at = b.fetchedAt ? new Date(b.fetchedAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : '';
  $('#beyond-meta').textContent = at ? `updated ${at}` : '';
  $('#beyond-hf').innerHTML = hf.slice(0, 7).map((m) => safeUrl(m.url) ? `<li>
      <a href="${esc(m.url)}" target="_blank" rel="noopener">${esc(m.id)}</a>
      <span class="bmeta"><span>${m.kind === 'space' ? 'App' : 'Model'}${m.task ? ' · ' + esc(m.task) : ''}</span>${m.likes != null ? `<span>♥ ${formatCount(m.likes)}</span>` : ''}${m.downloads ? `<span>↓ ${formatCount(m.downloads)}</span>` : ''}</span>
    </li>` : '').join('') || '<li class="none">Nothing right now.</li>';
  $('#beyond-hn').innerHTML = hn.slice(0, 7).map((h) => safeUrl(h.url) ? `<li>
      <a href="${esc(h.url)}" target="_blank" rel="noopener">${esc(h.title)}</a>
      <span class="bmeta"><span>▲ ${formatCount(h.points)}</span>${safeUrl(h.hnUrl) ? `<a href="${esc(h.hnUrl)}" target="_blank" rel="noopener">${formatCount(h.comments)} comments</a>` : ''}${h.github ? '<span>on GitHub</span>' : ''}</span>
    </li>` : '').join('') || '<li class="none">Nothing right now.</li>';
}

function renderRadar() {
  const all = state.feed.radar || [];
  const items = state.desk === 'all' ? all : all.filter((r) => r.desk === state.desk);
  const list = items.length ? items : all;
  $('#radar').innerHTML = list.map((r) => {
    const age = daysBetween(r.createdAt);
    const url = safeUrl(r.url) || `https://github.com/${r.repo}`;
    return `<li>
      <a class="repo" href="${esc(url)}" target="_blank" rel="noopener">${esc(r.repo)}</a>${riskBadge(r)}
      <p>${esc(r.line)}</p>
      <span class="rmeta"><span>★ ${formatCount(r.stars)}</span>${r.perDay ? `<span class="up">+${formatCount(r.perDay)}/day</span>` : ''}<span>${age != null ? (age <= 1 ? 'new this week' : `${age} days old`) : ''}</span><span>${esc(deskLabel(r.desk))}</span></span>
    </li>`;
  }).join('');
}

/* ---------- reader ---------- */
function openStory(id, { push = true } = {}) {
  const s = byId(id);
  if (!s) return;
  state.current = id;
  if (push && location.hash !== `#/story/${id}`) history.pushState(null, '', `#/story/${id}`);
  const v = s.scorecard?.velocity || {};
  const saved = store.isSaved(id);
  const fresh = daysBetween(s.stats?.pushedAt);
  const notes = (arr, kind) => (arr && arr.length
    ? `<ul>${arr.map((n) => `<li>${esc(n.text)}${safeUrl(n.url) ? ` <a class="cite" href="${esc(n.url)}" target="_blank" rel="noopener">#${esc(String(n.url).split('/').pop())}${n.state ? ' · ' + esc(n.state) : ''}</a>` : ''}</li>`).join('')}</ul>`
    : `<p class="none">${kind === 'praise' ? 'No clear praise in the issues we read.' : 'No recurring complaints in the issues we read.'}</p>`);
  const prov = provenance(s);
  const readmeUrl = `${safeUrl(s.url) || 'https://github.com/' + s.repo}#readme`;
  const ht = s.howTo;
  const howTo = `
    <section class="howto" aria-labelledby="ht-title">
      <header><h2 id="ht-title">How to use it</h2><span class="mono muted">from the project’s README</span></header>
      <div class="ht-body">
      ${!('howTo' in s) ? `<p class="ht-links"><a class="btn small" href="${esc(readmeUrl)}" target="_blank" rel="noopener">${ICON.book}<span>Setup steps in the README</span></a></p>` : !ht ? `<p class="none">The README has no setup commands we could pick out. <a href="${esc(readmeUrl)}" target="_blank" rel="noopener">Read it on GitHub</a>.</p>` : `
        ${(ht.runsWith || []).length || (ht.needs || []).length ? `<div class="ht-facts">
          ${(ht.runsWith || []).length ? `<div><h3>Runs with</h3><p class="ht-chips">${ht.runsWith.map((r) => `<span>${esc(r)}</span>`).join('')}</p></div>` : ''}
          ${(ht.needs || []).length ? `<div><h3>You’ll need</h3><ul>${ht.needs.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></div>` : ''}
        </div>` : ''}
        ${(ht.steps || []).length ? `<h3>${ICON.terminal} Get it running</h3><ol class="ht-steps">${ht.steps.map((st, i) => `
          <li>${st.label ? `<p>${esc(st.label)}</p>` : ''}<div class="code"><pre><code>${esc(st.code)}</code></pre><button class="copy" data-action="copy-code" data-id="${esc(id)}" data-step="${i}" aria-label="Copy step ${i + 1}">${ICON.copy}<span>Copy</span></button></div></li>`).join('')}
        </ol>` : ''}
        ${(ht.deploy || []).length ? `<h3>${ICON.rocket} One-click deploy</h3><p class="ht-links">${ht.deploy.map((d) => safeUrl(d.url) ? `<a class="btn small" href="${esc(d.url)}" target="_blank" rel="noopener">Deploy on ${esc(d.name)}</a>` : '').join('')}</p>` : ''}
        ${(ht.guides || []).length ? `<h3>${ICON.book} Setup guides</h3><p class="ht-links">${ht.guides.map((g) => safeUrl(g.url) ? `<a class="btn small" href="${esc(g.url)}" target="_blank" rel="noopener">${esc(g.text)}</a>` : '').join('')}<a class="btn small" href="${esc(readmeUrl)}" target="_blank" rel="noopener">Full README</a></p>` : `<p class="ht-links"><a class="btn small" href="${esc(readmeUrl)}" target="_blank" rel="noopener">${ICON.book}<span>Full README</span></a></p>`}
        <p class="ht-caution${s.risk ? ' strong' : ''}">${ICON.warn}<span>${s.risk ? 'This repo is flagged as a possible lookalike. Don’t run these commands unless you’re sure it’s the real project. ' : ''}These commands come straight from the project’s README. Read them before you run anything, and check that the repository is the real project, not a copy with a similar name.</span></p>`}
      </div>
    </section>`;

  $('#r-kicker').textContent = `${deskLabel(s.desk)} · ${s.repo}`;
  $('#r-body').innerHTML = `
    <span class="kicker">${esc(deskLabel(s.desk))}<span class="sep"></span>${badge(s.scorecard?.verdict)}</span>
    <h1 id="r-headline">${esc(s.headline)}</h1>
    <p class="dek">${esc(s.subhead)}</p>
    <div class="byline">
      <span class="mono">${esc(s.repo)}</span>
      <span class="mono">${s.readingTime || 1} min read</span>
      <span class="spacer"></span>
      <div class="reader-tools">
        <button class="btn small" data-action="save" data-id="${esc(id)}" aria-pressed="${saved}">${ICON.bookmark}<span>${saved ? 'Saved' : 'Save for later'}</span></button>
        <button class="btn small" data-action="brief" data-id="${esc(id)}">${ICON.copy}<span>Copy Tech Brief</span></button>
        <button class="btn small" data-action="follow" data-repo="${esc(s.repo)}" data-stars="${Number(s.stats?.stars) || ''}" aria-pressed="${store.isWatching(s.repo)}">${ICON.eye}<span>${store.isWatching(s.repo) ? 'Following' : 'Follow'}</span></button>
      </div>
    </div>
    ${s.risk ? `<aside class="risk-box" role="note"><h3>${ICON.warn} Possible lookalike</h3><p>This repo may be copying a known product. It’s a common way to spread malware. Don’t download or run anything from it until you’ve checked it’s the real project.</p><ul>${(s.risk.reasons || []).map((r) => `<li>${esc(r)}</li>`).join('')}</ul></aside>` : ''}
    <h2 class="label-60">The 60-Second Dispatch</h2>
    <div class="prose">${(s.dispatch || []).map((p) => `<p>${esc(p)}</p>`).join('')}</div>

    <section class="field-notes" aria-labelledby="fn-title">
      <header><h2 id="fn-title">Field Notes</h2><span class="mono muted">from GitHub issues</span></header>
      <div class="fn-cols">
        <div class="fn-col praise"><h3>${ICON.up} What developers praise</h3>${notes(s.fieldNotes?.praise, 'praise')}</div>
        <div class="fn-col friction"><h3>${ICON.warn} Gotchas &amp; friction</h3>${notes(s.fieldNotes?.friction, 'friction')}</div>
      </div>
    </section>

    ${howTo}

    <section class="scorecard" aria-labelledby="sc-title">
      <h2 id="sc-title">Review Scorecard</h2>
      <dl class="score-grid">
        <div><dt>Verdict</dt><dd>${badge(s.scorecard?.verdict)}</dd></div>
        <div><dt>Setup effort</dt><dd>${esc(s.scorecard?.setup)}</dd></div>
        <div><dt>Star velocity</dt><dd>+${formatCount(v.perDay)} a day<small>${esc(v.basis || '')}</small></dd></div>
        <div><dt>Last commit</dt><dd>${esc(freshnessLabel(fresh))}<small>${s.stats?.pushedAt ? esc(s.stats.pushedAt.slice(0, 10)) : ''}</small></dd></div>
        <div><dt>License</dt><dd>${esc(s.scorecard?.license)}<small>${esc(s.scorecard?.licenseNote || '')}</small></dd></div>
        <div><dt>Stars</dt><dd>${formatCount(s.stats?.stars)}<small>${formatCount(s.stats?.forks)} forks · ${esc(s.scorecard?.language || '')}</small></dd></div>
      </dl>
      <div class="score-cta">
        <a class="btn primary" href="${esc(safeUrl(s.url) || 'https://github.com/' + s.repo)}" target="_blank" rel="noopener">${ICON.gh}<span>Open on GitHub</span></a>
        ${safeUrl(s.homepage) ? `<a class="btn" href="${esc(s.homepage)}" target="_blank" rel="noopener"><span>Project site</span></a>` : ''}
        ${s.source === 'scan' ? `<button class="link-btn" data-action="remove-scan" data-id="${esc(id)}">Remove this scan</button>` : ''}
      </div>
      ${(s.tags || []).length ? `<div class="tags">${s.tags.map((t) => `<span>${esc(t)}</span>`).join('')}</div>` : ''}
    </section>
    <p class="provenance">${esc(prov)}</p>`;

  const i = state.order.indexOf(id);
  $('#r-prev').disabled = i <= 0;
  $('#r-next').disabled = i < 0 || i >= state.order.length - 1;
  const dlg = $('#reader');
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
  document.title = `${s.headline} · ${SITE.name}`;
}

function provenance(s) {
  const when = s.scannedAt ? new Date(s.scannedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';
  if (s.method === 'editorial') return `Written by the ${SITE.name} desk from GitHub data pulled on ${when}: repository facts, the README and the issue tracker. Field Notes paraphrase the linked issues; no quotes are invented.`;
  if (s.method === 'ai') return `Drafted by ${s.model || 'an AI model'} on ${when} from the repository facts, README and the linked issues, then checked against them. Treat it as a first read, not a review.`;
  return `Automatic draft from ${when}, assembled from the README and issue tracker without an AI model. Add an API key in Scan settings for a written story.`;
}

function closeReader() {
  const dlg = $('#reader');
  if (dlg.open) dlg.close();
}
$('#reader').addEventListener('close', () => {
  state.current = null;
  document.title = `${SITE.name} · The daily read on open-source automation`;
  if (location.hash.startsWith('#/story/')) history.replaceState(null, '', location.pathname + location.search);
});

function step(dir) {
  const i = state.order.indexOf(state.current);
  const next = state.order[i + dir];
  if (next) openStory(next);
}

function route() {
  const m = location.hash.match(/^#\/story\/([\w-]+)/);
  if (m) openStory(m[1], { push: false });
  else closeReader();
}
window.addEventListener('popstate', route);

/* ---------- saving + brief ---------- */
function toggleSave(id) {
  const s = byId(id);
  if (!s) return;
  const on = store.toggleSaved(s);
  toast(on ? 'Saved to your reading list' : 'Removed from your reading list');
  updateSavedCount();
  $$(`[data-action="save"][data-id="${CSS.escape(id)}"]`).forEach((b) => {
    b.setAttribute('aria-pressed', on);
    const label = b.querySelector('span');
    if (label) label.textContent = on ? 'Saved' : 'Save for later';
    if (b.classList.contains('save-mini')) b.setAttribute('aria-label', `${on ? 'Remove from' : 'Save to'} reading list`);
  });
  if ($('#saved').open) renderSaved();
}

function updateSavedCount() {
  const n = store.saved().length;
  $('#saved-count').hidden = !n;
  $('#saved-count').textContent = n;
}

async function copyBrief(id) {
  const s = byId(id);
  if (!s) return;
  await copyText(techBrief(s));
  toast('Tech brief copied');
}

async function copyText(text) {
  try {
    // Some webviews never settle the clipboard promise, so fall back after a moment.
    await Promise.race([
      navigator.clipboard.writeText(text),
      new Promise((_, reject) => setTimeout(() => reject(new Error('clipboard timeout')), 1200)),
    ]);
  } catch {
    const ta = Object.assign(document.createElement('textarea'), { value: text });
    (document.querySelector('dialog[open]') || document.body).append(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
}

function renderSaved() {
  const list = store.saved();
  $('#saved-body').innerHTML = list.length
    ? list.map((s) => {
      const live = byId(s.id);
      return `<div class="saved-item">
        ${live ? `<a href="#/story/${esc(s.id)}" data-close-drawer>${esc(s.headline)}</a>` : `<span class="saved-gone">${esc(s.headline)}</span>`}
        <span class="mono">${esc(s.repo)} · ${esc(deskLabel(s.desk))}${live ? '' : ' · no longer in this edition'}</span>
        <button class="icon-btn" data-action="unsave" data-id="${esc(s.id)}" aria-label="Remove ${esc(s.headline)}">${ICON.x}</button>
      </div>`;
    }).join('')
    : `<div class="empty"><h3>Nothing saved yet</h3><p>Tap the bookmark on any story to keep it here.</p></div>`;
}

/* ---------- past editions ---------- */
async function editionsIndex() {
  if (editionsIndex.cache && Date.now() - editionsIndex.at < 10 * 60 * 1000) return editionsIndex.cache;
  const idx = await fetchData('editions/index.json');
  editionsIndex.cache = idx.editions || [];
  editionsIndex.at = Date.now();
  return editionsIndex.cache;
}

const dayLabel = (date, opts = { weekday: 'long', month: 'long', day: 'numeric' }) => new Date(date + 'T12:00:00').toLocaleDateString('en-US', opts);

async function openEditions() {
  openDrawer('editions');
  const body = $('#editions-body');
  body.innerHTML = '<p class="hint">Loading past editions…</p>';
  try {
    const list = await editionsIndex();
    const today = state.today?.edition?.date || (state.archive ? null : state.feed.edition?.date);
    body.innerHTML = list.length ? `<ol class="edition-list">${list.map((e) => `<li>
        <button class="edition-item" data-action="open-edition" data-date="${esc(e.date)}" aria-current="${(state.archive || today) === e.date}">
          <span class="ed-day">${esc(dayLabel(e.date))}${e.date === today ? ' · today' : ''}</span>
          <span class="ed-meta mono">${e.issueNo ? `No. ${e.issueNo} · ` : ''}${e.stories.length} stories</span>
          <span class="ed-heads">${e.stories.slice(0, 2).map((x) => esc(x.headline)).join(' · ')}</span>
        </button></li>`).join('')}</ol>` : '<div class="empty"><h3>No past editions yet</h3><p>Each day’s edition is kept here from now on.</p></div>';
  } catch {
    body.innerHTML = '<div class="empty"><h3>Couldn’t load past editions</h3><p>Check your connection and try again.</p></div>';
  }
}

async function openEdition(date, storyId = null) {
  const today = state.today?.edition?.date || (!state.archive ? state.feed.edition?.date : null);
  try {
    if (date === today) {
      state.archive = null;
      applyFeed(state.today || state.feed);
      hideNotice();
    } else {
      const feed = await fetchData(`editions/${date}.json`);
      if (!state.archive) state.today = state.feed;
      state.archive = date;
      applyFeed(feed);
      showNotice(`You’re reading the ${dayLabel(date, { month: 'long', day: 'numeric' })} edition. <button class="link-btn" data-action="back-today">Back to today</button>`, true);
    }
    $$('dialog[open]').forEach((d) => d.close());
    window.scrollTo({ top: 0 });
    if (storyId) setTimeout(() => openStory(storyId), 50);
  } catch {
    toast('Couldn’t load that edition');
  }
}

function backToToday() {
  state.archive = null;
  hideNotice();
  if (state.today) applyFeed(state.today);
  state.today = null;
  refreshFeed({ source: 'pull' });
}

/* ---------- watchlist + alerts ---------- */
function parseWatchInput(v) {
  const m = String(v || '').trim().match(/^(?:https?:\/\/github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i);
  return m ? `${m[1]}/${m[2]}` : null;
}

function updateWatchCount() {
  const n = store.watchlist().length;
  const c = $('#watch-count');
  c.textContent = n;
  c.hidden = !n;
}

function pushBackgroundPrefs() {
  syncBackground({ alerts: store.alerts(), watchlist: store.watchlist().map((w) => ({ repo: w.repo })) });
}

async function toggleFollow(repo, stars) {
  if (store.isWatching(repo)) { store.unwatch(repo); toast(`Stopped following ${repo}`); }
  else { store.watch(repo, Number(stars) || null); toast(`Following ${repo}`); }
  updateWatchCount();
  pushBackgroundPrefs();
  $$(`[data-action="follow"][data-repo="${CSS.escape(repo)}"]`).forEach((b) => {
    const on = store.isWatching(repo);
    b.setAttribute('aria-pressed', on);
    b.querySelector('span').textContent = on ? 'Following' : 'Follow';
  });
  if ($('#alerts').open) renderWatchlist();
}

function renderAlertSettings() {
  const native = canAlert();
  $('#alerts-native').hidden = !native;
  $('#alerts-web').hidden = native;
  const a = store.alerts();
  $('#a-enabled').checked = !!a.enabled;
  const chosen = new Set(a.desks || []);
  $('#a-desks').innerHTML = DESKS.filter((d) => d.id !== 'all').map((d) => `<button class="chip" type="button" data-alert-desk="${d.id}" aria-pressed="${!chosen.size || chosen.has(d.id)}">${esc(d.label)}</button>`).join('');
}

async function renderWatchlist() {
  const list = store.watchlist();
  const box = $('#watch-list');
  if (!list.length) { box.innerHTML = '<div class="empty small"><p>You’re not following any repos yet. Tap <b>Follow</b> on a story, or add one above.</p></div>'; return; }
  box.innerHTML = `<ul class="watch-items">${list.map((w) => `<li data-repo="${esc(w.repo)}">
      <div class="w-top"><a href="https://github.com/${esc(w.repo)}" target="_blank" rel="noopener" class="w-repo">${esc(w.repo)}</a>
      <button class="icon-btn" data-action="unfollow" data-repo="${esc(w.repo)}" aria-label="Stop following ${esc(w.repo)}">${ICON.x}</button></div>
      <div class="w-meta mono"><span class="w-stars">Loading…</span><span class="w-release"></span></div>
    </li>`).join('')}</ul>`;
  const token = store.settings().githubToken || undefined;
  await Promise.all(list.map(async (w) => {
    const li = box.querySelector(`li[data-repo="${CSS.escape(w.repo)}"]`);
    try {
      const [repo, rel] = await Promise.all([fetchRepo(w.repo, { token }), fetchLatestRelease(w.repo, { token }).catch(() => null)]);
      const gain = w.starsAtAdd != null ? repo.stargazers_count - w.starsAtAdd : null;
      li.querySelector('.w-stars').innerHTML = `★ ${formatCount(repo.stargazers_count)}${gain ? ` <span class="${gain > 0 ? 'up' : ''}">${gain > 0 ? '+' : ''}${formatCount(gain)} since you followed</span>` : ''}`;
      li.querySelector('.w-release').innerHTML = rel && safeUrl(rel.url)
        ? `${ICON.tag}<a href="${esc(rel.url)}" target="_blank" rel="noopener">${esc(rel.tag)}</a> · ${esc(freshnessLabel(daysBetween(rel.publishedAt)).toLowerCase())}`
        : `Last commit ${esc(freshnessLabel(daysBetween(repo.pushed_at)).toLowerCase())}`;
    } catch (e) {
      li.querySelector('.w-stars').textContent = e.status === 404 ? 'Not found on GitHub' : 'Couldn’t reach GitHub';
    }
  }));
}

function openAlerts() {
  renderAlertSettings();
  openDrawer('alerts');
  renderWatchlist();
}

/* ---------- search ---------- */
function openSearch() {
  const d = $('#search');
  if (!d.open) d.showModal();
  $('#q').value = '';
  renderResults('');
  $('#q').focus();
}

function renderResults(q) {
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  const pool = allStories();
  const hits = terms.length
    ? pool.map((s) => {
      const hay = [s.headline, s.subhead, s.repo, s.hook, ...(s.dispatch || []), deskLabel(s.desk), ...(s.tags || [])].join(' ').toLowerCase();
      if (!terms.every((t) => hay.includes(t))) return null;
      const score = terms.reduce((n, t) => n + (s.headline.toLowerCase().includes(t) ? 3 : 0) + (s.repo.toLowerCase().includes(t) ? 2 : 0), 0);
      return { s, score };
    }).filter(Boolean).sort((a, b) => b.score - a.score).map((x) => x.s)
    : pool.slice(0, 8);
  const mark = (txt) => {
    let out = esc(txt);
    for (const t of terms) out = out.replace(new RegExp(`(${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'ig'), '<mark>$1</mark>');
    return out;
  };
  // Earlier editions: headlines and repos from the archive index.
  const shownIds = new Set(hits.map((s) => s.id));
  const past = terms.length && editionsIndex.cache
    ? editionsIndex.cache.filter((e) => e.date !== (state.archive || state.feed.edition?.date)).flatMap((e) => e.stories.map((x) => ({ ...x, date: e.date })))
      .filter((x) => !shownIds.has(x.id) && terms.every((t) => `${x.headline} ${x.repo} ${deskLabel(x.desk)}`.toLowerCase().includes(t)))
      .filter((x, i, a) => a.findIndex((y) => y.id === x.id) === i).slice(0, 10)
    : [];
  $('#results').innerHTML = (hits.length
    ? hits.slice(0, 20).map((s, i) => `<li role="option" aria-selected="${i === 0}"><a href="#/story/${esc(s.id)}"><span class="rh">${mark(s.headline)}</span><span class="rs">${mark(s.repo)} · ${esc(deskLabel(s.desk))} · ${esc(s.scorecard?.verdict)}</span></a></li>`).join('')
    : (past.length ? '' : `<li class="none">No stories match “${esc(q)}”. You can scan a repo by name instead.</li>`))
    + (past.length ? `<li class="group" aria-hidden="true">Earlier editions</li>` + past.map((x) => `<li role="option" aria-selected="false"><a href="#" data-action="open-edition" data-date="${esc(x.date)}" data-id="${esc(x.id)}"><span class="rh">${mark(x.headline)}</span><span class="rs">${mark(x.repo)} · ${esc(dayLabel(x.date, { month: 'short', day: 'numeric' }))}</span></a></li>`).join('') : '');
  if (terms.length && !editionsIndex.cache && !renderResults.loading) {
    renderResults.loading = true;
    editionsIndex().then(() => { if ($('#search').open) renderResults($('#q').value); }).catch(() => {}).finally(() => { renderResults.loading = false; });
  }
}

function moveSel(dir) {
  const items = $$('#results li[role="option"]');
  if (!items.length) return;
  let i = items.findIndex((li) => li.getAttribute('aria-selected') === 'true');
  items[i]?.setAttribute('aria-selected', 'false');
  i = (i + dir + items.length) % items.length;
  items[i].setAttribute('aria-selected', 'true');
  items[i].scrollIntoView({ block: 'nearest' });
}

/* ---------- scan drawer ---------- */
function loadSettingsForm() {
  const s = store.settings();
  $('#s-provider').value = s.provider || 'gemini';
  $('#s-key').value = s.apiKey || '';
  $('#s-model').value = s.model || '';
  $('#s-base').value = s.baseUrl || '';
  $('#s-gh').value = s.githubToken || '';
  syncProvider();
  scanModeHint();
}
function syncProvider() {
  const p = $('#s-provider').value;
  $('#s-model').placeholder = PROVIDERS[p].defaultModel;
  $$('.openai-only').forEach((el) => { el.hidden = p !== 'openai'; });
}
function readSettingsForm() {
  return {
    provider: $('#s-provider').value,
    apiKey: $('#s-key').value.trim(),
    model: $('#s-model').value.trim(),
    baseUrl: $('#s-base').value.trim(),
    githubToken: $('#s-gh').value.trim(),
  };
}
function scanModeHint() {
  const s = store.settings();
  $('#scan-mode').textContent = s.apiKey
    ? `AI story with ${PROVIDERS[s.provider]?.label || 'your model'}${s.model ? ` (${s.model})` : ''}. Your key stays in this browser.`
    : 'No AI key set, so you’ll get an automatic draft from the README and issues. Add a key in settings below for a written story.';
}

function setSteps(list) {
  const ol = $('#scan-steps');
  ol.hidden = false;
  ol.innerHTML = list.map((t) => `<li>${esc(t)}</li>`).join('');
  return $$('li', ol);
}

let scanAbort = null;
async function runScan(input) {
  const full = parseRepoInput(input);
  const out = $('#scan-result');
  out.innerHTML = '';
  if (!full) {
    out.innerHTML = `<p class="error">That doesn’t look like a GitHub repository. Try owner/repo or a github.com link.</p>`;
    return;
  }
  scanAbort?.abort();
  scanAbort = new AbortController();
  const signal = scanAbort.signal;
  const s = store.settings();
  const go = $('#scan-go');
  go.disabled = true;
  go.textContent = 'Scanning…';
  const steps = setSteps(['Reading repository facts', 'Reading README and top issues', s.apiKey ? 'Writing the story with AI' : 'Assembling the automatic draft', 'Filing it to your edition']);
  const mark = (i, cls) => { steps.forEach((li, j) => { if (j < i) li.className = 'done'; }); steps[i].className = cls; };
  try {
    mark(0, 'doing');
    const opts = { token: s.githubToken, signal };
    const bundle = await fetchBundle(full, opts);
    mark(1, 'doing');
    await new Promise((r) => setTimeout(r, 120));
    mark(2, 'doing');
    const fallback = heuristicStory(bundle);
    let draft = fallback;
    let model = null;
    let aiError = null;
    if (s.apiKey) {
      try {
        model = s.model || PROVIDERS[s.provider].defaultModel;
        const raw = await complete({ provider: s.provider, apiKey: s.apiKey, model, baseUrl: s.baseUrl, prompt: buildPrompt(bundle), signal });
        draft = mergeAiDraft(raw, fallback, bundle.issues);
        if (draft.aiError) aiError = draft.aiError;
      } catch (e) {
        if (e.name === 'AbortError') throw e;
        aiError = `${e.message} So this is the automatic draft instead.`;
        model = null;
      }
    }
    mark(3, 'doing');
    const story = assembleStory(bundle, draft, { source: 'scan', model: draft.method === 'ai' ? model : null });
    store.addScan(story);
    steps.forEach((li) => { li.className = 'done'; });
    renderAll();
    out.innerHTML = `<div class="scan-card">
      <span class="kicker">${esc(deskLabel(story.desk))}<span class="sep"></span>${badge(story.scorecard.verdict)}</span>
      <h3>${esc(story.headline)}</h3>
      <p>${esc(story.subhead)}</p>
      ${aiError ? `<p class="error">${esc(aiError)}</p>` : ''}
      <div class="actions">
        <a class="btn primary small" href="#/story/${esc(story.id)}" data-close-drawer>Read the story</a>
        <button class="btn small" data-action="save" data-id="${esc(story.id)}" aria-pressed="${store.isSaved(story.id)}">${ICON.bookmark}<span>${store.isSaved(story.id) ? 'Saved' : 'Save for later'}</span></button>
      </div>
    </div>`;
  } catch (e) {
    if (e.name === 'AbortError') return;
    const i = steps.findIndex((li) => li.className === 'doing');
    if (i >= 0) steps[i].className = 'fail';
    out.innerHTML = `<p class="error">${esc(e.message || 'The scan failed.')}</p>`;
  } finally {
    go.disabled = false;
    go.textContent = 'Scan';
  }
}

/* ---------- theme ---------- */
function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  store.setTheme(next);
  $('meta[name="theme-color"]').setAttribute('content', next === 'dark' ? '#141413' : '#FAF9F6');
}

/* ---------- wiring ---------- */
function openDrawer(id) {
  $$('dialog[open]').forEach((d) => { if (d.id !== id) d.close(); });
  const d = $('#' + id);
  if (!d.open) d.showModal();
  return d;
}

function toggleFilters(force) {
  const pop = $('#filters');
  const show = force ?? pop.hidden;
  pop.hidden = !show;
  $('#btn-filters').setAttribute('aria-expanded', show);
  if (show) pop.querySelector('.chip')?.focus();
}

function wireChrome() {
  $('#btn-theme').addEventListener('click', toggleTheme);
  $('#btn-refresh').addEventListener('click', () => refreshFeed({ source: 'pull' }));
  $('#btn-editions').addEventListener('click', openEditions);
  $('#foot-editions').addEventListener('click', openEditions);
  $('#btn-alerts').addEventListener('click', openAlerts);
  $('#watch-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const repo = parseWatchInput($('#watch-input').value);
    if (!repo) { toast('Use owner/repo or a GitHub link'); return; }
    $('#watch-input').value = '';
    if (!store.isWatching(repo)) toggleFollow(repo);
    else toast(`Already following ${repo}`);
  });
  $('#a-enabled').addEventListener('change', async (e) => {
    const a = store.alerts();
    if (e.target.checked && !(await allowNotifications())) {
      e.target.checked = false;
      toast('Allow notifications for pullquote in Android settings first');
      return;
    }
    store.setAlerts({ ...a, enabled: e.target.checked });
    pushBackgroundPrefs();
    if (e.target.checked) { checkInBackgroundNow(); toast('You’ll get a notification for big new stories'); }
  });
  $('#a-desks').addEventListener('click', (e) => {
    const c = e.target.closest('[data-alert-desk]');
    if (!c) return;
    const all = DESKS.filter((d) => d.id !== 'all').map((d) => d.id);
    const a = store.alerts();
    let set = new Set(a.desks?.length ? a.desks : all);
    if (set.has(c.dataset.alertDesk)) set.delete(c.dataset.alertDesk); else set.add(c.dataset.alertDesk);
    if (!set.size) set = new Set(all);
    store.setAlerts({ ...a, desks: set.size === all.length ? [] : [...set] });
    pushBackgroundPrefs();
    renderAlertSettings();
  });
  $('#new-pill').addEventListener('click', () => {
    if (state.pending) applyFeed(state.pending);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
  // Follow the device's light or dark setting until the reader picks one with the button.
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
    if (store.theme()) return;
    document.documentElement.dataset.theme = e.matches ? 'dark' : 'light';
  });
  $('#btn-search').addEventListener('click', openSearch);
  $('#btn-guide').addEventListener('click', () => openDrawer('guide'));
  $('#btn-saved').addEventListener('click', () => { renderSaved(); openDrawer('saved'); });
  $('#btn-scan').addEventListener('click', () => { loadSettingsForm(); openDrawer('scan'); setTimeout(() => $('#scan-url').focus(), 50); });
  $('#btn-filters').addEventListener('click', (e) => { e.stopPropagation(); toggleFilters(); });
  $('#f-done').addEventListener('click', () => toggleFilters(false));
  $('#f-clear').addEventListener('click', () => { state.verdicts.clear(); state.setups.clear(); renderAll(); });
  document.addEventListener('click', (e) => {
    const pop = $('#filters');
    if (!pop.hidden && !pop.contains(e.target) && e.target !== $('#btn-filters')) toggleFilters(false);
  });

  $('#desk-tabs').addEventListener('click', (e) => {
    const t = e.target.closest('[data-desk]');
    if (!t) return;
    state.desk = t.dataset.desk;
    renderAll();
    t.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  });
  $('#desk-tabs').addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const tabs = $$('.tab');
    const i = tabs.findIndex((t) => t.dataset.desk === state.desk);
    const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
    state.desk = next.dataset.desk;
    renderAll();
    $(`.tab[data-desk="${state.desk}"]`).focus();
  });

  $('#filters').addEventListener('click', (e) => {
    const c = e.target.closest('.chip');
    if (!c) return;
    const set = state[c.dataset.group];
    e.stopPropagation(); // the chip is re-rendered, so outside-click detection must not see it
    set.has(c.dataset.value) ? set.delete(c.dataset.value) : set.add(c.dataset.value);
    renderAll();
    $(`.chip[data-group="${c.dataset.group}"][data-value="${CSS.escape(c.dataset.value)}"]`)?.focus();
  });

  // Delegated actions anywhere on the page or in dialogs.
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-action]');
    if (a) {
      e.preventDefault();
      e.stopPropagation();
      const id = a.dataset.id;
      if (a.dataset.action === 'save') toggleSave(id);
      else if (a.dataset.action === 'brief') copyBrief(id);
      else if (a.dataset.action === 'follow') toggleFollow(a.dataset.repo, a.dataset.stars);
      else if (a.dataset.action === 'unfollow') toggleFollow(a.dataset.repo);
      else if (a.dataset.action === 'open-edition') openEdition(a.dataset.date, a.dataset.id || null);
      else if (a.dataset.action === 'back-today') backToToday();
      else if (a.dataset.action === 'copy-code') {
        const code = byId(id)?.howTo?.steps?.[Number(a.dataset.step)]?.code;
        if (code) copyText(code).then(() => toast('Command copied'));
      }
      else if (a.dataset.action === 'unsave') { store.removeSaved(id); renderSaved(); updateSavedCount(); renderAll(); }
      else if (a.dataset.action === 'remove-scan') { store.removeScan(id); closeReader(); renderAll(); toast('Scan removed'); }
      else if (a.dataset.action === 'clear-filters') { state.verdicts.clear(); state.setups.clear(); state.desk = 'all'; renderAll(); }
      return;
    }
    if (e.target.closest('[data-close]')) { e.target.closest('dialog')?.close(); return; }
    const link = e.target.closest('a[href^="#/story/"]');
    if (link) {
      e.preventDefault();
      $$('dialog[open]').forEach((d) => { if (d.id !== 'reader') d.close(); });
      openStory(link.getAttribute('href').slice(8));
      return;
    }
    const open = e.target.closest('[data-open]');
    if (open && !e.target.closest('a, button')) openStory(open.dataset.open);
  });

  // Click on a dialog backdrop closes it.
  $$('dialog').forEach((d) => d.addEventListener('click', (e) => { if (e.target === d) d.close(); }));

  $('#r-prev').addEventListener('click', () => step(-1));
  $('#r-next').addEventListener('click', () => step(1));

  $('#q').addEventListener('input', (e) => renderResults(e.target.value));
  $('#q').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); moveSel(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); moveSel(-1); }
    else if (e.key === 'Enter') {
      const sel = $('#results li[aria-selected="true"] a');
      if (sel) { e.preventDefault(); $('#search').close(); openStory(sel.getAttribute('href').slice(8)); }
    }
  });

  $('#scan-form').addEventListener('submit', (e) => { e.preventDefault(); runScan($('#scan-url').value); });
  $('#s-provider').addEventListener('change', syncProvider);
  $('#s-save').addEventListener('click', () => { store.setSettings(readSettingsForm()); scanModeHint(); toast('Settings saved in this browser'); });
  $('#s-clear').addEventListener('click', () => { store.clearKeys(); loadSettingsForm(); toast('Keys removed from this browser'); });

  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const readerOpen = $('#reader').open;
    const otherOpen = $$('dialog[open]').some((d) => d.id !== 'reader');
    if (e.key === 'Escape' && !$('#filters').hidden) { toggleFilters(false); return; }
    if (isTyping(e)) return;
    if (e.key === '/') { e.preventDefault(); openSearch(); }
    else if (e.key === 'd') toggleTheme();
    else if (e.key === 'r') refreshFeed({ source: 'pull' });
    else if (e.key === '?') openDrawer('guide');
    else if (e.key === 's' && !otherOpen) { e.preventDefault(); $('#btn-scan').click(); }
    else if (readerOpen && !otherOpen && (e.key === 'j' || e.key === 'ArrowRight')) step(1);
    else if (readerOpen && !otherOpen && (e.key === 'k' || e.key === 'ArrowLeft')) step(-1);
    else if (readerOpen && !otherOpen && e.key === 'b' && state.current) toggleSave(state.current);
  });
}

boot();
