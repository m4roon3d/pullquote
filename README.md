# pullquote

**The daily read on the open-source automation boom.** pullquote turns trending GitHub repositories into a daily tech news edition, covering AI agents, social media automation, content and growth bots, local AI and workflow automation.

Each repository becomes a 60-second story: what it does in plain English, how it compares with paid tools, **Field Notes** distilled from the project's own issues (what developers praise, where they hit friction), and a **Review Scorecard** (verdict, setup effort, star velocity, freshness, licence).

It is a static site. No server, no build step, free on GitHub Pages.

## Features

- **Front page:** lead story, featured dispatches and a Rising Radar of repos under 500 stars.
- **Desks:** All, AI Agents, Social Automation, Content & Growth Bots, Local AI, Workflows.
- **Filters and search:** filter by verdict and setup effort; instant search across headlines, repos and summaries.
- **Story reader:** shareable links (`#/story/<id>`), Save for Later (kept in `localStorage`), Copy Tech Brief.
- **Scan any repo:** paste a GitHub URL and get a story on the spot. Without a key you get an automatic draft built from the README and issues. Add your own **Gemini** or **OpenAI-compatible** key for an AI-written story. Keys stay in your browser's `localStorage` and are sent only to the provider you pick.
- **Daily scanner:** a GitHub Actions workflow searches GitHub every morning, reads READMEs and issues, writes the edition and commits `feed.json`.
- **Light and dark themes**, keyboard shortcuts, responsive from phone to desktop.

### Keyboard

| Key | Action |
| --- | --- |
| `/` | Search |
| `d` | Light or dark |
| `s` | Scan a repo |
| `j` / `k` | Next or previous story |
| `b` | Save the open story |
| `?` | Guide |
| `Esc` | Close |

## Run it locally

```sh
npx serve -l 4173 .
```

Open http://localhost:4173. Any static server works; ES modules need `http://`, not `file://`.

## Deploy to GitHub Pages

1. Push to a GitHub repository.
2. In **Settings → Pages**, set **Source** to **GitHub Actions**.
3. Push to `main`. `.github/workflows/pages.yml` checks `feed.json` and publishes the site.

## The daily scanner

`.github/workflows/daily-scan.yml` runs every day at 01:17 UTC (06:47 IST) and can be started by hand from the Actions tab (tick *dry run* to only print the picks).

It:

1. Searches GitHub for each desk's topics (`scripts/desks.json`): new breakouts, established movers and small repos for the Rising Radar.
2. Ranks by star velocity. Day-over-day velocity comes from `data/history.json`; until a repo has a day of history, its lifetime average is used (discounted for older repos).
3. Picks up to 10 stories, at least one per desk, at most three per desk, skipping repos covered in the last 7 days (`data/covered.json`) and anything matching `excludeKeywords`.
4. Reads each README and its most-reacted and most-discussed issues, writes the story, then commits `feed.json` and `data/` and republishes the site.

**AI writing is optional.** Add one of these as a repository secret (Settings → Secrets and variables → Actions):

| Secret | Effect |
| --- | --- |
| `GEMINI_API_KEY` | Stories written with Gemini (`gemini-flash-latest` by default) |
| `OPENAI_API_KEY` | Stories written with OpenAI (`gpt-5-mini` by default) |

Optional repository variables: `AI_MODEL` to pick a model, `OPENAI_BASE_URL` for any OpenAI-compatible API. Without a key, the scanner still publishes automatic drafts.

Run it yourself with `GITHUB_TOKEN=... node scripts/daily-scan.mjs` (Node 20+).

### Honesty rules

- Field Notes come only from the issues the scanner read, each linked to its issue. The model may not cite an issue it was not given; such notes lose their link.
- Model output that fails validation falls back to the automatic draft.
- `scripts/check-feed.mjs` runs before every publish and blocks a malformed edition.

## Project layout

```
index.html                 page shell
assets/css/app.css         editorial design system (light + dark)
assets/js/app.js           front page, reader, search, drawers, shortcuts
assets/js/core.js          shared story engine (browser + Node)
assets/js/github.js        GitHub REST helpers
assets/js/llm.js           Gemini / OpenAI-compatible calls
assets/js/store.js         localStorage
feed.json                  today's edition
scripts/daily-scan.mjs     the daily scanner
scripts/desks.json         desks, topics and scanner settings
scripts/check-feed.mjs     feed validator
data/                      star history and coverage log
tests/                     unit tests and the phone/desktop browser check
```

## Tests

```sh
node --test tests/*.test.mjs     # story engine
node scripts/check-feed.mjs      # feed.json
```

`.github/workflows/browser-check.yml` runs the phone and desktop checks with Playwright (GitHub and Gemini mocked) and saves screenshots to the `qa-shots` branch.

## The launch edition

The first `feed.json` was written by hand from GitHub data pulled on December 31, 2026: repository facts, READMEs and issues. Stars and dates are as GitHub reported them that day. From the first scheduled run, the scanner replaces it.

## License

MIT. Covered projects belong to their authors; pullquote is not affiliated with GitHub or any project it covers.
