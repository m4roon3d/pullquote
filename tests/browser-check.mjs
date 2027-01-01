// Browser check: phone + desktop, light + dark, reader, search, filters, scan (GitHub and Gemini mocked).
// Run: npx serve -l 4173 . & node tests/browser-check.mjs   (needs playwright + a browser)

import fs from 'node:fs';

import { chromium } from 'playwright';

const BASE = process.env.BASE || 'http://localhost:4173/';
const OUT = process.env.OUT || 'qa-shots';
fs.mkdirSync(OUT, { recursive: true });
const mock = (f) => fs.readFileSync('tests/fixtures/' + f, 'utf8');
const errors = [];
const results = [];
process.on('exit', () => { fs.writeFileSync(OUT + '/results.txt', results.join('\n') + '\n' + (errors.length ? 'ERRORS:\n' + errors.join('\n') : 'No page errors') + '\n'); });
const ok = (name, cond, extra = '') => { results.push(`${cond ? 'PASS' : 'FAIL'} ${name} ${extra}`); };

const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });

async function setup(ctxOpts, { gemini = false } = {}) {
  const ctx = await browser.newContext(ctxOpts);
  // Pin the edition to the launch fixture so the checks don't depend on the hourly scan.
  ctx.feedBody = mock('feed.json');
  await ctx.route(/\/feed\.json(\?.*)?$/, (route) => route.fulfill({ status: 200, body: ctx.feedBody, contentType: 'application/json' }));
  await ctx.route('https://api.github.com/**', (route) => {
    const u = route.request().url();
    if (u.includes('/readme')) return route.fulfill({ status: 200, body: mock('readme.md'), contentType: 'text/plain' });
    if (u.includes('/search/issues')) return route.fulfill({ status: 200, body: mock('issues.json'), contentType: 'application/json' });
    if (/\/repos\/[^/]+\/[^/]+$/.test(u)) return route.fulfill({ status: 200, body: mock('repo.json'), contentType: 'application/json' });
    return route.fulfill({ status: 404, body: '{}' });
  });
  await ctx.route('https://generativelanguage.googleapis.com/**', (route) => {
    const issues = JSON.parse(mock('issues.json')).items;
    const body = {
      headline: 'The original MoneyPrinter is quiet while its sequel takes the stars',
      subhead: 'The YouTube Shorts generator that started the faceless-video craze has not been pushed since March.',
      hook: 'MoneyPrinter proved the idea. Its successor now gets the attention.',
      dispatch: ['Paragraph one about what it does.', 'Paragraph two about how it compares.'],
      desk: 'growth', verdict: 'Hype Alert', setup: 'Moderate', tags: ['shorts'],
      fieldNotes: { praise: [{ text: 'A real request', issue: issues[0].number }], friction: [{ text: 'An invented one', issue: 999999 }] },
    };
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(body) }] } }] }) });
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${ctxOpts.viewport.width}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/fonts\.g/.test(m.text())) errors.push(`${ctxOpts.viewport.width} console: ${m.text()}`); });
  if (gemini) await page.addInitScript(() => localStorage.setItem('pullquote.settings', JSON.stringify({ provider: 'gemini', apiKey: 'test-key', model: '', baseUrl: '', githubToken: '' })));
  return { ctx, page };
}

// A newer edition: one extra story and a later timestamp.
function newerFeed() {
  const f = JSON.parse(mock('feed.json'));
  f.edition.generatedAt = new Date().toISOString();
  f.stories.push({ ...f.stories[1], id: 'fresh-story', repo: 'example/fresh', headline: 'A fresh story from the next hourly scan', rank: 99 });
  return JSON.stringify(f);
}
async function pullDown(page) {
  await page.evaluate(async () => {
    const t = (y) => new Touch({ identifier: 1, target: document.body, clientX: 180, clientY: y });
    const fire = (type, y) => window.dispatchEvent(new TouchEvent(type, { touches: y == null ? [] : [t(y)], changedTouches: [t(y ?? 400)], bubbles: true, cancelable: true }));
    fire('touchstart', 120);
    for (let y = 140; y <= 420; y += 40) fire('touchmove', y);
    fire('touchend', null);
  });
}

const shot = (page, name, full = false) => page.screenshot({ path: `${OUT}/${name}.png`, fullPage: full });

