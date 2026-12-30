// The other trains of a ride carry the same kind of height as the ridden one. Without it
// the 3D view cannot tell 113 m above sea level from 113 m above the street.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../web/transit.js', import.meta.url), 'utf8');
const cut = (name) => {
    const start = source.indexOf(`function ${name}(`);
    assert.ok(start !== -1, name);
    return source.slice(start, source.indexOf('\n}\n', start) + 3);
};

function otherTrains(modelGrade) {
    const mine = { id: 1, distanceMeters: 0, direction: 1 };
    const context = vm.createContext({
        plannerCabModelGradeActive: modelGrade,
        project: { lines: [{ id: 7, number: '1', gauge: 'g1000', trains: [mine,
            { id: 2, distanceMeters: 500, direction: 1 }, { id: 3, distanceMeters: 900, direction: -1 }] }] },
        getLineMotionProfile: () => ({}),
        getLineColor: () => '#2563eb',
        isLineFullyUnderground: () => false,
        isMetroStyleLine: () => false,
        getTrainPosition: (_, d, direction) => ({ latlng: { lat: 45.77, lng: 16 + d / 1e5 }, angleDeg: direction > 0 ? 0 : 180 }),
        getLineElevationAt: () => ({ elevM: 112.884, slopeDeg: 1.5 }),
        offsetLatLngRightOfTravel: (lat, lon) => ({ lat, lon }),
        getLineTrackCenterOffsetAtDistance: () => 1.4,
        normalizeGauge: gauge => gauge,
    });
    vm.runInContext(`${cut('plannerCabPoseElevationAt')}${cut('makeOtherTrainsFn')}; this.make = makeOtherTrainsFn;`, context);
    return context.make(mine)();
}

test('heights above sea level say so, and the grade follows the direction of travel', () => {
    const [ahead, back] = otherTrains(true);
    assert.deepEqual([ahead.id, back.id], [2, 3]);
    for (const pose of [ahead, back]) {
        assert.equal(pose.y, 112.884);
        assert.equal(pose.elevationMode, 'absolute');
        assert.equal(pose.elevationDatum, 'EVRF2000');
    }
    assert.deepEqual([ahead.pitchDeg, back.pitchDeg], [1.5, -1.5]);
});

test('in the flat world a height stays relative to the ground', () => {
    for (const pose of otherTrains(false)) assert.equal(pose.elevationMode, undefined);
});
