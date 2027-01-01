// Background check for the pullquote app (Capacitor Background Runner).
// Runs about every 30 minutes while the app is closed, as Android allows. No DOM here:
// only fetch, CapacitorKV and CapacitorNotifications.
//
// Events:
//   check     - scheduled: notify about big new stories and watched repos
//   setPrefs  - from the app: { prefs: { alerts: {enabled, desks}, watchlist: [{repo}] } }

const FEEDS = [
  'https://raw.githubusercontent.com/m4roon3d/pullquote/main/feed.json',
  'https://m4roon3d.github.io/pullquote/feed.json',
];
const DESK_LABEL = {
  agents: 'AI Agents', social: 'Social Automation', growth: 'Content & Growth Bots', local: 'Local AI',
  workflows: 'Workflows', devops: 'DevOps', release: 'Release Management', mobile: 'Mobile Apps', webapps: 'Web Apps',
};

function kv(key, fallback) {
  try {
    const v = CapacitorKV.get(key);
    const raw = v && typeof v === 'object' ? v.value : v;
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    return fallback;
  }
}
function setKv(key, value) { CapacitorKV.set(key, JSON.stringify(value)); }

function hash(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h) % 2000000000;
}

async function getJson(url, headers) {
  const res = await fetch(url + (url.includes('?') ? '&' : '?') + 't=' + Date.now(), { headers: headers || {} });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}

async function newestFeed() {
  let best = null;
  for (const u of FEEDS) {
    try {
      const f = await getJson(u);
      const stamp = (x) => String((x && x.edition && x.edition.generatedAt) || '');
      if (f && f.stories && (!best || stamp(f) > stamp(best))) best = f;
    } catch (e) { /* try the other copy */ }
  }
  return best;
}

// A story is "big" when it leads the edition or gains stars fast.
function isBig(s) {
  const perDay = (s.scorecard && s.scorecard.velocity && s.scorecard.velocity.perDay) || 0;
  return (s.rank && s.rank <= 3) || perDay >= 150;
}

async function checkStories(prefs) {
  const alerts = prefs.alerts || {};
  if (!alerts.enabled) return;
  const feed = await newestFeed();
  if (!feed) return;
  const seen = kv('seen', null);
  const ids = feed.stories.map((s) => s.id);
  setKv('seen', ids.concat((seen || []).filter((id) => ids.indexOf(id) < 0)).slice(0, 300));
  if (!seen) return; // first run: remember what's there, notify from the next one
  const desks = alerts.desks && alerts.desks.length ? alerts.desks : null;
  const fresh = feed.stories.filter((s) => seen.indexOf(s.id) < 0 && isBig(s) && (!desks || desks.indexOf(s.desk) >= 0) && !s.risk);
  if (!fresh.length) return;
  if (fresh.length === 1) {
    const s = fresh[0];
    CapacitorNotifications.schedule([{
      id: hash(s.id), title: (DESK_LABEL[s.desk] || 'pullquote') + ': new story',
      body: s.headline, largeBody: s.headline + '\n' + (s.subhead || ''), autoCancel: true,
    }]);
  } else {
    const names = fresh.slice(0, 3).map((s) => s.headline).join('\n');
    CapacitorNotifications.schedule([{
      id: hash(fresh.map((s) => s.id).join()), title: fresh.length + ' big new stories on pullquote',
      body: fresh[0].headline, largeBody: names, autoCancel: true,
    }]);
  }
}

async function checkWatchlist(prefs) {
  const list = (prefs.watchlist || []).slice(0, 10);
  if (!list.length) return;
  const last = kv('watchCheckedAt', 0);
  if (Date.now() - last < 3 * 3600 * 1000) return; // every 3 hours at most
  setKv('watchCheckedAt', Date.now());
  const state = kv('watchState', {});
  const headers = { Accept: 'application/vnd.github+json' };
  for (const w of list) {
    const repo = w.repo;
    try {
      const info = await getJson('https://api.github.com/repos/' + repo, headers);
      let rel = null;
      try { rel = await getJson('https://api.github.com/repos/' + repo + '/releases/latest', headers); } catch (e) { rel = null; }
      const prev = state[repo];
      const stars = info.stargazers_count || 0;
      const tag = rel && rel.tag_name ? rel.tag_name : null;
      if (prev) {
        if (tag && tag !== prev.tag) {
          CapacitorNotifications.schedule([{ id: hash(repo + tag), title: repo + ' released ' + tag, body: (rel.name || tag) + ' is out.', autoCancel: true }]);
        }
        const jump = stars - (prev.stars || 0);
        if (jump >= Math.max(50, (prev.stars || 0) * 0.1)) {
          CapacitorNotifications.schedule([{ id: hash(repo + 'stars' + stars), title: repo + ' is taking off', body: '+' + jump + ' stars since the last check, now ' + stars + '.', autoCancel: true }]);
        }
      }
      state[repo] = { stars: stars, tag: tag || (prev && prev.tag) || null, checkedAt: Date.now() };
    } catch (e) {
      console.warn('watch check failed for ' + repo + ': ' + e);
    }
  }
  setKv('watchState', state);
}

addEventListener('check', async (resolve, reject) => {
  try {
    const prefs = kv('prefs', {});
    await checkStories(prefs);
    await checkWatchlist(prefs);
    resolve();
  } catch (e) {
    console.error('pullquote check failed: ' + e);
    reject(e);
  }
});

addEventListener('setPrefs', (resolve, reject, args) => {
  try {
    setKv('prefs', (args && args.prefs) || {});
    resolve({ ok: true });
  } catch (e) {
    reject(e);
  }
});

// Lets the app (and the phone check) trigger a run right away.
addEventListener('checkNow', async (resolve, reject) => {
  try {
    setKv('watchCheckedAt', 0);
    const prefs = kv('prefs', {});
    await checkStories(prefs);
    await checkWatchlist(prefs);
    resolve({ ok: true });
  } catch (e) {
    reject(e);
  }
});
