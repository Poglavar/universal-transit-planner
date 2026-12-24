// What a line of a proposal runs over (web/line-services.js): which track ends meet in a
// junction, the chain of tracks between two stations, and the stretches of track, stations,
// speed and train count of every saved line. The junction search stood inside web/transit.js;
// the two fixtures are saved proposals whose routes the planner's map was recorded on before the
// search was moved here.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const world = vm.createContext({});
vm.runInContext(await read('../web/track-curve.js'), world);
vm.runInContext(await read('../web/saved-lines.js'), world);
vm.runInContext(await read('../web/line-services.js'), world);
const { LineServices, TrackCurve } = world;
// Values made inside those scripts belong to their own world; compared here by content.
const plain = value => JSON.parse(JSON.stringify(value));
const fixture = async id => JSON.parse(await read(`./fixtures/line-services/project-${id}.json`));

// Tracks on one street running east: each [from, to] in metres along it.
const M_PER_DEG_LNG = 111194.9 * Math.cos(45 * Math.PI / 180);
const along = metres => [45, 16 + metres / M_PER_DEG_LNG];
const track = (fromM, toM, more = {}) => ({ gauge: 'g1000', latlngs: [along(fromM), along(toM)], levels: [0, 0], ...more });
const tracksInOrder = sections => sections.map(section => section.trackIndex).filter((index, at, all) => at === 0 || all[at - 1] !== index);

test('track ends within a metre, of one gauge and one level, are a junction', () => {
    const first = track(0, 500);
    assert.deepEqual(plain(LineServices.connectedEnds([first, track(500.4, 900)], first, 'end')), [{ trackIndex: 1, fromEnd: 'start' }]);
    assert.deepEqual(plain(LineServices.connectedEnds([first, track(900, 500.4)], first, 'end')), [{ trackIndex: 1, fromEnd: 'end' }]);
    assert.deepEqual(plain(LineServices.connectedEnds([first, track(501.5, 900)], first, 'end')), []);
    assert.deepEqual(plain(LineServices.connectedEnds([first, track(500, 900, { gauge: 'g1435' })], first, 'end')), []);
    assert.deepEqual(plain(LineServices.connectedEnds([first, track(500, 900, { levels: [1, 0] })], first, 'end')), []);
    assert.deepEqual(plain(LineServices.connectedEnds([first, track(500, 900)], first, 'start')), []);
    // A track with no gauge is metre gauge; a level that is not a whole number counts as the ground.
    assert.deepEqual(plain(LineServices.connectedEnds([first, track(500, 900, { gauge: undefined, levels: [0.4, 0] })], first, 'end')), [{ trackIndex: 1, fromEnd: 'start' }]);
});

test('the chain between two tracks goes through the fewest junctions, and there is none without them', () => {
    // 0 — 1 — 2 in a row, 3 a long way round from 0 to 2 that is never needed, 4 on its own.
    const tracks = [track(0, 500), track(500, 900), track(900, 1500), track(2000, 2600), track(5000, 5600)];
    assert.deepEqual(plain(LineServices.trackChain(tracks, 0, 2)), [
        { trackIndex: 1, enteredFrom: 'start', exitEnd: 'end' },
        { trackIndex: 2, enteredFrom: 'start', exitEnd: 'end' },
    ]);
    assert.deepEqual(plain(LineServices.trackChain(tracks, 2, 0)), [
        { trackIndex: 1, enteredFrom: 'end', exitEnd: 'start' },
        { trackIndex: 0, enteredFrom: 'end', exitEnd: 'start' },
    ]);
    assert.equal(LineServices.trackChain(tracks, 0, 4), null);
});

test('a line over several tracks covers the track that joins them, though it has no station', async () => {
    const data = await fixture(39);
    const [first, second] = plain(LineServices.resolveServices(data));
    assert.deepEqual(tracksInOrder(first.sections), [3, 2, 1, 0]);
    assert.deepEqual(tracksInOrder(second.sections), [4, 2, 1, 0, 5]);
    // Track 1 holds no station and is run from its end to its start, whole.
    assert.equal(data.stations.filter(station => station.trackIndex === 1).length, 0);
    for (const service of [first, second]) {
        assert.deepEqual(service.sections.filter(section => section.trackIndex === 1), [{ trackIndex: 1, from: { end: 'end' }, to: { end: 'start' } }]);
        assert.equal(service.connected, true);
    }
    // The tracks the planner's map counted for these lines by their stations, before the move.
    for (const index of [0, 2, 3]) assert.ok(first.sections.some(section => section.trackIndex === index));
    for (const index of [0, 2, 4, 5]) assert.ok(second.sections.some(section => section.trackIndex === index));
    assert.deepEqual([first.stationIndices.length, second.stationIndices.length], [19, 29]);
    assert.deepEqual([first.trainCount, second.trainCount], [6, 6]);
    assert.deepEqual([first.gauge, first.speedKmh, first.dwellSeconds], ['g1000', 50, 10]);
});

test('a line\'s stretches follow one another without a gap', async () => {
    for (const id of [39, 55]) {
        const data = await fixture(id);
        const place = (section, side) => {
            const { latlngs } = data.tracks[section.trackIndex];
            if (Number.isInteger(section[side].station)) return { station: section[side].station };
            return { at: section[side].end === 'start' ? latlngs[0] : latlngs[latlngs.length - 1] };
        };
        for (const service of plain(LineServices.resolveServices(data))) {
            for (let at = 0; at + 1 < service.sections.length; at += 1) {
                const leaves = place(service.sections[at], 'to');
                const enters = place(service.sections[at + 1], 'from');
                if ('station' in leaves || 'station' in enters) assert.deepEqual(leaves, enters, `proposal ${id}, stretch ${at}`);
                else assert.ok(Math.hypot(leaves.at[0] - enters.at[0], leaves.at[1] - enters.at[1]) * 111194.9 < 1, `proposal ${id}, stretch ${at}`);
            }
        }
    }
});

