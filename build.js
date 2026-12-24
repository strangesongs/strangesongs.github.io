const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ejs = require('ejs');
const { collectStats, renderStats } = require('./stats');
const { reviewYears, collectReview, renderReview } = require('./review');
const { filmPlace } = require('./places');

// --- site config -----------------------------------------------------------

const OUT_DIR = 'dist';
const CONTENT_DIR = 'content';
const TEMPLATE_PATH = path.join('templates', 'index.html');
const STATIC_FILES = ['style.css', 'script.js', 'favicon.svg'];

const SITE_URL = 'https://strangesongs.github.io/';
const SITE_NAME = 'jcrtll'; // shown at the top of every page and in page titles
const SITE_DESCRIPTION = 'music, photography, small web projects, and a running log of what i read, watch, and listen to.';
// The address never appears in the HTML as-is: script.js assembles the mailto
// link from these parts, and without JavaScript the link goes to the about
// page, which spells it out in words.
const EMAIL_USER = 'jcrtll';
const EMAIL_DOMAIN = 'protonmail.com';

const SECTIONS = [
    { name: 'books', title: 'read', noun: 'book', verb: 'read' },
    { name: 'films', title: 'watch', noun: 'film', verb: 'watched' },
    { name: 'shows', title: 'listen', noun: 'show', verb: 'seen' }
];

// Links at the top of the page, in order: the site's own pages, plus photography,
// which goes straight to the portfolio site (same tab, it's a nav item).
// writing stays out of the nav until WRITING_LINKS has something in it.
const NAV_PAGES = [
    { name: 'music', title: 'music' },
    { name: 'photography', title: 'photography', href: 'https://whatweseeiswhatweare.com/' },
    { name: 'projects', title: 'projects' },
    { name: 'writing', title: 'writing', hideWhenEmpty: true }
];

// Links listed on music.html, projects.html and writing.html, each with a one-line note.
const MUSIC_LINKS = [
    { title: 'consono', note: 'music', href: 'https://consono.bandcamp.com/', external: true },
    { title: 'ad lucem', note: 'guitar + electronics', href: 'https://adlucem.bandcamp.com/', external: true }
];

const PROJECT_LINKS = [
    { title: 'fruit for all', note: 'local fruit-finding app', href: 'https://fruitforall.app/', external: true },
    { title: 'save to photos', note: 'assorted found images', href: 'https://savetophotos.com/', external: true }
];

// Writing published elsewhere: { title, note, href, external: true }.
// While this is empty the page shows content/writing.md ("coming soon.").
const WRITING_LINKS = [];

// The photography site; "on this day" reads its photos.json in the browser.
const PHOTO_SITE = 'https://whatweseeiswhatweare.com/';

const MONTH_NAMES = [
    'january', 'february', 'march', 'april', 'may', 'june',
    'july', 'august', 'september', 'october', 'november', 'december'
];

// A list entry in any supported format: "- x", "1. x", "MM.DD x".
const ENTRY_PATTERN = /^(?:- |\d+\.\s+|\d{2}\.\d{2}\s+)\S/;

// --- helpers ---------------------------------------------------------------

