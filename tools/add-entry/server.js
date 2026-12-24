#!/usr/bin/env node
// add entry: a small local form for adding a book, film or show to the log.
//
//   node tools/add-entry/server.js --open     (or: npm run add, or the "add entry" app)
//
// Serves a form on http://127.0.0.1:4719 (this computer only). On submit it
// pulls, writes the entry into content/YYYY/<kind>.md in the right format and
// place, commits just that file (plus content/places.md
// when the place is new), and pushes. GitHub Actions then rebuilds the
// site. The latest entries are listed under the form, with edit and undo. Shuts itself down after 30 minutes idle, or from the "done" button.

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { KINDS, EntryError, formatEntry, insertEntry, newFileText, newPlace, warnings, FORMATS,
    bare, titleOf, placeOf, findEntry, checkEdited, removeEntry, replaceEntry } = require('./entries');
const { PLACES_FILE, readPlaces, addPlace } = require('../../places');

const REPO = path.resolve(__dirname, '..', '..');
const CONTENT = path.join(REPO, 'content');
const PORT = Number(process.env.ADD_ENTRY_PORT || 4719);
const URL = `http://127.0.0.1:${PORT}/`;
const TOKEN = crypto.randomBytes(16).toString('hex');
const IDLE_MS = 30 * 60 * 1000;
const DRY_RUN = process.argv.includes('--dry-run'); // write the file, skip git (for testing)

function git(args) {
    return new Promise((resolve, reject) => {
        execFile('git', args, { cwd: REPO, timeout: 60000 }, (error, stdout, stderr) => {
            if (error) reject(new Error((stderr || stdout || error.message).trim()));
            else resolve(stdout.trim());
        });
    });
}

let busy = false;

// Before changing files: they have no edits of their own, and we have the newest version.
async function ready(files) {
    for (const f of files) {
        if (await git(['status', '--porcelain', '--', f])) {
            throw new EntryError(`${f} has changes that aren't committed yet. Commit or discard them first, so they don't get pushed by accident.`);
        }
    }
    await git(['pull', '--ff-only', '--quiet']);
}

// Commit just these files and push. Returns { pushed, note? }.
async function publish(files, message) {
    await git(['add', '--', ...files]);
    await git(['commit', '--quiet', '-m', message, '--', ...files]);
    try {
        await git(['push', '--quiet']);
    } catch (error) {
        return { pushed: false, note: `Saved and committed, but the push failed: ${error.message}` };
    }
    return { pushed: true };
}

async function addEntry(input) {
    const entry = formatEntry(input);
    const place = newPlace(input); // null when it's already in places.md
    const rel = path.join('content', entry.listYear, KINDS[entry.kind].file);
    const file = path.join(REPO, rel);
    const files = place ? [rel, path.relative(REPO, PLACES_FILE)] : [rel];

    if (!DRY_RUN) await ready(files);

    const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : newFileText(entry.kind, entry.listYear);
    if (before.split('\n').some(line => bare(line) === bare(entry.line))) {
        throw new EntryError('That exact entry is already in the list.');
    }

    const { text, line } = insertEntry(before, entry);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    if (place) fs.writeFileSync(PLACES_FILE, addPlace(fs.readFileSync(PLACES_FILE, 'utf8'), place.kind, place.name));

    if (DRY_RUN) return { line, file: rel, pushed: false, note: 'dry run: file written, git skipped' };

    return { line, file: rel, ...await publish(files, `add ${entry.kind}: ${titleOf(entry.kind, line)}`) };
}

// The latest entries added or edited with this form that are still in the lists,
// newest first. Read from the commits, so it also covers earlier days.
async function recentEntries(count = 5) {
    if (DRY_RUN) return [];
    const log = await git(['-c', 'core.quotePath=false', 'log', '-60', '--name-only', '--format=%x00%H%x09%s', '--', 'content']);
    const found = [];
    for (const commit of log.split('\0').filter(Boolean)) {
        const [head, ...names] = commit.split('\n').filter(Boolean);
        const m = head.match(/^(\w+)\t(?:add|edit) (book|film|show): (.+)$/);
        const rel = m && names.find(name => name.endsWith(`/${KINDS[m[2]].file}`));
        if (!rel || !fs.existsSync(path.join(REPO, rel))) continue;
        const line = findEntry(fs.readFileSync(path.join(REPO, rel), 'utf8'), m[2], m[3].toLowerCase());
        if (!line || found.some(e => e.file === rel && e.line === line)) continue;
        found.push({ kind: m[2], file: rel, line, commit: m[1], addedPlace: names.includes('content/places.md') });
        if (found.length === count) break;
    }
    return found;
}

// If that commit put this place in places.md and nothing uses it any more (a
// typo, say), take it out again. Returns the list it was in, or null.
async function dropUnusedPlace(entry, name) {
    if (!entry.addedPlace || !name) return null;
    const diff = await git(['show', '--format=', '--unified=0', entry.commit, '--', 'content/places.md']);
    if (!diff.split('\n').includes(`+- ${name}`)) return null;
    const used = fs.readdirSync(CONTENT).filter(dir => /^\d{4}$/.test(dir)).some(dir =>
        ['film', 'show'].some(kind => {
            const file = path.join(CONTENT, dir, KINDS[kind].file);
            return fs.existsSync(file) && fs.readFileSync(file, 'utf8').split('\n').some(line => placeOf(kind, line) === name);
        }));
    if (used) return null;
    const kinds = entry.kind === 'show' ? ['show venues'] : ['websites', 'theaters', 'disc labels'];
    const lines = fs.readFileSync(PLACES_FILE, 'utf8').split('\n');
    let list = null;
    const at = lines.findIndex(line => {
        if (line.startsWith('## ')) list = line.slice(3).trim();
        return kinds.includes(list) && line === `- ${name}`;
    });
    if (at === -1) return null;
    lines.splice(at, 1);
    fs.writeFileSync(PLACES_FILE, lines.join('\n'));
    return list;
}

