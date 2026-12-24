// Reads content/places.md: the websites, theaters, disc labels and show venues
// used by the "add entry" form and the stats page.

const fs = require('fs');
const path = require('path');

const PLACES_FILE = path.join(__dirname, 'content', 'places.md');
const KINDS = ['websites', 'theaters', 'disc labels', 'show venues'];

function readPlaces(file = PLACES_FILE) {
    const places = Object.fromEntries(KINDS.map(kind => [kind, []]));
    let kind = null;
    fs.readFileSync(file, 'utf8').split('\n').forEach(line => {
        if (line.startsWith('## ')) kind = line.slice(3).trim();
        else if (line.startsWith('- ') && places[kind]) places[kind].push(line.slice(2).trim());
    });
    return places;
}

// The text of places.md with one more name at the end of its list.
function addPlace(text, kind, name) {
    const lines = text.split('\n');
    let i = lines.indexOf(`## ${kind}`) + 1;
    if (i === 0) throw new Error(`content/places.md has no "## ${kind}" list.`);
    while (i < lines.length && lines[i].startsWith('- ')) i++;
    lines.splice(i, 0, `- ${name}`);
    return lines.join('\n');
}

// Where a film was seen. Its fields are [title, format, place, notes], or
// [title, place, notes] for anything watched online.
const FORMAT = /^(streaming|screening|digital|torrent|dvd|blu-ray|dcp|3d|4k|\d\d ?mm)\b/i;
function filmPlace(fields) {
    return (FORMAT.test(fields[1] || '') && fields[2]) || fields[1] || '';
}

module.exports = { PLACES_FILE, KINDS, readPlaces, addPlace, filmPlace };