// ---------- desktop ----------
{
  const { ctx, page } = await setup({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await page.goto(BASE);
  await page.waitForSelector('.hero h2');
  await page.evaluate(() => document.fonts.ready);
  ok('hero renders', (await page.textContent('.hero h2')).includes('Browser Use'));
  ok('featured count', (await page.$$('#featured .card')).length === 9);
  ok('radar count', (await page.$$('#radar li')).length === 7);
  await shot(page, 'desk-front');
  await shot(page, 'desk-front-full', true);

  // desks
  await page.click('.tab[data-desk="local"]');
  ok('local desk filters', (await page.textContent('.hero h2')).includes('Ollama'), await page.textContent('.hero h2'));
  await page.click('.tab[data-desk="all"]');

  // filters
  await page.click('#btn-filters');
  await page.click('.chip[data-value="Hype Alert"]');
  ok('verdict filter', (await page.textContent('.hero h2')).includes('MoneyPrinterTurbo'));
  await shot(page, 'desk-filters');
  await page.click('#f-clear');
  await page.click('#f-done');

  // reader
  await page.click('.hero h2 a');
  await page.waitForSelector('#reader[open] .field-notes');
  ok('reader hash', page.url().includes('#/story/browser-use-browser-use'));
  ok('field note links', (await page.$$('#reader .fn-col a.cite')).length >= 5);
  await shot(page, 'desk-reader');
  await page.evaluate(() => { document.querySelector('#reader').scrollTop = 900; });
  await shot(page, 'desk-reader-notes');
  await page.keyboard.press('j');
  ok('j next story', (await page.textContent('#r-headline')).includes('CrewAI'));
  await page.keyboard.press('b');
  ok('b saves', (await page.textContent('#saved-count')) === '1');
  await page.click('[data-action="brief"]');
  await page.waitForSelector('.toast.show');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  ok('esc closes reader', !(await page.$('#reader[open]')) && !page.url().includes('#/story'));

  // search
  await page.keyboard.press('/');
  await page.fill('#q', 'ollama');
  await page.waitForTimeout(100);
  const n = (await page.$$('#results li[role="option"]')).length;
  ok('search finds', n >= 2, `${n} results`);
  await shot(page, 'desk-search');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#reader[open]');
  ok('search enter opens', (await page.textContent('#r-headline')).length > 10);
  await page.keyboard.press('Escape');

  // guide + theme
  await page.keyboard.press('?');
  await page.waitForSelector('#guide[open]');
  await shot(page, 'desk-guide');
  await page.keyboard.press('Escape');
  await page.keyboard.press('d');
  ok('dark mode', (await page.getAttribute('html', 'data-theme')) === 'dark');
  await page.waitForTimeout(300);
  await shot(page, 'desk-front-dark');
  await page.click('.card h3 a');
  await page.waitForSelector('#reader[open]');
  await page.evaluate(() => { document.querySelector('#reader').scrollTop = 900; });
  await shot(page, 'desk-reader-dark');
  await page.keyboard.press('Escape');

  // saved drawer
  await page.click('#btn-saved');
  await page.waitForSelector('#saved[open] .saved-item');
  await shot(page, 'desk-saved-dark');
  await page.keyboard.press('Escape');

  // scan without key
  await page.click('#btn-scan');
  await page.fill('#scan-url', 'https://github.com/FujiwaraChoki/MoneyPrinter');
  await page.click('#scan-go');
  await page.waitForSelector('.scan-card', { timeout: 10000 });
  ok('scan heuristic', (await page.textContent('.scan-card h3')).length > 10, await page.textContent('.scan-card h3'));
  await shot(page, 'desk-scan-dark');
  await page.click('.scan-card a.btn');
  await page.waitForSelector('#reader[open]');
  ok('scan story opens', (await page.textContent('.provenance')).includes('Automatic draft'));
  await shot(page, 'desk-scan-story-dark');
  ok('how to use steps', (await page.$$('#reader .ht-steps li')).length >= 1);
  await page.evaluate(() => document.querySelector('#reader .howto').scrollIntoView());
  await shot(page, 'desk-howto-dark');
  await page.keyboard.press('Escape');
  ok('your scans section', !(await page.isHidden('#your-scans')));
  await ctx.close();
}

// ---------- desktop with Gemini key ----------
{
  const { ctx, page } = await setup({ viewport: { width: 1280, height: 860 } }, { gemini: true });
  await page.goto(BASE);
  await page.waitForSelector('.hero h2');
  await page.keyboard.press('s');
  await page.waitForSelector('#scan[open]');
  ok('scan hint shows AI', (await page.textContent('#scan-mode')).includes('Gemini'));
  await page.fill('#scan-url', 'FujiwaraChoki/MoneyPrinter');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.scan-card');
  ok('AI headline used', (await page.textContent('.scan-card h3')).includes('original MoneyPrinter'));
  await page.click('.scan-card a.btn');
  await page.waitForSelector('#reader[open]');
  ok('AI provenance', (await page.textContent('.provenance')).includes('gemini'));
  ok('invented issue not linked', (await page.$$('#reader .fn-col.friction a.cite')).length === 0);
  await shot(page, 'desk-scan-ai-story');
  await page.evaluate(() => document.querySelector('#reader .howto').scrollIntoView());
  await shot(page, 'desk-howto');
  await page.click('#reader .code .copy');
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('Command copied'), null, { timeout: 4000 }).catch(() => {});
  ok('copy command toast', (await page.textContent('#toast')).includes('Command copied'));
  await ctx.close();
}

// ---------- phones ----------
for (const [w, h] of [[390, 844], [360, 740]]) {
  const { ctx, page } = await setup({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto(BASE);
  await page.waitForSelector('.hero h2');
  await page.evaluate(() => document.fonts.ready);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  ok(`${w} no sideways scroll`, overflow <= 0, `overflow ${overflow}`);
  await shot(page, `phone${w}-front`);
  await shot(page, `phone${w}-front-full`, true);
  if (w === 390) {
    // Pull down to refresh: same edition, then a newer one.
    await pullDown(page);
    await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('up to date'), null, { timeout: 5000 }).catch(() => {});
    ok('pull: up to date', (await page.textContent('#toast')).includes('up to date'));
    ctx.feedBody = newerFeed();
    await pullDown(page);
    await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('1 new story'), null, { timeout: 5000 }).catch(() => {});
    ok('pull: new story arrives', (await page.textContent('#toast')).includes('1 new story'));
    ok('pull: new story on the page', (await page.textContent('#front')).includes('A fresh story from the next hourly scan'));
    // While scrolled down, an automatic update waits behind the New stories button.
    ctx.feedBody = mock('feed.json').replace('"generatedAt": "', '"generatedAt": "2099-');
    await page.evaluate(() => window.scrollTo(0, 1200));
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.waitForSelector('#new-pill:not([hidden])', { timeout: 5000 }).catch(() => {});
    ok('new stories button shows', !(await page.isHidden('#new-pill')));
    await shot(page, 'phone390-new-pill');
    await page.tap('#new-pill');
    await page.waitForTimeout(600);
    ok('new stories button applies the update', await page.isHidden('#new-pill'));
    ctx.feedBody = mock('feed.json');
    await page.evaluate(() => window.scrollTo(0, 0));
  }
  await page.tap('.hero h2 a');
  await page.waitForSelector('#reader[open]');
  await shot(page, `phone${w}-reader`);
  await page.evaluate(() => { document.querySelector('#reader').scrollTop = 1100; });
  await shot(page, `phone${w}-reader-notes`);
  await page.evaluate(() => { document.querySelector('#reader').scrollTop = 99999; });
  await shot(page, `phone${w}-reader-score`);
  await page.tap('#reader [data-close]');
  await page.tap('#btn-filters');
  await shot(page, `phone${w}-filters`);
  await page.tap('#f-done');
  await page.tap('#btn-scan');
  await page.waitForSelector('#scan[open]');
  await page.tap('#settings summary');
  await shot(page, `phone${w}-scan`);
  await page.fill('#scan-url', 'FujiwaraChoki/MoneyPrinter');
  await page.tap('#scan-go');
  await page.waitForSelector('.scan-card', { timeout: 10000 });
  await page.tap('.scan-card a.btn');
  await page.waitForSelector('#reader[open] .howto');
  await page.evaluate(() => document.querySelector('#reader .howto').scrollIntoView());
  const rOverflow = await page.evaluate(() => { const r = document.querySelector('#reader'); return r.scrollWidth - r.clientWidth; });
  ok(`${w} reader no sideways scroll with code`, rOverflow <= 0, `overflow ${rOverflow}`);
  await page.waitForTimeout(500);
  await shot(page, `phone${w}-howto`);
  await ctx.close();
}

await browser.close();
console.log(results.join('\n'));
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'No page errors');
