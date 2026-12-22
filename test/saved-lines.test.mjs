// How a saved proposal's lines are read (web/saved-lines.js): a line keeps the stations, depot
// and train count it was saved with. The reading stood inside web/transit.js and left the train
// count out, so a proposal saved with six trains on a line opened with one.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const loaded = { exports: {} };
vm.runInNewContext(await read('../web/saved-lines.js'), { module: loaded });
const { readSavedLines, trainsToStart } = loaded.exports;
// Values made inside that script belong to its own world; compared here by content.
const plain = value => JSON.parse(JSON.stringify(value));

test('a line keeps the train count it was saved with', () => {
    const saved = [
        { stationIndices: [0, 1, 2], depotStationIndex: 0, trackIndex: 0, trainCount: 6 },
        { stationIndices: [3, 4], depotStationIndex: -1, trainCount: 10 },
    ];
    assert.deepEqual(plain(readSavedLines(saved, 2)), [
        { stationIndices: [0, 1, 2], depotStationIndex: 0, trainCount: 6 },
        { stationIndices: [3, 4], depotStationIndex: -1, trainCount: 10 },
    ]);
});

test('a save without a train count, or with one that is no whole number of trains, reads as no count', () => {
    const saved = [
        { stationIndices: [0, 1] },
        { stationIndices: [0, 1], trainCount: 2.5 },
        { stationIndices: [0, 1], trainCount: -1 },
        { stationIndices: [0, 1], trainCount: '4' },
    ];
    for (const line of readSavedLines(saved, 1)) assert.equal('trainCount' in line, false);
});

test('a line saved before lines listed their stations is one whole track, with its train count', () => {
    assert.deepEqual(plain(readSavedLines([{ trackIndex: 1, trainCount: 3 }, { trackIndex: 0 }], 2)), [{ trackIndex: 1, trainCount: 3 }, { trackIndex: 0 }]);
});

test('a line that names neither stations nor a track of the proposal is left out', () => {
    assert.deepEqual(plain(readSavedLines([{ trackIndex: 5, trainCount: 2 }, { stationIndices: [7] }, null, { stationIndices: [0, 1], trainCount: 2 }], 2)), [
        { stationIndices: [0, 1], depotStationIndex: -1, trainCount: 2 },
    ]);
    assert.deepEqual(plain(readSavedLines(undefined, 2)), []);
});

test('a line keeps a valid hex color it was saved with and ignores invalid color values', () => {
    const saved = [
        { stationIndices: [0, 1], depotStationIndex: 0, trainCount: 2, color: '#DC2626' },
        { stationIndices: [1, 2], depotStationIndex: 1, trainCount: 1, color: 'not-a-color' },
        { trackIndex: 0, color: ' #0891b2 ' },
    ];
    assert.deepEqual(plain(readSavedLines(saved, 2)), [
        { stationIndices: [0, 1], depotStationIndex: 0, trainCount: 2, color: '#dc2626' },
        { stationIndices: [1, 2], depotStationIndex: 1, trainCount: 1 },
        { trackIndex: 0, color: '#0891b2' },
    ]);
});

test('a line saved without trains is read as none, not as missing', () => {
    assert.deepEqual(plain(readSavedLines([{ stationIndices: [0, 1], depotStationIndex: 0, trainCount: 0 }], 1)), [
        { stationIndices: [0, 1], depotStationIndex: 0, trainCount: 0 },
    ]);
});

test('a line starts with what it ran or was saved with, none included; a new line starts with one', () => {
    // Read from a saved proposal: nothing running yet.
    assert.equal(trainsToStart(null, 6), 6);
    assert.equal(trainsToStart(null, 0), 0);
    assert.equal(trainsToStart(0, 0), 0);
    // A save without a count.
    assert.equal(trainsToStart(null, undefined), 1);
    assert.equal(trainsToStart(null, null), 1);
    assert.equal(trainsToStart(null, 2.5), 1);
    // A line just drawn: the planner makes it with an empty list of trains and no saved count.
    assert.equal(trainsToStart(0, undefined), 1);
    // Trains being put back on a running line: as many as it had.
    assert.equal(trainsToStart(3, 6), 3);
});

test('the page starts a line\'s trains by this file\'s rule and hands it the saved count as read', async () => {
    const planner = await read('../web/transit.js');
    assert.match(planner, /SavedLines\.trainsToStart\(line\.trains \? line\.trains\.length : null, line\.savedTrainCount\)/);
    assert.equal((planner.match(/savedTrainCount(: | = )lineData\.trainCount[,;]/g) || []).length, 2);
    assert.doesNotMatch(planner, /trainCount \|\| 1/);
});

test('the page reads saved lines through this file, loaded before the planner script', async () => {
    const planner = await read('../web/transit.js');
    assert.match(planner, /SavedLines\.readSavedLines\(rawData\?\.lines, tracks\.length\)/);
    const page = await read('../web/transit.html');
    const at = name => page.indexOf(`<script src="${name}?v=`);
    assert.ok(at('saved-lines.js') > 0 && at('saved-lines.js') < at('transit.js'), 'saved-lines.js must load before transit.js');
});
