// Formatting and insertion rules for new log entries. Shared by the add-entry
// server and its tests; mirrors the content format documented in CLAUDE.md.

const { readPlaces, filmPlace } = require('../../places');

const KINDS = {
    book: { file: 'books.md', title: 'read' },
    film: { file: 'films.md', title: 'watch', header: '* denotes repeat viewing' },
    show: { file: 'shows.md', title: 'listen' }
};

// Only for theaters and discs. Anything online is just the website.
const FORMATS = ['dcp', '35mm', '16mm', '70mm', '4k', '4k restoration', '3d', 'digital', 'blu-ray', 'dvd'];

class EntryError extends Error {}

// One field: trimmed, single-spaced, no characters that would break the line format.
function field(value, name, { required = false } = {}) {
    const text = String(value || '').replace(/\s+/g, ' ').trim();
    if (required && !text) throw new EntryError(`${name} is required.`);
    if (text.includes('|')) throw new EntryError(`${name} can't contain "|" (it separates the fields).`);
    return text;
}

// Lowercase everything except the URL part of markdown links (URLs are case-sensitive).
function lowerKeepLinks(text) {
    return text.split(/(\]\([^)]*\))/).map((part, i) => (i % 2 ? part : part.toLowerCase())).join('');
}

// Performer/title fields are uppercase; "w/" (guests) stays lowercase with spaces.
function upper(text) {
    return text.toUpperCase().replace(/\s*\bW\/\s*/g, ' w/ ').trim();
}

// A web address, safe to put inside a markdown link.
function link(value) {
    const url = String(value || '').trim();
    if (!url) return '';
    if (!/^https?:\/\/\S+$/i.test(url)) throw new EntryError('The link should start with http:// or https://.');
    return url.replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/\|/g, '%7C');
}

function parseDate(value) {
    const m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) throw new EntryError('Pick a date.');
    return { year: m[1], month: m[2], day: m[3] };
}

// Build the markdown line (without a list number for books) and work out which year it goes in.
function formatEntry(input) {
    const kind = input.kind;
    if (!KINDS[kind]) throw new EntryError('Choose book, film or show.');
    const notes = lowerKeepLinks(field(input.notes, 'Notes'));

    if (kind === 'book') {
        const title = upper(field(input.title, 'Title', { required: true }));
        const year = field(input.year, 'Year published');
        if (year && !/^\d{4}$/.test(year)) throw new EntryError('Year published should be four digits.');
        const author = field(input.author, 'Author', { required: true }).toLowerCase();
        const listYear = field(input.listYear, 'List year', { required: true });
        if (!/^\d{4}$/.test(listYear)) throw new EntryError('List year should be four digits.');
        const line = `${title}${year ? ` (${year})` : ''} ${author}${notes ? ` | ${notes}` : ''}`;
        return { kind, listYear, line };
    }

    const date = parseDate(input.date);
    const prefix = `${date.month}.${date.day}`;

    if (kind === 'film') {
        const title = upper(field(input.title, 'Title', { required: true }));
        const year = field(input.year, 'Year', { required: true });
        if (!/^\d{4}$/.test(year)) throw new EntryError('Year should be four digits.');
        const director = field(input.director, 'Director', { required: true }).toLowerCase();
        const place = field(input.place, 'Where', { required: true }).toLowerCase();
        let seen;
        if (input.placeKind === 'websites') {
            const url = link(input.link);
            seen = url ? `[${place}](${url})` : place;
        } else {
            seen = `${field(input.format, 'Format', { required: true }).toLowerCase()} | ${place}`;
        }
        const repeat = input.repeat ? ' *' : '';
        const line = `${prefix} ${title} (${year}) ${director} | ${seen}${notes ? ` | ${notes}` : ''}${repeat}`;
        return { kind, listYear: date.year, line };
    }

    const performers = upper(field(input.performers, 'Performers', { required: true }));
    const venue = field(input.place, 'Venue', { required: true }).toLowerCase();
    // The program ("composer: work; composer: work") always comes first in the notes.
    const program = lowerKeepLinks(field(input.program, 'Program'));
    // A link to the venue's program page goes last.
    const programUrl = link(input.programLink);
    const allNotes = [program, notes, programUrl && `[program](${programUrl})`].filter(Boolean).join('; ');
    const line = `${prefix} ${performers} | ${venue}${allNotes ? ` | ${allNotes}` : ''}`;
    return { kind, listYear: date.year, line };
}