// Undo a recent entry ({ file, line }), or edit it ({ file, line, edited }).
async function changeEntry({ file: rel, line, edited }) {
    const same = e => e.file === rel && e.line === line;
    const gone = () => new EntryError("That entry has changed since this page loaded. Reload the page.");
    let entry = (await recentEntries()).find(same);
    if (!entry) throw gone();
    const undo = edited === undefined;
    const next = undo ? null : checkEdited(entry.kind, edited);
    if (!undo && next === (entry.kind === 'book' ? bare(line) : line)) throw new EntryError('Nothing changed.');

    const places = path.relative(REPO, PLACES_FILE);
    await ready([rel, places]);
    entry = (await recentEntries()).find(same); // pulling may have brought changes
    if (!entry) throw gone();

    const file = path.join(REPO, rel);
    const before = fs.readFileSync(file, 'utf8');
    const result = undo ? { text: removeEntry(before, entry.kind, line), line } : replaceEntry(before, entry.kind, line, next);
    fs.writeFileSync(file, result.text);

    const oldPlace = placeOf(entry.kind, line);
    const newName = undo ? '' : placeOf(entry.kind, result.line);
    const list = oldPlace === newName ? null : await dropUnusedPlace(entry, oldPlace);
    if (list && newName && !readPlaces()[list].includes(newName)) {
        fs.writeFileSync(PLACES_FILE, addPlace(fs.readFileSync(PLACES_FILE, 'utf8'), list, newName));
    }
    const files = list ? [rel, places] : [rel];
    const message = `${undo ? 'remove' : 'edit'} ${entry.kind}: ${titleOf(entry.kind, result.line)}`;
    return { line: result.line, file: rel, ...await publish(files, message) };
}

const escapeHtml = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

function page() {
    const places = readPlaces();
    const options = (list, kind = '') => [...list].sort((a, b) => a.localeCompare(b))
        .map(v => `<option data-kind="${kind}">${escapeHtml(v)}</option>`).join('');
    const group = (kind, one) => `<optgroup label="${kind}">${options(places[kind], kind)}`
        + `<option data-kind="${kind}" value="+new">+ new ${one}</option></optgroup>`;
    const fill = {
        TOKEN,
        YEAR: String(new Date().getFullYear()),
        FORMATS: FORMATS.map(f => `<option>${f}</option>`).join(''),
        FILM_PLACES: group('websites', 'website') + group('theaters', 'theater') + group('disc labels', 'disc label'),
        VENUES: options(places['show venues'], 'show venues') + '<option data-kind="show venues" value="+new">+ new venue</option>'
    };
    return fs.readFileSync(path.join(__dirname, 'form.html'), 'utf8').replace(/\{\{(\w+)\}\}/g, (m, key) => fill[key]);
}

function send(res, status, body, type = 'application/json') {
    res.writeHead(status, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store' });
    res.end(type === 'application/json' ? JSON.stringify(body) : body);
}

function readJson(req) {
    return new Promise((resolve, reject) => {
        let data = '';
        req.on('data', chunk => {
            data += chunk;
            if (data.length > 20000) req.destroy();
        });
        req.on('end', () => {
            try { resolve(JSON.parse(data || '{}')); } catch (e) { reject(new EntryError('Bad request.')); }
        });
    });
}

let idleTimer;
function touch() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => process.exit(0), IDLE_MS);
}

const server = http.createServer(async (req, res) => {
    touch();
    // Only answer this computer, and only pages this server served (blocks other sites posting here).
    if (!/^(127\.0\.0\.1|localhost):\d+$/.test(req.headers.host || '')) return send(res, 403, { error: 'forbidden' });

    if (req.method === 'GET' && (req.url === '/' || req.url.startsWith('/?'))) return send(res, 200, page(), 'text/html');
    if (req.method !== 'POST') return send(res, 404, { error: 'not found' });
    if (req.headers['x-form-token'] !== TOKEN) return send(res, 403, { error: 'This form is out of date. Reload the page.' });

    try {
        const input = await readJson(req);
        if (req.url === '/preview') {
            const warn = warnings(input);
            try { return send(res, 200, { line: formatEntry(input).line, warnings: warn }); } catch (e) { return send(res, 200, { line: '', warnings: warn }); }
        }
        if (req.url === '/quit') {
            send(res, 200, { ok: true });
            return setTimeout(() => process.exit(0), 100);
        }
        if (req.url === '/recent') {
            const list = (await recentEntries()).map(({ kind, file, line }) => ({ kind, file, line }));
            return send(res, 200, { entries: list });
        }
        if (req.url === '/add' || req.url === '/change') {
            if (busy) return send(res, 409, { error: 'Still saving the last one.' });
            busy = true;
            try {
                return send(res, 200, req.url === '/add' ? await addEntry(input) : await changeEntry(input));
            } finally {
                busy = false;
            }
        }
        return send(res, 404, { error: 'not found' });
    } catch (error) {
        const message = error instanceof EntryError ? error.message : `Something went wrong: ${error.message}`;
        return send(res, 400, { error: message });
    }
});

function openForm() {
    if (process.argv.includes('--open') && process.platform === 'darwin') execFile('open', [URL]);
    else console.log(`add entry: ${URL}`);
}

server.on('error', error => {
    if (error.code === 'EADDRINUSE') { openForm(); process.exit(0); } // already running: just show it
    throw error;
});

server.listen(PORT, '127.0.0.1', () => {
    touch();
    openForm();
});
