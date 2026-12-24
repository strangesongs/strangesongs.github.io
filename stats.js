// Stats page: everything here is computed from content/ at build time.
//
// Older years record format and location inconsistently (2010/2014 have
// neither; 2013 sometimes puts a country in the format slot), so formats,
// cinemas and websites are recognized by name in any field. Websites and
// theaters come from content/places.md; CINEMAS below only merges spellings.

const fs = require('fs');
const path = require('path');

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

// First field (left to right) that matches any rule decides the format.
const FORMATS = [
    ['streaming', /streaming/],
    ['70mm', /\b70 ?mm\b/],
    ['35mm', /\b35 ?mm\b/],
    ['16mm', /\b16 ?mm\b/],
    ['dcp / 4k', /\bdcp\b|\b4k\b/i],
    ['blu-ray', /blu-?ray/],
    ['dvd', /\bdvd\b/],
    ['digital', /digital|\.avi|torrent|vhs/]
];

const CINEMAS = [
    [/2220/, '2220 arts + archives'],
    [/egyptian/, 'egyptian theater'],
    [/los feliz/, 'los feliz 3'],
    [/philosophical research|^prs$/, 'philosophical research society'],
    [/marciano/, 'marciano art foundation'],
    [/new beverly/, 'new beverly cinema'],
    [/academy museum/, 'academy museum'],
    [/lacma/, 'lacma'],
    [/alamo/, 'alamo drafthouse'],
    [/aero theater/, 'aero theater'],
    [/brain ?dead/, 'brain dead studios'],
    [/regency/, 'regency theater'],
    [/castro/, 'castro theater'],
    [/century city/, 'amc century city'],
    [/gardena/, 'gardena cinema'],
    [/directors guild/, 'directors guild of america'],
    [/vista/, 'vista theater'],
    [/nuart/, 'nuart theater'],
    [/moca/, 'moca grand'],
    [/ucla/, 'ucla film archive']
];

const { readPlaces } = require('./places');
const PLACES = readPlaces();

// The website a field names, if any. Flights are counted together.
function serviceIn(field) {
    if (/ flight$/.test(field)) return 'in-flight';
    if (/^hulu/.test(field)) return 'hulu';
    return PLACES.websites.includes(field) ? field : null;
}

const NOT_A_VENUE = /^(streaming|couch tour)$/;

function match(rules, text) {
    const hit = rules.find(([pattern]) => pattern.test(text));
    return hit ? hit[1] : null;
}

function readEntries(file) {
    if (!fs.existsSync(file)) return [];
    return fs.readFileSync(file, 'utf8').split('\n').map(line => line.trim()).flatMap(line => {
        const m = line.match(/^(?:(\d{2})\.(\d{2})|\d+\.|-)\s+(.+)$/);
        if (!m) return [];
        const repeat = /\s\*$|\*$/.test(m[3]);
        const fields = m[3]
            .replace(/\s*\*$/, '')
            .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
            .split('|')
            .map(field => field.trim().toLowerCase());
        return [{ month: m[1] ? Number(m[1]) : null, day: m[2] ? Number(m[2]) : null, main: fields[0], extra: fields.slice(1), repeat }];
    });
}

function analyzeFilm(entry) {
    let format = null;
    for (const field of entry.extra) {
        format = match(FORMATS.map(([name, re]) => [re, name]), field);
        if (!format && serviceIn(field)) format = 'streaming';
        if (format) break;
    }
    let cinema = null;
    for (const field of entry.extra) {
        cinema = match(CINEMAS, field) || (PLACES.theaters.includes(field) ? field : null);
        if (cinema) break;
    }
    let service = null;
    if (format === 'streaming') {
        for (const field of entry.extra) {
            service = serviceIn(field);
            if (service) break;
        }
        service = service || 'unspecified';
    }
    const director = (entry.main.match(/\(\d{4}\)\s*(.+)$/) || [])[1] || null;
    // Seen in a cinema: a named cinema, a projection format, or the entry says so.
    const inCinema = Boolean(cinema)
        || ['70mm', '35mm', '16mm', 'dcp / 4k'].includes(format)
        || entry.extra.some(field => /theat(er|re)|screening|cinema/.test(field) && !/home screening|tv performance/.test(field));
    return { ...entry, format, cinema, service, director, inCinema, recorded: entry.extra.length > 0 };
}

