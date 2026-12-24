#!/usr/bin/env node
// add entry: a small local form for adding a book, film or show to the log.
//
//   node tools/add-entry/server.js --open     (or: npm run add, or the "add entry" app)
//
// Serves a form on http://127.0.0.1:4719 (this computer only). On submit it
// pulls, writes the entry into content/YYYY/<kind>.md in the right format and
// place, commits just that file (plus content/places.md
// when the place is new), and pushes. GitHub Actions then rebuilds the
// site. Shuts itself down after 30 minutes idle, or from the "done" button.

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { KINDS, EntryError, formatEntry, insertEntry, newFileText, newPlace, warnings, FORMATS } = require('./entries');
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

async function addEntry(input) {
    const entry = formatEntry(input);
    const place = newPlace(input); // null when it's already in places.md
    const rel = path.join('content', entry.listYear, KINDS[entry.kind].file);
    const file = path.join(REPO, rel);
    const files = place ? [rel, path.relative(REPO, PLACES_FILE)] : [rel];

    if (!DRY_RUN) {
        for (const f of files) {
            if (await git(['status', '--porcelain', '--', f])) {
                throw new EntryError(`${f} has changes that aren't committed yet. Commit or discard them first, so they don't get pushed by accident.`);
            }
        }
        await git(['pull', '--ff-only', '--quiet']);
    }

    const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : newFileText(entry.kind, entry.listYear);
    const bareLine = entry.line.replace(/^\d{2}\.\d{2} /, '');
    if (before.split('\n').some(line => line.replace(/^(\d{2}\.\d{2}|\d+\.) /, '') === bareLine)) {
        throw new EntryError('That exact entry is already in the list.');
    }

    const { text, line } = insertEntry(before, entry);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    if (place) fs.writeFileSync(PLACES_FILE, addPlace(fs.readFileSync(PLACES_FILE, 'utf8'), place.kind, place.name));

    if (DRY_RUN) return { line, file: rel, pushed: false, note: 'dry run: file written, git skipped' };

    const label = (input.title || input.performers || '').toLowerCase().trim();
    await git(['add', '--', ...files]);
    await git(['commit', '--quiet', '-m', `add ${entry.kind}: ${label}`, '--', ...files]);
    try {
        await git(['push', '--quiet']);
    } catch (error) {
        return { line, file: rel, pushed: false, note: `Saved and committed, but the push failed: ${error.message}` };
    }
    return { line, file: rel, pushed: true };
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
        if (req.url === '/add') {
            if (busy) return send(res, 409, { error: 'Still saving the last one.' });
            busy = true;
            try {
                return send(res, 200, await addEntry(input));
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
