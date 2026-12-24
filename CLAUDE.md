# strangesongs.github.io

Personal site ("jcrtll") with a running log of books read, films watched, and live shows attended, plus links to music and other projects. Static site built from markdown by a small Node script and deployed to GitHub Pages by GitHub Actions.

## Commands

```bash
npm install            # install dependencies (ejs, nodemon)
npm run build          # generate the site into dist/
npm run watch          # rebuild on content/template/build/style/script changes
npm run serve          # preview dist/ at http://localhost:8090
npm run add            # open the add-entry form (same as the "add entry" app)
```

## How it builds and deploys

- `build.js` reads `content/` and `templates/index.html`, and writes **everything** the site serves into `dist/`: the HTML pages plus copies of `style.css`, `script.js` and `favicon.svg`.
- `dist/` is gitignored. Never commit generated HTML, and never hand-edit files in `dist/`.
- `.github/workflows/build.yml` runs on every push to `main`: `npm ci`, `npm run build`, then uploads **only `dist/`** to Pages. Nothing else in the repo (mockups, raw files, node_modules, docs) is published. Keep it that way: never change the upload path back to `.`.
- Asset URLs get a `?v=<hash>` of the static files' contents, so the CSS/JS cache-busts automatically. Don't hand-edit version strings.
- The repo itself is public on GitHub. The original pre-markdown lists (`raw files/`), early design mockups (`mockups/`) and their one-off importer (`scripts/`) were removed; they survive only in old git history (e.g. `git show <old-commit>:"raw files/viewing list.rtf"`).

## Project structure

```
content/
  YYYY/
    books.md     → "read" section
    films.md     → "watch" section
    shows.md     → "listen" section
  abandoned.md   → abandoned books/films
  about.md       → about page
  writing.md     → writing page text (shown while it has no links)
  music.md, projects.md → optional intro above those pages' lists
  places.md      → websites, theaters, disc labels, venues (form dropdowns + stats; not published)
templates/index.html   # the one EJS page layout (meta tags, nav, main)
build.js               # markdown → dist/ (pages, nav, home, stats, 404, sitemap)
stats.js               # stats page: parsing + rendering, used by build.js
places.js              # reads content/places.md
style.css              # the one stylesheet
script.js              # year-page section switching, email links
favicon.svg
tools/add-entry/       # "add entry": local form for adding entries (see below)
```

## Adding a new year

Create `content/YYYY/` with any of `books.md`, `films.md`, `shows.md`, then run `npm run build`. Years are discovered automatically: nothing in `build.js` needs editing.

## What the build generates

- `YYYY.html` for each year folder. All sections are on one page; `script.js` shows one section at a time based on the URL hash (`#books`, `#films`, `#shows`). Without JavaScript, every section is shown.
- `index.html`: three short lists, **recently read**, **recently watched** and **recently heard**, each with the newest five entries of that log (films with their cinema/location, shows with their venue), linking to the year page. If the newest year has fewer than five, earlier years fill in. No changelog-style updates on the homepage.
- `stats.html` (see below).
- `review-YYYY.html`: "year in review" for every year with dated films or shows (`review.js`): months, busiest day, longest run of days, firsts and lasts, how films were seen, cinemas, streaming, directors, repeats, venues, places visited for the first time, and books by decade and repeat authors. The current year says "so far, through <last date>". Linked from the top of the stats page and in the sitemap.
- `onthisday.json`: every dated film and show (short keys). The homepage's "on this day" section (`#on-this-day`, hidden until filled) is built in the browser by `setupOnThisDay()` in `script.js`, from that file plus the photo site's `photos.json` (`PHOTO_SITE` in `build.js`), using the visitor's date: entries from earlier years on today's exact month/day only, and photos taken on that date as text links to `#photo/<file>` on the photo site (no thumbnails). When nothing matches, the section stays hidden. Books have no dates, so they're not included.
- `404.html`: served by GitHub Pages for any missing path. It uses `<base href="/">` so its relative links work at any depth, and is marked `noindex`.
- `robots.txt` and `sitemap.xml` (every page), regenerated each build.
- `about.html`, `abandoned.html`, plus `rwl.html`, a redirect kept for old links.
- `music.html`, `projects.html`, `writing.html`: lists of outside links from `MUSIC_LINKS`, `PROJECT_LINKS` and `WRITING_LINKS` in `build.js`. Each entry is the name with its note and domain in grey after it. `WRITING_LINKS` is empty for now, so that page shows `content/writing.md`, and writing is left out of the nav and sitemap (`hideWhenEmpty`); it comes back on its own once a link is added.
- Projects is web projects only. Photography is a nav item of its own that links straight to the portfolio (an `href` in `NAV_PAGES`, same tab), with no page on this site.
- Each page gets a meta description, canonical URL, and Open Graph tags. Year pages describe their counts ("2026: 46 books read, 104 films watched, 40 shows seen.").

