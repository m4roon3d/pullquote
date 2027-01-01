# pullquote

**The daily read on the open-source automation boom.** pullquote turns trending GitHub repositories into a daily tech news edition, covering AI agents, social media automation, content and growth bots, local AI, workflow automation, DevOps, release management, mobile apps and web apps.

Each repository becomes a 60-second story: what it does in plain English, how it compares with paid tools, **Field Notes** distilled from the project's own issues (what developers praise, where they hit friction), and a **Review Scorecard** (verdict, setup effort, star velocity, freshness, licence).

It is a static site. No server, no build step, free on GitHub Pages. The same code ships as an Android app.

## Features

- **Front page:** lead story, featured dispatches and a Rising Radar of repos under 500 stars.
- **Desks:** All, AI Agents, Social Automation, Content & Growth Bots, Local AI, Workflows, DevOps, Release Management, Mobile Apps, Web Apps.
- **Filters and search:** filter by verdict and setup effort; instant search across headlines, repos and summaries.
- **Story reader:** shareable links (`#/story/<id>`), Save for Later (kept in `localStorage`), Copy Tech Brief.
- **Scan any repo:** paste a GitHub URL and get a story on the spot. Without a key you get an automatic draft built from the README and issues. Add your own **Gemini** or **OpenAI-compatible** key for an AI-written story. Keys stay in your browser's `localStorage` and are sent only to the provider you pick.
- **Hourly scanner:** a GitHub Actions workflow searches GitHub every hour, reads READMEs and issues, updates the day's edition and commits `feed.json`.
- **Past editions:** each day's edition is kept in `editions/` for 120 days. Tap the date at the top to read an earlier day; search covers past editions too.
- **Watchlist:** Follow a repo from its story (or add one by link) to see its stars since you followed and its latest release.
- **Lookalike guard:** the scanner flags repos named after a known product or project but not from its makers (young account, burst of new repos, a `*.github.io` landing page). They get a red *Possible lookalike* label and a caution in the story. Known names live in `scripts/brands.json`.
- **Beyond GitHub:** trending models and apps on Hugging Face and the best Show HN posts of the last three days, on the front page.
- **Light and dark themes** that follow your device until you pick one, keyboard shortcuts, responsive from phone to desktop.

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

## Android app (and iPhone later)

The app is this same site wrapped with [Capacitor](https://capacitorjs.com), so one codebase serves the web, Android and, later, iOS.

- **Install:** open the repository's **Releases** page on your phone, download `pullquote.apk` and open it. Each new build installs over the last one, as long as it is signed with the same key.
- **Daily edition:** the app reads the live `feed.json` (GitHub Pages and GitHub, whichever is newer), so each hourly update shows up without a new APK. Pull down on the front page to check now; it also checks every 5 minutes while open and when you come back. An update that lands while you're reading waits behind a **New stories** button. It keeps the last edition for reading offline and tries again when you're back online.
- **Alerts:** the bell opens Alerts & watchlist. Turn on notifications for big new stories (they lead the edition or gain 150+ stars a day) in the sections you pick. Watched repos notify on a new release or a sudden jump in stars. A background check runs about every 30 minutes; Android decides the exact times.
- **Home screen widget:** long-press the home screen, pick Widgets, then *pullquote headlines*. It shows the top three stories; tap one to open it, or tap the time to refresh.
- **In the app:** the back button closes the open panel, then the story, then leaves the app. GitHub and project links open in the phone's browser. Scan keys stay on the phone.

`.github/workflows/android.yml` builds the APK on every pull request and push to `main`, installs it on an emulated phone to check the main screens (screenshots go to the `phone-shots` branch), and on `main` publishes it as the latest release. Hourly edition commits don't trigger it.

### Your signing key

Until you add a key, APKs are signed with the test key in `android/app/test-signing.jks`. That's fine for trying the app, but anyone can sign with it. Add your own once, then uninstall the test build one last time:

1. On a computer with Java, make a key and choose a password:
   ```
   keytool -genkeypair -keystore pullquote.jks -storetype PKCS12 -alias pullquote -keyalg RSA -keysize 4096 -validity 36500 -dname "CN=pullquote"
   ```
2. Copy it as text (PowerShell): `[Convert]::ToBase64String([IO.File]::ReadAllBytes("pullquote.jks")) | Set-Clipboard`
3. In **Settings → Secrets and variables → Actions**, add `PULLQUOTE_KEYSTORE_B64` (the copied text) and `PULLQUOTE_KEY_PASSWORD`. Add `PULLQUOTE_KEY_ALIAS` only if you used an alias other than `pullquote`.
4. Run **Actions → Build Android APK → Run workflow** on `main`. Keep `pullquote.jks` safe: every future update must be signed with it.

### Build it yourself

Needs Node 24+, JDK 21 and the Android SDK.

```sh
npm install
npm run android:sync      # copies the site into www/ and syncs the Android project
npm run android:open      # opens Android Studio
```

### iPhone later

On a Mac with Xcode: `npx cap add ios`, then `node scripts/build-www.mjs && npx cap sync ios` and `npx cap open ios`. `assets/js/native.js` already handles both platforms. Installing on an iPhone needs an Apple Developer account.

## The daily scanner

`.github/workflows/daily-scan.yml` runs every hour at :17 UTC (:47 IST). GitHub's own scheduler hasn't started it reliably, so each run also waits for the next :17 and queues the following run itself (the `next` job); a timed run skips if the edition is under 35 minutes old, so the cron and the chain never double up. It can also be started by hand from the Actions tab (tick *dry run* to only print the picks). Each run refreshes one rolling edition per day (India time): stories filed earlier that day can stay, new breakouts come in, and the rest of the week's stories stay out for 7 days. AI-written stories from earlier in the day are kept with fresh numbers, so a model writes about each repo at most once a day. A run takes about 8 minutes; the repository is public, so GitHub Actions minutes are free.

It:

1. Searches GitHub for each desk's topics (`scripts/desks.json`): new breakouts, established movers and small repos for the Rising Radar.
2. Ranks by star velocity. Day-over-day velocity comes from `data/history.json`; until a repo has a day of history, its lifetime average is used (discounted for older repos).
3. Picks up to 14 stories, at least one per desk, at most three per desk, skipping repos covered on the previous 7 days (`data/covered.json`) and anything matching `excludeKeywords`.
4. Reads each README and its most-reacted and most-discussed issues, writes the story, then commits `feed.json` and `data/` and republishes the site. Day-over-day star velocity uses `data/history.json`, which keeps a star count about every 6 hours.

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
assets/js/native.js        app-only glue (live feed, back button, links, alerts)
runners/pullquote.js       background check for alerts (Capacitor Background Runner)
editions/                  past editions and editions/index.json for search
scripts/beyond.mjs         Hugging Face trending and Show HN
scripts/brands.json        names used by the lookalike guard
android/                   Capacitor Android project
capacitor.config.json      app id and settings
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
