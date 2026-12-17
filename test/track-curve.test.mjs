// The curve a drawn track follows (web/track-curve.js): the planner's corner rounding, moved
// out of web/transit.js. The fixture holds what the functions answered where they stood
// before the move (commit c33f24c), run on small lines of each gauge; the moved code must
// answer the same to the last digit, or every saved proposal would be drawn differently.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const loaded = { exports: {} };
vm.runInNewContext(await read('../web/track-curve.js'), { module: loaded });
const curve = loaded.exports;
const before = JSON.parse(await read('./fixtures/track-curve-before-move.json'));
// Values made inside that script belong to its own world; compared here by content, and an
// absent entry of a windowed plan reads as null, as it does in the fixture.
const plain = value => JSON.parse(JSON.stringify(value));

for (const [name, recorded] of Object.entries(before.cases)) {
    test(`same as before the move — ${name}`, () => {
        const radius = curve.centrelineMinRadiusM(recorded.gauge);
        assert.equal(radius, recorded.whole.minRadiusM);
        const { plan, chunks, points } = curve.smoothTrack(recorded.latlngs, radius);
        assert.deepEqual(plain(points), recorded.whole.points);
        assert.deepEqual(plain(chunks.map(chunk => chunk.length)), recorded.whole.chunks);
        const whole = curve.buildCurvePlan(recorded.latlngs, radius);
        assert.deepEqual(plain(whole.violations), recorded.whole.violations);
        assert.deepEqual(plain(whole.turns), recorded.whole.turns);
        assert.deepEqual(plain(Array.from(whole.segmentLengths)), recorded.whole.segmentLengths);
        if (plan) assert.deepEqual(plain(plan.turns), recorded.whole.turns);
        if (recorded.window) {
            const part = curve.buildCurvePlan(recorded.latlngs, radius, recorded.window);
            assert.equal(part.partial, recorded.window.partial);
            assert.deepEqual(plain(part.violations), recorded.window.violations);
            assert.deepEqual(plain(Array.from(part.turns)), recorded.window.turns);
            assert.deepEqual(plain(Array.from(part.segmentLengths, length => (length === undefined ? null : length))), recorded.window.segmentLengths);
        }
    });
}

// Metres east and north of a point near Zagreb, as [lat, lng].
const at = (east, north) => [45.8 + north / 111194.9, 15.97 + east / (111194.9 * Math.cos(45.8 * Math.PI / 180))];
const metres = (a, b) => Math.hypot((b[0] - a[0]) * 111194.9, (b[1] - a[1]) * 111194.9 * Math.cos(45.8 * Math.PI / 180));

test('a corner becomes an arc of the gauge\'s radius, tangent to both straights', () => {
    const corner = at(300, 0);
    const radius = curve.centrelineMinRadiusM('g1435');
    assert.equal(radius, 101.7);
    const { points, chunks } = curve.smoothTrack([at(0, 0), corner, at(300, 300)], radius);
    // The arc's centre for a turn from east to north: one radius in from both legs.
    const centre = at(300 - radius, radius);
    for (const point of chunks[1]) assert.ok(Math.abs(metres(centre, point) - radius) < 0.02, `off the arc by ${metres(centre, point) - radius}`);
    // It leaves the first straight one radius before the corner (tan 45° = 1) and never reaches the corner.
    assert.ok(Math.abs(metres(chunks[1][0], at(300 - radius, 0))) < 0.02);
    assert.ok(Math.abs(metres(chunks[1].at(-1), at(300, radius))) < 0.02);
    assert.ok(points.every(point => metres(point, corner) > 0.29 * radius));
    assert.equal(points.length, 2 + chunks[1].length);
});

test('points along an arc are as far apart as asked, the planner\'s 0.75 m unless told', () => {
    const line = [at(0, 0), at(300, 0), at(300, 300)];
    const radius = curve.centrelineMinRadiusM('g1000');
    const gaps = points => points.slice(1).map((point, index) => metres(points[index], point));
    const fine = curve.smoothTrack(line, radius).chunks[1];
    const coarse = curve.smoothTrack(line, radius, { sampleSpacingM: 3 }).chunks[1];
    assert.ok(Math.max(...gaps(fine)) <= 0.76);
    assert.ok(Math.max(...gaps(coarse)) <= 3.01 && Math.max(...gaps(coarse)) > 2.5);
    // The same arc either way: same ends.
    assert.ok(metres(fine[0], coarse[0]) < 1e-6 && metres(fine.at(-1), coarse.at(-1)) < 1e-6);
});

test('legs too short for the arc keep the old small softening and are reported', () => {
    const line = [at(0, 0), at(200, 0), at(200, 18), at(400, 18)];
    const radius = curve.centrelineMinRadiusM('g1000');
    const plan = curve.buildCurvePlan(line, radius);
    assert.deepEqual(plain(plan.violations.map(violation => violation.segmentIndex)), [1]);
    // Two right angles at its ends would each take one radius of it (the corners are square to a millimetre).
    assert.ok(Math.abs(plan.violations[0].requiredM - 2 * radius) < 0.01);
    const { chunks } = curve.smoothTrack(line, radius);
    // 45 % of the 18 m leg on each side of the corner, not the 26.4 m the arc would need.
    assert.ok(Math.abs(metres(chunks[1][0], line[1]) - 8) < 0.02);
    assert.ok(Math.abs(metres(chunks[1].at(-1), line[1]) - 8) < 0.02);
});

test('a line without a corner comes back as it is', () => {
    const two = [at(0, 0), at(500, 40)];
    assert.deepEqual(plain(curve.smoothTrack(two, 26.4).points), two);
    assert.deepEqual(plain(curve.smoothTrack([], 26.4).points), []);
    assert.deepEqual(plain(curve.smoothTrack(null, 26.4).points), []);
    const straight = [at(0, 0), at(100, 0), at(200, 0.5)];
    assert.deepEqual(plain(curve.smoothTrack(straight, 26.4).points), straight);
});
