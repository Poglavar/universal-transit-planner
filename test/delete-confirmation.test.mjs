// Unit tests for the planner's deletion prompts (web/delete-confirmation.js): each names what goes
// with the deleted route, station or line, in Croatian and in English, with no untranslated key.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

function load(file, globals = {}) {
    const module = { exports: {} };
    vm.runInNewContext(readFileSync(new URL(`../web/${file}`, import.meta.url), 'utf8'), {
        module, globalThis: {}, URL, URLSearchParams, ...globals,
    }, { filename: file });
    return module.exports;
}

const hr = load('i18n.js', { window: { location: { search: '?lang=hr' } } }).t;
const en = load('i18n.js', { window: { location: { search: '?lang=en' } } }).t;
const { deletionPrompt } = load('delete-confirmation.js');
const plain = (value) => JSON.parse(JSON.stringify(value));

test('a route names its length and the stations that go with it', () => {
    const prompt = plain(deletionPrompt('track', { name: 'Trasa 3', lengthKm: 2.46, stationCount: 4 }, hr));
    assert.deepEqual(prompt, {
        title: 'Obrisati trasu?',
        message: 'Trasa 3 (2.5 km) bit će obrisana. Obrisat će se i stanice na njoj: 4. Brisanje se ne može poništiti.',
        confirmLabel: 'Obriši trasu',
    });
    const bare = deletionPrompt('track', { name: 'Trasa 3', lengthKm: 1, stationCount: 0 }, hr);
    assert.ok(!bare.message.includes('stanice'), 'no stations, no mention of them');
});

test('a depot is called a depot; a station a station', () => {
    assert.equal(deletionPrompt('station', { name: 'Remiza Dubrava', depot: true }, hr).confirmLabel, 'Obriši remizu');
    const station = deletionPrompt('station', { name: 'Trg', depot: false }, hr);
    assert.equal(station.title, 'Obrisati stanicu?');
    assert.match(station.message, /„Trg”/);
});

test('a line names its trains and says its stations and routes stay', () => {
    const prompt = deletionPrompt('line', { name: 'Linija 7', trainCount: 3 }, hr);
    assert.match(prompt.message, /vlakovi na njoj: 3\./);
    assert.match(prompt.message, /Stanice i trase ostaju\./);
});

test('every prompt is translated in both languages', () => {
    const cases = [
        ['track', { name: 'X', lengthKm: 1, stationCount: 2 }],
        ['station', { name: 'X', depot: true }], ['station', { name: 'X', depot: false }],
        ['line', { name: 'X', trainCount: 1 }],
    ];
    for (const t of [hr, en]) {
        for (const [kind, facts] of cases) {
            const texts = Object.values(deletionPrompt(kind, facts, t)).join(' ');
            assert.doesNotMatch(texts, /delete[A-Z]\w+|\{\w+\}/, `${kind}: ${texts}`);
        }
    }
    assert.equal(deletionPrompt('line', { name: 'Line 2', trainCount: 0 }, en).message,
        'Line 2 will be deleted. Its stations and tracks stay. This cannot be undone.');
});

test('an unknown kind is an error, not a silent prompt', () => {
    assert.throws(() => deletionPrompt('train', {}, hr), /Unknown deletion kind/);
});