// Instruments and roles that don't belong in the performer field. Pasting
// "Vicki Ray, piano / Gloria Cheng, piano" otherwise reads as separate acts.
const INSTRUMENTS = ['piano', 'pianos', 'violin', 'viola', 'cello', 'bass', 'double bass', 'contrabass', 'flute', 'piccolo',
    'clarinet', 'bass clarinet', 'oboe', 'english horn', 'bassoon', 'horn', 'french horn', 'trumpet', 'trombone', 'tuba',
    'harp', 'guitar', 'marimba', 'vibraphone', 'percussion', 'drums', 'voice', 'vocals', 'soprano', 'mezzo-soprano',
    'alto', 'tenor', 'baritone', 'bass-baritone', 'harpsichord', 'organ', 'saxophone', 'keyboards', 'electronics',
    'conductor', 'music director', 'artistic director'];

// Words that rarely start a band's name, so "piano gloria cheng" (a pasted
// lineup that lost its line breaks) is caught but "bass drum of death" isn't.
const LEADING = ['piano', 'violin', 'viola', 'cello', 'flute', 'clarinet', 'oboe', 'bassoon', 'trumpet', 'trombone',
    'marimba', 'vibraphone', 'harpsichord', 'saxophone', 'soprano', 'mezzo-soprano', 'baritone', 'percussion', 'conductor'];

