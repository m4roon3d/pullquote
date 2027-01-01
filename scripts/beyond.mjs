// "Beyond GitHub": trending on Hugging Face and the best recent Show HN posts.
// Both APIs are public and need no key. Any failure returns an empty list so the scan goes on.

const UA = { 'User-Agent': 'pullquote-scanner (+https://github.com/m4roon3d/pullquote)' };

async function json(url, ms = 15000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { headers: UA, signal: ctl.signal });
    if (!res.ok) throw new Error(`${res.status} from ${new URL(url).host}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

const clean = (s, n = 140) => String(s || '').replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '').replace(/\s+/g, ' ').trim().slice(0, n);

export async function huggingFace(log = () => {}) {
  const out = [];
  const kinds = [
    ['model', 'https://huggingface.co/api/models?sort=trendingScore&direction=-1&limit=8', (id) => `https://huggingface.co/${id}`],
    ['space', 'https://huggingface.co/api/spaces?sort=trendingScore&direction=-1&limit=6', (id) => `https://huggingface.co/spaces/${id}`],
  ];
  for (const [kind, url, link] of kinds) {
    try {
      const items = await json(url);
      for (const m of items || []) {
        if (!m?.id || typeof m.id !== 'string') continue;
        out.push({
          kind, id: m.id, url: link(m.id),
          likes: m.likes ?? null, downloads: m.downloads ?? null,
          task: clean(m.pipeline_tag || m.sdk || '', 40) || null,
        });
      }
    } catch (e) {
      log('Hugging Face', kind, 'failed:', e.message);
    }
  }
  return out;
}

export async function showHN(log = () => {}, now = Date.now()) {
  const since = Math.floor(now / 1000) - 3 * 86400;
  try {
    const r = await json(`https://hn.algolia.com/api/v1/search?tags=show_hn&numericFilters=created_at_i>${since},points>15&hitsPerPage=30`);
    return (r.hits || [])
      .filter((h) => h.objectID && h.title)
      .sort((a, b) => (b.points || 0) - (a.points || 0))
      .slice(0, 8)
      .map((h) => ({
        id: String(h.objectID),
        title: clean(h.title.replace(/^show hn:\s*/i, ''), 160),
        url: /^https:\/\//i.test(h.url || '') ? h.url : `https://news.ycombinator.com/item?id=${h.objectID}`,
        hnUrl: `https://news.ycombinator.com/item?id=${h.objectID}`,
        points: h.points || 0,
        comments: h.num_comments || 0,
        createdAt: h.created_at || null,
        github: /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+/i.test(h.url || ''),
      }));
  } catch (e) {
    log('Show HN failed:', e.message);
    return [];
  }
}
