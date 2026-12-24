// Formatting and insertion rules for new log entries. Shared by the add-entry
// server and its tests; mirrors the content format documented in CLAUDE.md.

const { readPlaces } = require('../../places');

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
    const allNotes = [program, notes].filter(Boolean).join('; ');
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

// The place typed or picked in the form, if it isn't in content/places.md yet.
function newPlace(input) {
    if (input.kind !== 'film' && input.kind !== 'show') return null;
    const kind = input.kind === 'show' ? 'show venues' : input.placeKind;
    const known = readPlaces()[kind];
    if (!known || (input.kind === 'film' && kind === 'show venues')) throw new EntryError('Pick where you saw it.');
    const name = field(input.place, 'Where', { required: true }).toLowerCase();
    return known.includes(name) ? null : { kind, name };
}

module.exports = { KINDS, FORMATS, EntryError, formatEntry, insertEntry, newFileText, newPlace, warnings };