// Gentle warnings for the preview; they never block adding the entry.
function warnings(input) {
    if (input.kind !== 'show') return [];
    const parts = String(input.performers || '').toLowerCase().split(/[,+():]|\bw\//).map(s => s.replace(/\s+/g, ' ').trim());
    const found = new Set();
    parts.forEach(part => INSTRUMENTS.forEach(word => {
        if (part === word || (LEADING.includes(word) && part.startsWith(word + ' '))) found.add(word);
    }));
    if (!found.size) return [];
    const words = [...found].map(w => `"${w}"`).join(', ');
    return [`${words} ${found.size > 1 ? 'look like instruments or roles' : 'looks like an instrument or role'}. performers is names only: leave instruments out, and put a conductor in the notes ("conducted by …").`];
}

function newFileText(kind, year) {
    const k = KINDS[kind];
    return `---\ntitle: ${k.title}\ndate: ${year}\n---\n\n${k.header ? `${k.header}\n\n` : ''}`;
}

const DATED = /^(\d{2})\.(\d{2})\s/;
const NUMBERED = /^(\d+)\.\s/;

// Insert the entry into the file's text: dated entries in date order (with a
// blank line between months, like the existing files), books numbered at the end.
function insertEntry(text, entry) {
    const lines = text.replace(/\s+$/, '').split('\n');

    if (entry.kind === 'book') {
        let last = -1;
        let number = 0;
        lines.forEach((line, i) => {
            const m = line.match(NUMBERED);
            if (m) { last = i; number = Math.max(number, Number(m[1])); }
        });
        const line = `${number + 1}. ${entry.line}`;
        if (last === -1) lines.push('', line);
        else lines.splice(last + 1, 0, line);
        return { text: lines.join('\n') + '\n', line };
    }

    const key = entry.line.slice(0, 5);
    const monthOf = line => line.slice(0, 2);
    const gap = (a, b) => (monthOf(a) !== monthOf(b) ? [''] : []);
    const entryIdx = lines.map((line, i) => (DATED.test(line) ? i : -1)).filter(i => i !== -1);
    const prevIdx = [...entryIdx].reverse().find(i => lines[i].slice(0, 5) <= key);
    const nextIdx = entryIdx.find(i => lines[i].slice(0, 5) > key);
    const hasPrev = prevIdx !== undefined;
    const hasNext = nextIdx !== undefined;

    if (hasPrev && hasNext && lines.slice(prevIdx + 1, nextIdx).every(line => line.trim() === '')) {
        // Normal case: replace the gap between the two neighbours.
        const block = [...gap(lines[prevIdx], entry.line), entry.line, ...gap(entry.line, lines[nextIdx])];
        lines.splice(prevIdx + 1, nextIdx - prevIdx - 1, ...block);
    } else if (hasPrev) {
        lines.splice(prevIdx + 1, 0, ...gap(lines[prevIdx], entry.line), entry.line);
    } else if (hasNext) {
        lines.splice(nextIdx, 0, entry.line, ...gap(entry.line, lines[nextIdx]));
    } else {
        lines.push('', entry.line);
    }
    return { text: lines.join('\n') + '\n', line: entry.line };
}

// --- changing entries that are already in the list ---

// A line without its date or list number.
const bare = line => line.replace(/^(\d{2}\.\d{2}|\d+\.) /, '');

// The title (or performers) at the start of a line, lowercase.
function titleOf(kind, line) {
    const text = bare(line).split(' | ')[0];
    return (kind === 'show' ? text : text.replace(/ \(\d{4}\) .*$/, '')).toLowerCase();
}

// Where a line says it was seen (without any link), or ''.
function placeOf(kind, line) {
    if (kind === 'book') return '';
    const fields = line.replace(/ \*$/, '').split(' | ');
    const place = kind === 'show' ? fields[1] || '' : filmPlace(fields);
    return place.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').trim();
}

// The line of the entry added with this title: the last one that matches, if any.
function findEntry(text, kind, title) {
    const want = title.replace(/\s+/g, ' ').trim();
    const pattern = kind === 'book' ? NUMBERED : DATED;
    return text.split('\n').filter(line => pattern.test(line)).reverse().find(line => {
        const has = titleOf(kind, line);
        // a book without a year has its author right after the title
        return has === want || (kind === 'book' && !/ \(\d{4}\) /.test(line) && has.startsWith(`${want} `));
    }) || null;
}

// An edited line, checked so that it can't break the list. Books come without their number.
function checkEdited(kind, value) {
    const line = String(value || '').replace(/\s+/g, ' ').trim();
    if (!line) throw new EntryError('The entry is empty. Use undo to take it off the list.');
    if (kind === 'book') {
        if (NUMBERED.test(line) || /^[-#*]/.test(line)) throw new EntryError('Leave the list number out: just TITLE (year) author | notes.');
        return line;
    }
    const m = line.match(DATED);
    if (!m || Number(m[1]) < 1 || Number(m[1]) > 12 || Number(m[2]) < 1 || Number(m[2]) > 31) {
        throw new EntryError('Start with the date, like 12.23.');
    }
    if (kind === 'film' && !/^\d{2}\.\d{2} .+ \(\d{4}\) .+ \| \S/.test(line)) {
        throw new EntryError('A film looks like: MM.DD TITLE (year) director | format | theater, or | website.');
    }
    if (kind === 'show' && !/^\d{2}\.\d{2} [^|]+ \| \S/.test(line)) {
        throw new EntryError('A show looks like: MM.DD PERFORMERS | venue | notes.');
    }
    return line;
}

function removeEntry(text, kind, line) {
    const lines = text.replace(/\s+$/, '').split('\n');
    const at = lines.lastIndexOf(line);
    if (at === -1) throw new EntryError("That entry isn't in the list any more. Reload the page.");
    lines.splice(at, 1);
    if (kind === 'book') {
        for (let i = at; i < lines.length; i++) lines[i] = lines[i].replace(NUMBERED, (m, n) => `${Number(n) - 1}. `);
    } else if (at > 0 && lines[at - 1].trim() === '' && (lines[at] || '').trim() === '') {
        lines.splice(at, 1); // it was the only one that month: keep one blank line, not two
    }
    return lines.join('\n').replace(/\s+$/, '') + '\n';
}

function replaceEntry(text, kind, line, edited) {
    if (kind === 'book') edited = `${line.match(NUMBERED)[0]}${edited}`;
    if (kind === 'book' || edited.slice(0, 5) === line.slice(0, 5)) {
        const lines = text.split('\n');
        const at = lines.lastIndexOf(line);
        if (at === -1) throw new EntryError("That entry isn't in the list any more. Reload the page.");
        lines[at] = edited;
        return { text: lines.join('\n'), line: edited };
    }
    return insertEntry(removeEntry(text, kind, line), { kind, line: edited }); // its date changed
}

// The place typed or picked in the form, if it isn't in content/places.md yet.
function newPlace(input) {
    if (input.kind !== 'film' && input.kind !== 'show') return null;
    const kind = input.kind === 'show' ? 'show venues' : input.placeKind;
    const known = readPlaces()[kind];
    if (!known || (input.kind === 'film' && kind === 'show venues')) throw new EntryError('Pick where you saw it.');
    const name = field(input.place, 'Where', { required: true }).toLowerCase();
    return known.includes(name) ? null : { kind, name };
}

module.exports = { KINDS, FORMATS, EntryError, formatEntry, insertEntry, newFileText, newPlace, warnings,
    bare, titleOf, placeOf, findEntry, checkEdited, removeEntry, replaceEntry };