function escapeHtml(text) {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeAttr(text) {
    return escapeHtml(text).replace(/"/g, '&quot;');
}

function plural(noun, count) {
    if (count === 1) return noun;
    return noun === 'entry' ? 'entries' : `${noun}s`;
}

function formatDate(date) {
    return date.toISOString().slice(0, 10);
}

function externalAttr(link) {
    return link.external ? ' target="_blank" rel="noopener"' : '';
}


// Every content/YYYY folder that has at least one section file, oldest first.
function discoverYears() {
    return fs.readdirSync(CONTENT_DIR)
        .filter(name => /^\d{4}$/.test(name))
        .filter(name => fs.statSync(path.join(CONTENT_DIR, name)).isDirectory())
        .filter(name => sectionsForYear(name).length > 0)
        .sort();
}

function sectionsForYear(year) {
    return SECTIONS.filter(section =>
        fs.existsSync(path.join(CONTENT_DIR, year, `${section.name}.md`))
    );
}

function countEntries(rawContent) {
    return rawContent
        .split('\n')
        .map(line => line.trim())
        .filter(line => ENTRY_PATTERN.test(line)).length;
}

// --- markdown --------------------------------------------------------------

function insertMonthHeaders(content) {
    let lastMonth = null;
    const result = [];

    for (const line of content.split('\n')) {
        const manualHeading = line.match(/^### ([a-z]+)$/);
        if (manualHeading) {
            const monthIndex = MONTH_NAMES.indexOf(manualHeading[1]);
            if (monthIndex >= 0) {
                lastMonth = String(monthIndex + 1).padStart(2, '0');
            }
            result.push(line);
            continue;
        }

        const match = line.match(/^(\d{2})\.\d{2}\s+/);
        if (!match || match[1] === lastMonth) {
            result.push(line);
            continue;
        }

        const monthIndex = parseInt(match[1], 10) - 1;
        if (monthIndex < 0 || monthIndex > 11) {
            result.push(line);
            continue;
        }

        lastMonth = match[1];
        const heading = `### ${MONTH_NAMES[monthIndex]}`;
        if (result[result.length - 1] !== heading) {
            result.push(heading);
        }
        result.push(line);
    }

    return result.join('\n');
}

// plainClass: class for plain paragraphs (format lines and notes on log pages).
function processMarkdown(content, { plainClass = '' } = {}) {
    content = content.replace(/^---[\s\S]*?---\n/, '');
    content = escapeHtml(content);
    content = insertMonthHeaders(content);

    // Headers first so month headings stay on their own lines.
    content = content.replace(/^### (.+)$/gm, '<h3>$1</h3>');
    content = content.replace(/^## (.+)$/gm, (m, text) =>
        `<h2 id="${text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}">${text}</h2>`);
    content = content.replace(/^# (.+)$/gm, '<h1>$1</h1>');

    content = content.replace(/^- (.+)$/gm, (m, body) => `<li>${body}</li>`);
    content = content.replace(/^(\d+)\.\s+(.+)$/gm, (m, n, body) => `<li class="entry"><span class="date">${n}.</span><span>${body}</span></li>`);
    content = content.replace(/^(\d{2}\.\d{2})\s+(.+)$/gm, (m, date, body) =>
        `<li class="entry"><span class="date">${date}</span><span>${body}</span></li>`
    );

    // Blank lines split lists into separate groups.
    content = content.replace(/(<li>.*?<\/li>\n?)+/g, m => `<ul>${m}</ul>`);
    content = content.replace(/(<li class="entry">.*?<\/li>\n?)+/g, m => `<ul class="entries">${m}</ul>`).replace(/<li class="entry">/g, '<li>');

    content = content.split('\n').map(line => {
        line = line.trim();
        if (line === '' || line.startsWith('<')) return line;
        return plainClass ? `<p class="${plainClass}">${line}</p>` : `<p>${line}</p>`;
    }).join('\n').replace(/\n{3,}/g, '\n\n');

    // Links last, once structure is in place. Text and URL are already escaped.
    // Only web links and relative paths become links; anything else
    // (javascript:, data:, ...) is published as plain text.
    content = content.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, text, url) => {
        if (/^[a-z][a-z0-9+.-]*:/i.test(url) && !/^https?:/i.test(url)) return text;
        const external = /^https?:/i.test(url) ? ' target="_blank" rel="noopener"' : '';
        return `<a href="${url}"${external}>${text}</a>`;
    });

    return content;
}

// --- page rendering --------------------------------------------------------

function assetVersion() {
    const hash = crypto.createHash('sha1');
    STATIC_FILES.forEach(file => hash.update(fs.readFileSync(file)));
    return hash.digest('hex').slice(0, 10);
}

const template = fs.readFileSync(TEMPLATE_PATH, 'utf8');
const version = assetVersion();

function writePage(fileName, { title, description, nav, content, heading = '', year = '', totals = '', baseHref = '', noindex = false }) {
    const html = ejs.render(template, {
        pageTitle: title ? `${SITE_NAME} - ${title}` : SITE_NAME,
        siteName: SITE_NAME,
        description: description || SITE_DESCRIPTION,
        canonicalUrl: SITE_URL + (fileName === 'index.html' ? '' : fileName),
        version,
        nav,
        content,
        heading,
        year,
        totals,
        baseHref,
        noindex
    });
    fs.writeFileSync(path.join(OUT_DIR, fileName), html);
    console.log(`Generated ${fileName}`);
}

function navPages() {
    return NAV_PAGES.filter(page => !(page.hideWhenEmpty && page.name === 'writing' && WRITING_LINKS.length === 0));
}

function navHref(page) {
    return page.href || `${page.name}.html`;
}

function emailLink() {
    return `<a href="about.html#contact" class="email-link" data-user="${EMAIL_USER}" data-domain="${EMAIL_DOMAIN}">email</a>`;
}

// The links at the top of every page. Pages that belong to the log
// (years, abandoned, stats) get a second line with every year.
function buildNav(years, { currentYear = '', currentPage = '' } = {}) {
    const newestFirst = [...years].reverse();
    const link = (href, text, isCurrent) => `<a href="${href}"${isCurrent ? ' class="current"' : ''}>${text}</a>`;
    const inLog = Boolean(currentYear) || currentPage === 'abandoned' || currentPage === 'stats';

    const main = [
        link('about.html', 'about', currentPage === 'about'),
        ...navPages().map(page => link(navHref(page), page.title, currentPage === page.name)),
        link(`${newestFirst[0]}.html`, 'read watch listen', inLog),
        emailLink()
    ];
    let html = `<p><a class="name" href="index.html">${SITE_NAME}</a></p>\n<p>${main.join('\n')}</p>`;

    if (inLog) {
        const log = [
            ...newestFirst.map(year => link(`${year}.html`, year, year === currentYear)),
            link('abandoned.html', 'abandoned', currentPage === 'abandoned'),
            link('stats.html', 'stats', currentPage === 'stats')
        ];
        html += `\n<p>${log.join('\n')}</p>`;
    }
    return html;
}

function buildYear(year, years) {
    const sections = sectionsForYear(year);
    const counts = [];
    const totals = [];
    let content = '';

    sections.forEach(section => {
        let raw = fs.readFileSync(path.join(CONTENT_DIR, year, `${section.name}.md`), 'utf8');
        const count = countEntries(raw);
        counts.push(`${count} ${plural(section.noun, count)} ${section.verb}`);
        totals.push(`<a href="#${section.name}">${count} ${plural(section.noun, count)}</a>`);

        content += `<section id="${section.name}" class="log" data-section-title="${section.title}">\n`;
        content += `    <h2>${section.title}</h2>\n`;
        content += `    ${processMarkdown(raw, { plainClass: 'note' })}\n`;
        content += `</section>\n`;
    });

    writePage(`${year}.html`, {
        title: year,
        description: `${year}: ${counts.join(', ')}.`,
        nav: buildNav(years, { currentYear: year }),
        content,
        heading: year,
        year,
        totals: totals.join(' · ')
    });
}

function buildSimplePage(name, years, { title, description, plainClass }) {
    const filePath = path.join(CONTENT_DIR, `${name}.md`);
    const body = fs.existsSync(filePath)
        ? processMarkdown(fs.readFileSync(filePath, 'utf8'), { plainClass })
        : '<p>coming soon</p>';
    
    writePage(`${name}.html`, {
        title,
        description,
        nav: buildNav(years, { currentPage: name }),
        heading: title,
        content: `<section>\n    ${body}\n</section>`
    });
}

// A page listing outside links (music, projects, writing), each with its note.
// An optional content/<name>.md is shown above the list.
function buildLinkPage(name, years, { title, description, links }) {
    const introPath = path.join(CONTENT_DIR, `${name}.md`);
    const intro = fs.existsSync(introPath) ? processMarkdown(fs.readFileSync(introPath, 'utf8')) + '\n' : '';
    const items = links.map(link => {
        // After the name: the note, then where the link goes.
        const domain = link.external ? link.href.replace(/^https?:\/\//, '').replace(/\/$/, '') : '';
        const where = [link.note, domain].filter(Boolean).map(escapeHtml).join(' · ');
        return `\n        <li><a href="${link.href}"${externalAttr(link)}>${link.title}</a>`
            + `${where ? ` <span class="where">${where}</span>` : ''}</li>`;
    }).join('');

    writePage(`${name}.html`, {
        title,
        description,
        nav: buildNav(years, { currentPage: name }),
        heading: title,
        content: `<section>\n    ${intro}${items ? `<ul>${items}\n    </ul>` : ''}\n</section>`
    });
}

// Split an entry line into its parts: date (MM.DD or ''), main text, fields.
function parseEntry(line) {
    const dated = line.match(/^(\d{2})\.(\d{2})\s+(.+)$/);
    const body = dated ? dated[3] : line.replace(/^(?:- |\d+\.\s+)/, '');
    const fields = body
        .replace(/\s*\*$/, '')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .split('|')
        .map(field => field.trim());
    return { month: dated ? dated[1] : '', day: dated ? dated[2] : '', main: fields[0], fields };
}

// The newest `count` entries in a section, newest first, continuing into
// earlier years when the newest year has fewer.
function recentEntries(years, section, count) {
    const found = [];
    for (const year of [...years].reverse()) {
        const file = path.join(CONTENT_DIR, year, `${section.name}.md`);
        if (!fs.existsSync(file)) continue;
        const lines = fs.readFileSync(file, 'utf8').split('\n').map(line => line.trim()).filter(line => ENTRY_PATTERN.test(line));
        for (const line of lines.reverse()) {
            const number = (line.match(/^(\d+)\./) || [])[1] || '';
            found.push({ year, number, ...parseEntry(line) });
            if (found.length === count) return found;
        }
    }
    return found;
}

const HOME_SECTIONS = [
    { section: SECTIONS[0], title: 'recently read', where: () => '' },
    { section: SECTIONS[1], title: 'recently watched', where: entry => filmPlace(entry.fields) },
    { section: SECTIONS[2], title: 'recently heard', where: entry => entry.fields[1] || '' }
];

function buildHome(years) {
    const newestYear = years[years.length - 1];
    let content = '';

    HOME_SECTIONS.forEach(({ section, title, where }) => {
        const entries = recentEntries(years, section, 5);
        if (!entries.length) return;

        const latestYear = entries[0].year;
        const count = countEntries(fs.readFileSync(path.join(CONTENT_DIR, latestYear, `${section.name}.md`), 'utf8'));
        content += `<section>\n  <h2>${title}</h2>\n`;
        content += '  <ul class="entries">';
        entries.forEach(entry => {
            // Dated entries show MM.DD (plus the year when it isn't the current one);
            // books have no dates, so they show their list number, as on the year page.
            const date = entry.month
                ? `${entry.month}.${entry.day}${entry.year !== newestYear ? `.${entry.year.slice(2)}` : ''}`
                : entry.number ? `${entry.number}.` : entry.year;
            const place = where(entry);
            content += `\n    <li><span class="date">${escapeHtml(date)}</span>`;
            content += `<span>${escapeHtml(entry.main)}`;
            if (place) content += ` <span class="where">${escapeHtml(place)}</span>`;
            content += '</span></li>';
        });
        content += '\n  </ul>\n';
        content += `  <p><a href="${latestYear}.html#${section.name}">all ${count} ${plural(section.noun, count)} in ${latestYear}</a></p>\n</section>\n`;
    });

    // Filled in by script.js from onthisday.json and the photo site's
    // photos.json, using the visitor's own date. Hidden without JavaScript
    // or when nothing matches.
    content += `<section id="on-this-day" hidden data-photos="${PHOTO_SITE}">\n`;
    content += '  <h2>on this day</h2>\n';
    content += '  <ul class="entries"></ul>\n';
    content += '</section>\n';

    writePage('index.html', { nav: buildNav(years), content });
}

// Every dated film and show, for the homepage's "on this day". Books have no
// dates, so they aren't in it. Kept small: short keys, one array.
function buildOnThisDay(years) {
    const entries = [];
    years.forEach(year => {
        [SECTIONS[1], SECTIONS[2]].forEach(section => {
            const file = path.join(CONTENT_DIR, year, `${section.name}.md`);
            if (!fs.existsSync(file)) return;
            fs.readFileSync(file, 'utf8').split('\n').map(line => line.trim()).forEach(line => {
                if (!/^\d{2}\.\d{2}\s/.test(line)) return;
                const entry = parseEntry(line);
                const where = section.name === 'films' ? filmPlace(entry.fields) : (entry.fields[1] || '');
                entries.push({
                    y: Number(year), m: Number(entry.month), d: Number(entry.day), s: section.name,
                    t: escapeHtml(entry.main), w: escapeHtml(where)
                });
            });
        });
    });
    fs.writeFileSync(path.join(OUT_DIR, 'onthisday.json'), JSON.stringify(entries));
    console.log(`Generated onthisday.json (${entries.length} entries)`);
}

function buildStats(years, reviewed = []) {
    const stats = collectStats(CONTENT_DIR, years);
    const reviewLinks = reviewed.length
        ? `<p>year in review: ${[...reviewed].reverse().map(y => `<a href="review-${y}.html">${y}</a>`).join(' · ')}</p>\n`
        : '';
    writePage('stats.html', {
        title: 'stats',
        description: `${stats.allFilms.length} films, ${stats.allShows.length} shows and counting: formats, cinemas, venues and directors.`,
        nav: buildNav(years, { currentPage: 'stats' }),
        content: renderStats(stats, { escapeHtml, plural }).replace('</h1>', `</h1>\n${reviewLinks}`)
    });
}

// One "year in review" page per year with dated films or shows.
function buildReviews(years) {
    const reviewed = reviewYears(CONTENT_DIR, years);
    reviewed.forEach(year => {
        const review = collectReview(CONTENT_DIR, years, year);
        writePage(`review-${year}.html`, {
            title: `${year} in review`,
            description: `${year} in review: months, cinemas, venues, directors and books.`,
            nav: buildNav(years, { currentPage: 'stats' }),
            content: renderReview(review, { escapeHtml, plural })
        });
    });
    return reviewed;
}

// GitHub Pages serves 404.html for any missing path, at any depth, so this
// page uses root-relative URLs via <base href="/">.
function buildNotFound(years) {
    writePage('404.html', {
        title: 'not found',
        description: 'page not found.',
        baseHref: '/',
        noindex: true,
        nav: buildNav(years),
        content: `<section>
    <p>nothing here.</p>
    <p><a href="index.html">home</a> · <a href="${years[years.length - 1]}.html">${years[years.length - 1]}</a> · <a href="stats.html">stats</a> · <a href="about.html">about</a></p>
</section>`
    });
}

function buildRobotsAndSitemap(years, reviewed = []) {
    const pages = ['', ...[...years].reverse().map(y => `${y}.html`), 'stats.html',
        ...[...reviewed].reverse().map(y => `review-${y}.html`), 'abandoned.html',
        ...navPages().filter(page => !page.href).map(page => `${page.name}.html`), 'about.html'];
    const today = formatDate(new Date());
    const urls = pages.map(page => `  <url><loc>${SITE_URL}${page}</loc><lastmod>${today}</lastmod></url>`).join('\n');
    fs.writeFileSync(path.join(OUT_DIR, 'sitemap.xml'),
        `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
    fs.writeFileSync(path.join(OUT_DIR, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}sitemap.xml\n`);
    console.log('Generated sitemap.xml, robots.txt');
}

// Old URL kept alive for anyone who bookmarked it.
function buildRwlRedirect() {
    fs.writeFileSync(path.join(OUT_DIR, 'rwl.html'), `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta http-equiv="refresh" content="0; url=index.html">
    <link rel="canonical" href="${SITE_URL}">
    <title>${SITE_NAME}</title>
</head>
<body><p><a href="index.html">${SITE_NAME}</a></p></body>
</html>
`);
    console.log('Generated rwl.html (redirect to index)');
}

// --- build -----------------------------------------------------------------

function build() {
    console.log(`Building into ${OUT_DIR}/ ...`);
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
    fs.mkdirSync(OUT_DIR, { recursive: true });

    STATIC_FILES.forEach(file => fs.copyFileSync(file, path.join(OUT_DIR, file)));

    const years = discoverYears();
    years.forEach(year => buildYear(year, years));

    buildSimplePage('about', years, {
        title: 'about',
        description: SITE_DESCRIPTION
    });
    buildSimplePage('abandoned', years, {
        title: 'abandoned',
        description: 'books and films i gave up on before finishing.',
        plainClass: 'note'
    });

    buildLinkPage('music', years, {
        title: 'music',
        description: 'music projects: consono and ad lucem.',
        links: MUSIC_LINKS
    });
    buildLinkPage('projects', years, {
        title: 'projects',
        description: 'small web projects.',
        links: PROJECT_LINKS
    });
    buildLinkPage('writing', years, {
        title: 'writing',
        description: 'writing published elsewhere.',
        links: WRITING_LINKS
    });

    buildHome(years);
    buildOnThisDay(years);
    const reviewed = buildReviews(years);
    buildStats(years, reviewed);
    buildNotFound(years);
    buildRobotsAndSitemap(years, reviewed);
    buildRwlRedirect();

    console.log('Build complete!');
}

build();