function tally(items) {
    const counts = new Map();
    items.filter(Boolean).forEach(item => counts.set(item, (counts.get(item) || 0) + 1));
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function collectStats(contentDir, years) {
    const perYear = years.map(year => {
        const dir = path.join(contentDir, year);
        const films = readEntries(path.join(dir, 'films.md')).map(analyzeFilm);
        const shows = readEntries(path.join(dir, 'shows.md'));
        const books = readEntries(path.join(dir, 'books.md'));
        return {
            year,
            hasBooks: fs.existsSync(path.join(dir, 'books.md')),
            hasFilms: fs.existsSync(path.join(dir, 'films.md')),
            hasShows: fs.existsSync(path.join(dir, 'shows.md')),
            books,
            films,
            shows
        };
    });
    const allFilms = perYear.flatMap(y => y.films);
    const allShows = perYear.flatMap(y => y.shows);
    const monthYear = [...perYear].reverse().find(y => y.films.some(f => f.month) || y.shows.some(s => s.month));

    return {
        perYear,
        allFilms,
        allShows,
        formats: tally(allFilms.map(f => f.format)),
        formatRecorded: allFilms.filter(f => f.format).length,
        cinemas: tally(allFilms.map(f => f.cinema)),
        services: tally(allFilms.map(f => f.service)),
        showVenues: tally(allShows.map(s => s.extra[0]).filter(v => v && !NOT_A_VENUE.test(v))),
        directors: tally(allFilms.map(f => f.director)),
        monthYear
    };
}

// --- rendering -------------------------------------------------------------

// A two-column table: name, count.
function countTable(rows, escapeHtml) {
    return `<table>\n${rows.map(([label, count]) => `<tr><th>${escapeHtml(label)}</th><td>${count}</td></tr>`).join('\n')}\n</table>`;
}

function monthTable(rows) {
    return `<table>\n<tr><th></th><td>films</td><td>shows</td></tr>\n${rows.map(([month, films, shows]) =>
        `<tr><th>${month}</th><td>${films}</td><td>${shows}</td></tr>`).join('\n')}\n</table>`;
}

function renderStats(stats, { escapeHtml, plural }) {
    const block = (title, body, note = '') =>
        `<section>\n<h2>${title}</h2>\n${body}${note ? `\n<p class="note">${note}</p>` : ''}\n</section>\n`;
    const counts = (rows, limit = 10) => countTable(rows.slice(0, limit), escapeHtml);

    // Totals by year
    const cell = (has, list) => (has ? String(list.length) : '—');
    const cinemaCell = y => {
        const recorded = y.films.filter(f => f.recorded);
        if (!y.hasFilms || recorded.length === 0) return '—';
        return String(y.films.filter(f => f.inCinema).length);
    };
    const rows = [...stats.perYear].reverse().map(y =>
        `<tr><th scope="row"><a href="${y.year}.html">${y.year}</a></th><td>${cell(y.hasBooks, y.books)}</td><td>${cell(y.hasFilms, y.films)}</td><td>${cinemaCell(y)}</td><td>${cell(y.hasShows, y.shows)}</td></tr>`
    ).join('\n');
    const total = key => stats.perYear.reduce((sum, y) => sum + y[key].length, 0);
    const allCinema = stats.allFilms.filter(f => f.inCinema).length;
    const table = `<table>
<thead><tr><th scope="col">year</th><th scope="col">books</th><th scope="col">films</th><th scope="col">in a cinema</th><th scope="col">shows</th></tr></thead>
<tbody>
${rows}
</tbody>
<tfoot><tr><th scope="row">all time</th><td>${total('books')}</td><td>${total('films')}</td><td>${allCinema}</td><td>${total('shows')}</td></tr></tfoot>
</table>`;

    // By month, newest year with dated entries
    let months = '';
    const my = stats.monthYear;
    if (my) {
        const last = Math.max(...[...my.films, ...my.shows].map(e => e.month || 0));
        months = block(`${my.year} by month`, monthTable(MONTHS.slice(0, last).map((name, i) => [name,
            my.films.filter(e => e.month === i + 1).length, my.shows.filter(e => e.month === i + 1).length])));
    }

    // Repeat viewings
    const repeatYears = [...stats.perYear].reverse()
        .map(y => [y.year, y.films.filter(f => f.repeat).length])
        .filter(([, count]) => count > 0);
    const repeatTotal = repeatYears.reduce((sum, [, c]) => sum + c, 0);
    const repeats = `<p>${repeatTotal} ${plural('film', repeatTotal)} watched again</p>`
        + `<p>${repeatYears.map(([y, c]) => `<a href="${y}.html#films">${y}</a> ${c}`).join(' · ')}</p>`;

    const shownOnFilm = stats.allFilms.filter(f => ['70mm', '35mm', '16mm'].includes(f.format)).length;

    return `<h1>stats</h1>
${block('totals by year', table, '"in a cinema" counts films with a cinema named, shown on dcp or film, or marked as a screening; — means no format or location was recorded that year.')}
${months}
${block('films by format', counts(stats.formats), `format recorded for ${stats.formatRecorded} of ${stats.allFilms.length} films. ${shownOnFilm} seen on actual film (16/35/70mm).`)}
${block('cinemas', counts(stats.cinemas))}
${block('streaming', counts(stats.services))}
${block('show venues', counts(stats.showVenues))}
${block('most-watched directors', counts(stats.directors), 'counts every viewing, including repeats.')}
${block('repeat viewings', repeats)}`.replace(/\n{3,}/g, '\n\n');
}

module.exports = { collectStats, renderStats, readEntries, analyzeFilm, tally, NOT_A_VENUE, CINEMAS, countTable, monthTable };
