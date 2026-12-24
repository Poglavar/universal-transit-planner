// How long building takes, held against projects that are finished (docs/city-budget.md has their sources).
import assert from 'node:assert/strict';
import test from 'node:test';
import '../web/build-time.js';

const { days } = globalThis.BuildTime;
const months = section => days(section) * 12 / 365;

test('building takes about as long as it did elsewhere', () => {
    const surface = Array(3).fill({ kind: 'surface' }), deep = Array(3).fill({ kind: 'tunnel' });
    for (const [name, section, took] of [
        ['Jokeri light rail, 25 km', { metres: { 'at-grade': 25_000 }, stations: surface }, 52],
        ['Tampere tram, 15 km', { metres: { 'at-grade': 15_000 }, stations: surface }, 52],
        ['Olsztyn tram, 11 km', { metres: { 'at-grade': 11_000 }, stations: surface }, 39],
        ['Warsaw M2, 6 km', { metres: { tunnel: 6_100 }, stations: deep }, 60],
        ['Budapest M4, 7.4 km', { metres: { tunnel: 7_400 }, stations: deep }, 96],
    ]) assert.ok(months(section) / took > 0.65 && months(section) / took < 1.35, `${name}: ${months(section).toFixed(0)} months, took ${took}`);
});

test('the slowest part decides, and structures take longer than track on the ground', () => {
    const track = { 'at-grade': 1000 };
    assert.ok(months({ metres: { ...track, viaduct: 180 } }) > months({ metres: track }));
    assert.ok(months({ metres: { tunnel: 1000 } }) > 2 * months({ metres: track }));
    assert.equal(days({ metres: track, stations: [{ kind: 'surface' }] }), days({ metres: track }));
    assert.equal(Math.round(months({ metres: track, stations: [{ kind: 'tunnel' }] })), 48);
    assert.equal(Math.round(months({ stations: [{ kind: 'surface', depot: true }] })), 24);
    assert.equal(days({}), 0);
});
