// The ridership models: what every one of them must do, and what the four-step model was calibrated to.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import '../web/demand-models.js';

const { MODELS, solve, calibrate } = globalThis.DemandModels;
const zagreb = JSON.parse(await readFile(new URL('../city-packs/zagreb/data/zagreb_demand_cells.json', import.meta.url), 'utf8'));
const { calibration } = zagreb;

// A town 6 km by 6 km, flat and even, with stations on a line through its middle.
const KM = 1 / 111.32;
const town = { calibration, cells: Array.from({ length: 144 }, (_, at) => [(at % 12) * 0.5 * KM, Math.floor(at / 12) * 0.5 * KM, 1500, 900]) };
const station = (x, y) => ({ lat: x * KM, lng: y * KM, people: 4000, jobs: 2500, departures: 700 });
const line = (stops, xs, headwayMin = 6) => ({ stops, km: xs.map(x => Math.abs(x - xs[0])), minutes: xs.map((x, at) => Math.abs(x - xs[0]) * 1.5 + at * 0.4), headwayMin });
const xs = [0, 0.8, 1.6, 2.4, 3.2, 4, 4.8, 5.5];
const input = (changes = {}) => ({ city: town, added: [], stations: xs.map(x => station(x, 2.75)), links: [], lines: [line(xs.map((_, at) => at), xs)], fareEur: 0.2, ...changes });
const riders = (name, changes) => solve(name, input(changes)).lines.reduce((sum, { boardings }) => sum + boardings, 0);

for (const name of Object.keys(MODELS)) {
    test(`${name}: a line carries more the further it goes, and nobody rides where nothing runs`, () => {
        const whole = riders(name), half = riders(name, { lines: [line([0, 1, 2, 3], xs.slice(0, 4))] }), two = riders(name, { lines: [line([0, 1], xs.slice(0, 2))] });
        assert.ok(two > 0 && half > 2 * two && whole > 1.5 * half, `${two} ${half} ${whole}`);
        const none = solve(name, input({ lines: [] }));
        assert.deepEqual([none.lines, none.stations.reduce((sum, value) => sum + value, 0)], [[], 0]);
        const { lines, stations } = solve(name, input());
        assert.ok(Math.abs(stations.reduce((sum, value) => sum + value, 0) - lines[0].boardings) < 1e-6 * lines[0].boardings, 'on one line everyone boards once');
        assert.ok(lines[0].rideKm / lines[0].boardings < 5.5);
    });

    test(`${name}: a transfer joins two lines`, () => {
        const stations = [...xs.slice(0, 4).map(x => station(x, 2.75)), ...xs.slice(4).map(x => station(x, 2.75))];
        const lines = [line([0, 1, 2, 3], xs.slice(0, 4)), line([4, 5, 6, 7], xs.slice(4))];
        assert.ok(riders(name, { stations, lines, links: [[3, 4]] }) > 1.05 * riders(name, { stations, lines }));
    });
}

test('four-step: people answer to the wait, the fare and new neighbours', () => {
    const now = riders('four-step');
    assert.ok(riders('four-step', { lines: [line(xs.map((_, at) => at), xs, 30)] }) < 0.8 * now, 'a long wait puts them off');
    assert.ok(riders('four-step', { lines: [line(xs.map((_, at) => at), xs, 3)] }) > now);
    const fares = [0, 0.2, 1, 3].map(fareEur => riders('four-step', { fareEur }));
    assert.ok(fares.every((value, at) => !at || value < fares[at - 1]) && fares[3] < 0.75 * fares[1], String(fares));
    const added = [{ lat: 0, lng: 2.75 * KM, people: 5000, jobs: 1000 }];
    assert.ok(riders('four-step', { added }) > 1.05 * now);
    assert.ok(riders('four-step', { added: [{ ...added[0], people: 0, jobs: 0 }] }) - now < 1, 'the same town again, after a plan was tried');
    assert.equal(riders('four-step'), now);
});

test('four-step: a new line carries only part of the city\'s trips', () => {
    const trips = town.cells.length * 1500 * calibration.tripsPerResident;
    assert.ok(riders('four-step') < 0.2 * trips);
});

test('four-step: Zagreb\'s constants repeat how the city travels and what ZET carries', () => {
    const { constants, shares } = calibrate(zagreb.cells, calibration);
    for (const mode of Object.keys(calibration.shares)) {
        assert.ok(Math.abs(shares[mode] - calibration.shares[mode]) < 0.001, mode);
        assert.ok(Math.abs(constants[mode] - calibration.constants[mode]) < 0.001, mode);
    }
    // 1.3 vehicles a trip, 179.1 million passengers in 2024.
    const boardings = zagreb.cells.reduce((sum, cell) => sum + cell[2], 0) * calibration.tripsPerResident * calibration.shares.transit * 1.3 * 365;
    assert.ok(Math.abs(boardings / 179.1e6 - 1) < 0.01, String(boardings));
});

test('a city without data of its own gets the model that needs none', () => {
    assert.equal(riders('four-step', { city: null }), riders('reach'));
    assert.equal(riders('unknown'), riders('reach'));
});
