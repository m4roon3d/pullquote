// localStorage wrapper. Everything stays in this browser.

const P = 'pullquote.';

function read(key, fallback) {
  try {
    const v = localStorage.getItem(P + key);
    return v == null ? fallback : JSON.parse(v);
  } catch {
    return fallback;
  }
}
function write(key, value) {
  try {
    localStorage.setItem(P + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export const store = {
  theme: () => read('theme', null),
  setTheme: (t) => write('theme', t),

  saved: () => read('saved', []),
  isSaved: (id) => read('saved', []).some((s) => s.id === id),
  toggleSaved(story) {
    const list = read('saved', []);
    const i = list.findIndex((s) => s.id === story.id);
    if (i >= 0) list.splice(i, 1);
    else list.unshift({ id: story.id, headline: story.headline, repo: story.repo, desk: story.desk, savedAt: new Date().toISOString() });
    write('saved', list);
    return i < 0;
  },
  removeSaved(id) {
    write('saved', read('saved', []).filter((s) => s.id !== id));
  },

  scans: () => read('scans', []),
  addScan(story) {
    const list = read('scans', []).filter((s) => s.id !== story.id);
    list.unshift(story);
    write('scans', list.slice(0, 40));
  },
  removeScan(id) {
    write('scans', read('scans', []).filter((s) => s.id !== id));
  },

  // Watchlist: repos the reader follows, with the stars when they started following.
  watchlist: () => read('watchlist', []),
  isWatching: (repo) => read('watchlist', []).some((w) => w.repo.toLowerCase() === String(repo).toLowerCase()),
  watch(repo, stars = null) {
    const list = read('watchlist', []).filter((w) => w.repo.toLowerCase() !== repo.toLowerCase());
    list.unshift({ repo, addedAt: new Date().toISOString(), starsAtAdd: stars });
    write('watchlist', list.slice(0, 30));
  },
  unwatch(repo) {
    write('watchlist', read('watchlist', []).filter((w) => w.repo.toLowerCase() !== repo.toLowerCase()));
  },

  // Alerts (Android app): big new stories in the chosen desks.
  alerts: () => read('alerts', { enabled: false, desks: [] }),
  setAlerts: (a) => write('alerts', a),

  settings: () => read('settings', { provider: 'gemini', model: '', baseUrl: '', apiKey: '', githubToken: '', remember: true }),
  setSettings: (s) => write('settings', s),
  clearKeys() {
    const s = read('settings', {});
    write('settings', { ...s, apiKey: '', githubToken: '' });
  },
};
