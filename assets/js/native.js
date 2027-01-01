// Native shell glue for the Android (and later iOS) app built with Capacitor.
// On the website none of this runs: isNative is false and feedSources() is just 'feed.json'.

const cap = typeof window !== 'undefined' ? window.Capacitor : undefined;
export const isNative = !!cap?.isNativePlatform?.();
// Plugin proxies come from @capacitor/core's browser build, which the app build adds as
// assets/js/capacitor.js (scripts/build-www.mjs). The website never loads it.
const plugins = {};
function plugin(name) {
  if (!isNative) return undefined;
  const core = window.capacitorExports;
  if (name === 'SystemBars') return core?.SystemBars;
  if (!plugins[name] && core?.registerPlugin) plugins[name] = core.registerPlugin(name);
  return plugins[name] || cap?.Plugins?.[name];
}

// Where the app reads today's edition. The website serves its own feed.json; the app reads the
// live site first so the daily scan shows up without a new APK, then GitHub, then the copy it shipped with.
const LIVE_FEEDS = [
  'https://m4roon3d.github.io/pullquote/feed.json',
  'https://raw.githubusercontent.com/m4roon3d/pullquote/main/feed.json',
];
const CACHE_KEY = 'pullquote.feedCache';

async function getJson(url, timeoutMs) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    // A changing query skips GitHub's CDN cache, which can hold an old edition for ~10 minutes.
    const busted = url + (url.includes('?') ? '&' : '?') + 't=' + Math.floor(Date.now() / 30000);
    const res = await fetch(busted, { cache: 'no-store', signal: ctl.signal });
    if (!res.ok) throw new Error(String(res.status));
    const feed = await res.json();
    if (!Array.isArray(feed?.stories)) throw new Error('bad feed');
    return feed;
  } finally {
    clearTimeout(t);
  }
}

const stamp = (f) => String(f?.edition?.generatedAt || f?.edition?.date || '');

function cached() {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY)); } catch { return null; }
}

/**
 * Loads the newest edition it can reach.
 * Returns { feed, offline } where offline means no live copy could be fetched.
 */
export async function loadFeed() {
  if (!isNative) return { feed: await getJson('feed.json', 15000), offline: false };
  // Ask both copies at once and keep the newer one: the site can lag GitHub by a few minutes.
  const live = (await Promise.allSettled(LIVE_FEEDS.map((u) => getJson(u, 9000))))
    .filter((r) => r.status === 'fulfilled').map((r) => r.value)
    .sort((a, b) => stamp(b).localeCompare(stamp(a)));
  if (live.length) {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(live[0])); } catch {}
    return { feed: live[0], offline: false };
  }
  const saved = cached();
  let bundled = null;
  try { bundled = await getJson('feed.json', 5000); } catch {}
  const best = [saved, bundled].filter(Boolean).sort((a, b) => stamp(b).localeCompare(stamp(a)))[0];
  if (!best) throw new Error('no feed');
  return { feed: best, offline: true };
}

/* ---------- native-only behaviour ---------- */
function openExternal(url) {
  const browser = plugin('Browser');
  if (browser) browser.open({ url }).catch(() => window.open(url, '_blank'));
  else window.open(url, '_blank');
}

function syncBars() {
  const bars = plugin('SystemBars');
  if (!bars) return;
  const dark = document.documentElement.dataset.theme === 'dark';
  // DARK = light icons for a dark page, LIGHT = dark icons for a light page.
  bars.setStyle({ style: dark ? 'DARK' : 'LIGHT' }).catch(() => {});
}

// Android back button: close the top sheet first, then the story, then leave the app.
function onBack() {
  const open = [...document.querySelectorAll('dialog[open]')];
  const top = open.find((d) => d.id !== 'reader') || open.find((d) => d.id === 'reader');
  if (top) { top.close(); return; }
  const filters = document.getElementById('filters');
  if (filters && !filters.hidden) {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return;
  }
  plugin('App')?.exitApp();
}

let resumeHandler = null;
/** Called when the app comes back to the foreground after a while, to refresh the edition. */
export function onResume(fn) { resumeHandler = fn; }

if (isNative) {
  document.documentElement.classList.add('native-app');

  // Open GitHub and project links in the system browser (Custom Tabs / SFSafariViewController).
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href]');
    if (!a) return;
    const href = a.getAttribute('href');
    if (!/^https?:\/\//i.test(href)) return;
    e.preventDefault();
    e.stopPropagation();
    openExternal(href);
  }, true);

  syncBars();
  new MutationObserver(syncBars).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  const app = plugin('App');
  if (app) {
    app.addListener('backButton', onBack);
    // pullquote://story/<id> links from the home screen widget open that story.
    const openLink = (url) => {
      const m = String(url || '').match(/^pullquote:\/\/story\/([\w-]+)/);
      if (m) location.hash = `#/story/${m[1]}`;
    };
    app.addListener('appUrlOpen', ({ url }) => openLink(url));
    app.getLaunchUrl?.().then((r) => openLink(r?.url)).catch(() => {});
    let hiddenAt = 0;
    app.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) { hiddenAt = Date.now(); return; }
      if (hiddenAt && Date.now() - hiddenAt > 2 * 60 * 1000) resumeHandler?.();
    });
  }
}

/* ---------- background alerts (Android app) ---------- */
const RUNNER = 'io.github.m4roon3d.pullquote.check';
// The plugin registers natively as CapacitorBackgroundRunner.
export const canAlert = () => isNative && !!cap?.isPluginAvailable?.('CapacitorBackgroundRunner');

/** Asks Android for permission to show notifications. Resolves true when granted. */
export async function allowNotifications() {
  const br = plugin('CapacitorBackgroundRunner');
  if (!br) return false;
  try {
    const now = await br.checkPermissions();
    if (now?.notifications === 'granted') return true;
    const res = await br.requestPermissions({ apis: ['notifications'] });
    return res?.notifications === 'granted';
  } catch {
    return false;
  }
}

/** Hands the alert settings and watchlist to the background check. */
export async function syncBackground(prefs) {
  const br = plugin('CapacitorBackgroundRunner');
  if (!br) return;
  try { await br.dispatchEvent({ label: RUNNER, event: 'setPrefs', details: { prefs } }); } catch { /* next sync retries */ }
}

/** Runs the background check now (used after changing settings). */
export async function checkInBackgroundNow() {
  const br = plugin('CapacitorBackgroundRunner');
  if (!br) return;
  try { await br.dispatchEvent({ label: RUNNER, event: 'checkNow', details: {} }); } catch {}
}

/** Where the archive lives: the site itself on the web, the live site in the app. */
export const dataUrl = (p) => (isNative ? `https://m4roon3d.github.io/pullquote/${p}` : p);

/** Cache-busted JSON fetch for archive files. */
export async function fetchData(p) {
  const url = dataUrl(p);
  const res = await fetch(url + (url.includes('?') ? '&' : '?') + 't=' + Math.floor(Date.now() / 60000), { cache: 'no-store' });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}