test('a line calls at the stations of its route and at those placed on it afterwards', async () => {
    const [service] = plain(LineServices.resolveServices(await fixture(55)));
    assert.deepEqual(service.stationIndices.slice(0, 7), [3, 2, 1, 4, 0, 5, 6]);
    assert.deepEqual(service.stationIndices.slice(7).sort((a, b) => a - b), [7, 8, 9]);
    assert.equal(service.sections.length, 6);
    assert.deepEqual(tracksInOrder(service.sections), [0]);
    assert.deepEqual(service.sections[0], { trackIndex: 0, from: { station: 3 }, to: { station: 2 } });
});

test('a line saved as one whole track runs it end to end; train counts are read as the planner reads them', () => {
    const data = {
        tracks: [track(0, 500), track(600, 900, { gauge: 'g1435' })],
        stations: [{ trackIndex: 0, lineIndex: 0, latlng: along(100) }, { trackIndex: 0, lineIndex: 0, latlng: along(400) }, { trackIndex: 1, lineIndex: 1, latlng: along(700) }],
        lines: [{ trackIndex: 0 }, { trackIndex: 1, trainCount: 0 }, { trackIndex: 7 }, null],
    };
    assert.deepEqual(plain(LineServices.resolveServices(data)), [
        { lineIndex: 0, gauge: 'g1000', speedKmh: 50, dwellSeconds: 10, trainCount: 1, connected: true, sections: [{ trackIndex: 0, from: { end: 'start' }, to: { end: 'end' } }], stationIndices: [0, 1] },
        { lineIndex: 1, gauge: 'g1435', speedKmh: 70, dwellSeconds: 10, trainCount: 0, connected: true, sections: [{ trackIndex: 1, from: { end: 'start' }, to: { end: 'end' } }], stationIndices: [2] },
    ]);
});

test('a route whose tracks are not joined is marked, and the stretch between them is left out', () => {
    const data = {
        tracks: [track(0, 500), track(600, 900)],
        stations: [{ trackIndex: 0, latlng: along(100) }, { trackIndex: 0, latlng: along(400) }, { trackIndex: 1, latlng: along(700) }],
        lines: [{ stationIndices: [0, 1, 2], depotStationIndex: 0, trainCount: 2 }, { stationIndices: [1, 2], depotStationIndex: 1 }],
    };
    assert.deepEqual(plain(LineServices.resolveServices(data)), [
        { lineIndex: 0, gauge: 'g1000', speedKmh: 50, dwellSeconds: 10, trainCount: 2, connected: false, sections: [{ trackIndex: 0, from: { station: 0 }, to: { station: 1 } }], stationIndices: [0, 1, 2] },
    ]);
});

test('the gauges with a speed are the gauges with a curve radius', () => {
    assert.deepEqual(Object.keys(LineServices.SPEED_KMH).sort(), Object.keys(TrackCurve.MIN_CURVE_RADIUS_M).sort());
    assert.deepEqual(Object.keys(LineServices.DWELL_SECONDS).sort(), Object.keys(LineServices.SPEED_KMH).sort());
});

test('the page works out junctions and routes through this file, loaded after saved-lines.js and before the planner script', async () => {
    const planner = await read('../web/transit.js');
    assert.match(planner, /LineServices\.connectedEnds\(project\.tracks, track, trackEnd\)/);
    assert.match(planner, /LineServices\.trackChain\(project\.tracks, project\.tracks\.indexOf\(trackA\), project\.tracks\.indexOf\(trackB\)\)/);
    assert.match(planner, /LineServices\.endsCompatible\(track, endpoint, other, otherEndpoint\)/);
    assert.equal((planner.match(/LineServices\.SPEED_KMH\./g) || []).length, 3);
    assert.equal((planner.match(/LineServices\.DWELL_SECONDS\./g) || []).length, 3);
    const page = await read('../web/transit.html');
    const at = name => page.indexOf(`<script src="${name}`);
    assert.ok(at('saved-lines.js') > 0 && at('saved-lines.js') < at('line-services.js') && at('line-services.js') < at('transit.js'));
});

test('a day of trains follows from the length of the line and its stops', () => {
    const offsets = [500, 1500, 3500, 6500];
    const minutes = LineServices.minutesAlong('g1000', offsets);
    assert.equal(minutes[0], 0);
    assert.ok(minutes[3] > 6 / 50 * 60 && minutes[3] < 6 / 50 * 60 + 2, String(minutes));
    const [one, three] = [1, 3].map(trains => LineServices.serviceDay('g1000', offsets, trains));
    assert.equal(three.trainHours, 54);
    assert.ok(Math.abs(three.trainKm - 3 * one.trainKm) < 1e-9 && Math.abs(one.headwayMin - 3 * three.headwayMin) < 1e-9);
    const speedKmh = one.trainKm / one.trainHours;
    assert.ok(speedKmh > 25 && speedKmh < 50, `slower than its top speed: ${speedKmh}`);
    assert.deepEqual(plain(LineServices.serviceDay('g1000', offsets, 0)), { headwayMin: null, trainHours: 0, trainKm: 0 });
});