## Adding entries: "add entry" (`tools/add-entry/`)

The owner adds entries with a small local form instead of editing markdown by hand:

- `add entry.app` (double-click; built by `make-app.sh`, gitignored because it has this machine's repo path baked in) or `npm run add` starts `server.js`, which opens the form at `http://127.0.0.1:4719`.
- Pick book / film / show and fill in the fields. The form shows a live preview of the exact line. For shows, an optional program field goes first in the notes and an optional program link goes last, and the preview warns about instruments or roles in the performer field (`warnings()` in `entries.js`). "Where" and "venue" are dropdowns filled from `content/places.md`. Picking a website hides the format box and offers a link box; theaters and disc labels need a format. Pasting a youtube, vimeo, ubuweb (etc.) link picks the website (`SITES` in `form.html`). "+ new …" adds a place, which is saved to `places.md` in the same commit. Inputs use `data-field` instead of `name` so the browser doesn't offer its own saved entries.
- On submit, `server.js`: refuses if that content file has uncommitted changes, runs `git pull --ff-only`, inserts the line (dated entries in date order with a blank line between months; books numbered at the end; creates `content/YYYY/<kind>.md` for a new year), then commits **only that file**, plus `content/places.md` if the place is new (`add film: paprika`) and pushes. CI rebuilds the site.
- Under the form are the five latest entries, with **edit** (the raw line, checked by `checkEdited`) and **undo**. They're found from the `add …`/`edit …` commits (`recentEntries`), so keep those commit messages as they are. Each change is its own commit (`edit film: …`, `remove film: …`) and is pushed. If the entry had added a place to `places.md` that nothing else uses, the place goes (or is corrected) with it. Undoing a book renumbers the ones after it.
- All formatting rules live in `entries.js` (`formatEntry`, `insertEntry`, `newPlace`, `warnings`) and match the content conventions in this file. If the conventions change, change both.
- It listens on 127.0.0.1 only and requires a per-session token on every POST, so other websites can't post to it. It exits after 30 minutes idle or from the form's "done" button.
- No dependencies beyond Node. `--dry-run` writes the file without touching git, for testing.

## Stats page (`stats.js`)

Linked in the years line next to abandoned. Built entirely from `content/` at build time:
totals by year (with films seen in a cinema), the newest year by month, films by format, top cinemas, streaming services, show venues, most-watched directors, and repeat viewings. All plain tables, no charts.

Older years record format/location inconsistently, so `stats.js` recognizes formats, cinemas and websites **by name in any field**. Websites and theaters come from `content/places.md`; `CINEMAS` in `stats.js` merges different spellings of the same cinema. Show venues are read straight from the second field, which is why that field must always be the venue.

## Content format

Each section file has YAML frontmatter (`title`, `date`), an optional `* denotes repeat viewing` line, then entries.

- There are no `total:` lines: the build counts entries and shows the totals under the year heading ("46 books · 104 films · 40 shows", each linking to its section).
- Month headings (`### january`) are inserted automatically for dated entries.
- Text is HTML-escaped, so `&`, `<`, `>` are safe in titles and notes. Markdown links `[text](url)` work anywhere; only `http(s)` and relative URLs become links (anything else, like `javascript:`, is published as plain text). External links open in a new tab.
- `## heading` lines get an id from their text (`## contact` → `#contact`).
- Plain lines (like the abandoned intro) render as small grey text (`.note`).

### books (`content/YYYY/books.md`)

```
1. TITLE (year) author | optional notes
```

### films (`content/YYYY/films.md`)

```
* denotes repeat viewing

MM.DD TITLE (year) director | format | theater or disc label | optional notes
MM.DD TITLE (year) director | website | optional notes
MM.DD TITLE (year) director | [website](https://link) | optional notes
```

Older years (2010, 2013, part of 2014) use a numbered list instead of dates. A repeat viewing is marked by ending the line with ` *` (space, asterisk): always the **last character of the line**, after any notes.

### shows (`content/YYYY/shows.md`)

```
MM.DD PERFORMER | venue | optional notes
```

The second field is **always the venue** (`streaming` for streamed performances). Performer field rules:

- **`, `** separates the acts on a bill: `FRED FRITH, SHELLEY BURGON, MODERN CURRENT`
- **` + `** joins people playing together as one group or set: `WIL BLADES + JEFF PARKER + ROY MCCURDY JR`. This is intentional; never "correct" it to a comma.
- **` w/ `** (lowercase, with spaces) introduces guests or the featured players: `BILL FRISELL TRIO w/ LUKE BERGMAN + TIM ANGULO`
- Never ` / ` or ` | ` between acts, and no trailing "and" in lists. `/` with no spaces is part of a name (`BODY/HEAD`), as is `&` inside a group's name (`MARY HALVORSON & TOMAS FUJIWARA DUO`).
- The whole performer field is UPPERCASE (except `w/`): `MCCURDY`, not `McCURDY`. Notes are lowercase, including composer names.
- Lineups go in parentheses: `HEART TRIO (WILLIAM PARKER, COOPER MOORE, HAMID DRAKE)`.
- Names only in the performer field: no instruments or roles (`VICKI RAY`, not `VICKI RAY, PIANO`).

#### classical, new music, opera

The performer field says **who played**; the music goes in the notes.

- Headline: the ensemble, orchestra or soloist, with featured soloists after ` w/ `. Use `LA PHIL` (not `LA PHILHARMONIC`). If the program has its own name, or the evening is one work, add it after a colon: `WILD UP: THE ODES`, `LA PHIL CHAMBER MUSIC: INTIMATE SCHOENBERG`, `ECHOI: CANTO OSTINATO (VICKI RAY, GLORIA CHENG, SIDNEY HOPSON, TIM FEENEY, JONATHAN HEPFER)`.
- Notes start with the program, lowercase: `composer: work`, `, ` between works by the same composer, `; ` between composers (`mendelssohn: string octet, op. 20; nielsen: string quartet no. 1, op. 13`). If the work is already in the headline, the notes give just the composer (`simeon ten holt`). If you only know the composers, `pieces by samuel adams, nico muhly`.
- Then the conductor (`conducted by gustavo dudamel`), then singers or guests not in the headline (`with christine goerke (brünnhilde), …`), then anything else (series, festival, co-presenters, links), all separated by `; `.
- Opera works the same way: the company or orchestra leads, then the work (`LA PHIL: DIE WALKÜRE, ACT 1`, `OPERA NORTH: DAS RHEINGOLD`), and the notes start with the composer (`wagner`). Co-producers are joined with ` + `. The headline is all the homepage and "on this day" show, so it has to say who played.
- List the works when the program is known. If the venue publishes a program page (la phil does), link to it last in the notes: `[program](https://…)`. The log is for reference, so detailed notes are fine. If the venue's listing gives a different date from the log, trust the listing. A recording is `[performance link](https://…)`.
- A named series, festival or tribute whose performers change can lead instead (`GREEN UMBRELLA NEW MUSIC SERIES`, `MORTON FELDMAN CENTENNIAL MARATHON (…)`), with the program in the notes as above.
- In "add entry", the **program** field fills the start of the notes, **program link** adds the `[program](…)` link at the end, and the preview warns when the performer field has an instrument or "conductor" in it.

### abandoned (`content/abandoned.md`)

Same numbered-list format as books.

## Content conventions

- Titles and performers in UPPERCASE; authors, directors, formats, venues, and notes in lowercase.
- All other site text (intro, about, nav, notes, labels) is lowercase, always, including names and places ("koreatown, los angeles").
- Formats in lowercase: `dcp`, `35mm`, `16mm`, `4k restoration`, `digital`, `blu-ray`, `dvd`. Only for theaters and discs.
- Anything watched online is just the website, with no format: `criterion channel`, `kanopy`, `[youtube](https://…)`. A link goes on the website's name, not in the notes. Never write `streaming | youtube`. If you don't know the website, write `streaming` alone. (2013 still uses the old `streaming | netflix` form; the stats read both. In the 2013 list, `criterion` is the disc label.)
- On a plane: `<airline> flight` (`united flight`). Never `home`.
- For discs watched at home, the location field is the disc's label: `dvd | criterion collection`, `dvd | new yorker video`, `blu-ray | arrow video`. Don't write "home" or "home viewing": anything without a cinema is already counted as home viewing. A disc projected at a venue takes the venue instead (`dvd | video archives cinema club @ los feliz theater`).
- Use these canonical venue names (most common):
  - `2220 arts + archives` (for lightstruck screenings there, always `2220 arts + archives | presented by lightstruck`, with the venue as the location and lightstruck in the notes)
  - `walt disney concert hall`
  - `egyptian theater`, `aero theater`, `los feliz 3`, `new beverly cinema`, `alamo drafthouse`, `regency theater`
  - `academy museum` (or `ted mann theater @ academy museum`)
  - `philosophical research society` (not `prs`)
  - `brain dead studios`, `barnsdall gallery theater`, `zebulon`, `lodge room`, `redcat`, `the wallis`
- Section display names: books → "read", films → "watch", shows → "listen". In the nav, sections are listed by file name (books/films/shows).

## Design

- As plain as possible, and the owner edits `style.css` by hand. Keep it short: plain selectors, plain values, no variables, no web fonts, no media queries, no animation. Prefer deleting a rule to adding one.
- One font (Georgia), one text size plus small grey text and the site name. Black on white, links red. No bars, cards, boxes, rules or icons.
- One column. The nav is one line of links; pages in the log (years, abandoned, stats) get a second line with every year. The same markup serves phones, where the lines wrap.
- Classes: `.name` (site name), `.current` (where you are), `.totals`, `.entries` (lists with a date or number), `.date`, `.where`, `.note`. `.log` marks the sections `script.js` switches between.
- Titles and performers show in capitals, exactly as typed in the markdown.
- **Works without JavaScript.** `script.js` only shows one section at a time on year pages (without it, every section shows), assembles the email links, and fills in "on this day". Keep new features working without it.
- **The email address never appears in the HTML.** Email links are `<a class="email-link" data-user data-domain href="about.html#contact">`; `script.js` builds the `mailto:` at runtime, and without JavaScript the link goes to the about page, which spells the address out in words. The parts are `EMAIL_USER` / `EMAIL_DOMAIN` in `build.js`. Don't write the plain address into content or templates.

## Photography

The portfolio is a separate repo, `whatwesee` (https://github.com/strangesongs/whatwesee), published at https://whatweseeiswhatweare.com/ by its own Pages deployment. The "photography" item in the nav links there directly. Do not add photos or gallery code to this repo.

## Repo rules

- Site name: "jcrtll" (`SITE_NAME` in `build.js`, the only place it is set).
- Outside links and their one-line notes live in `MUSIC_LINKS`, `PROJECT_LINKS` and `WRITING_LINKS` at the top of `build.js`, and show on their pages (not in the nav).
- Do not commit secrets. Do not force-push to main.
- GitHub Actions in the workflow are **pinned to full commit SHAs** (with the version in a comment). To upgrade one, look up the new release's commit and replace both.
- Only commit when explicitly asked.
