import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const transit = readFileSync(new URL('../web/transit.js', import.meta.url), 'utf8');
function fn(name) {
    const start = transit.indexOf('function ' + name + '(');
    assert.ok(start >= 0, 'Missing ' + name);
    return transit.slice(start, transit.indexOf('\n}', start) + 2);
}

const scope = {
    L: { latLng: (lat, lng) => ({ lat, lng }) },
    DEG_TO_RAD: Math.PI / 180, EARTH_RADIUS_M: 6371000,
    UNDERGROUND_STATION_ENVELOPE_HALF_LENGTH_METERS: 85, UNDERGROUND_STATION_ENVELOPE_SAMPLE_M: 5,
    UNDERGROUND_STATION_STRAIGHT_TOLERANCE_METERS: 1, UNDERGROUND_STATION_LEVEL_TOLERANCE_METERS: 0.25,
    resampleLatLngsSmooth: latlngs => latlngs, getStationCheckElevationM: () => null,
};
vm.runInNewContext(['nearestPointOnSegment', 'getStationSegmentAnchor', 'interpolateSegmentPosition', 'latLngToLocalMeters',
    'distanceMetersLatLng', 'getUndergroundStationAlignment'].map(fn).join('\n'), scope);
// Points in metres east and north of a place in Zagreb.
const at = (x, y) => [45.8 + y / 111195, 16 + x / (111195 * Math.cos(45.8 * Math.PI / 180))];
const stretch = (points, station) => {
    const { ok, driftM, envelopeLatLngs: path } = scope.getUndergroundStationAlignment({ latlngs: points.map(p => at(...p)) }, at(...station));
    let lengthM = 0;
    for (let i = 1; i < path.length; i++) lengthM += scope.distanceMetersLatLng(...path[i - 1], ...path[i]);
    return { ok, driftM, lengthM };
};

test('the other arm of a U-shaped track is not part of a station', () => {
    const result = stretch([[0, 0], [3000, 0], [3000, 5000], [0, 5000]], [1500, 0]);
    assert.equal(result.ok, true);
    assert.ok(result.driftM < 0.1, String(result.driftM));
    assert.ok(Math.abs(result.lengthM - 170) < 0.5, String(result.lengthM));
});

test('a bend inside the station is still a fault, no longer than the station', () => {
    const result = stretch([[0, 0], [1000, 0], [1000, 5000]], [960, 0]);
    assert.equal(result.ok, false);
    assert.ok(Math.abs(result.driftM - 45) < 0.5, String(result.driftM));
    assert.ok(Math.abs(result.lengthM - 170) < 0.5, String(result.lengthM));
});

test('a station by the end of its track is measured to the end', () => {
    assert.ok(Math.abs(stretch([[0, 0], [1000, 0]], [970, 0]).lengthM - 115) < 0.5);
});
