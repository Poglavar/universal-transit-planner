import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = file => readFileSync(new URL('../web/'+file, import.meta.url), 'utf8');
const env = vm.createContext({ project: {} });
vm.runInContext(src('../node_modules/@turf/turf/turf.min.js'), env);
vm.runInContext(src('network-reach.js'), env);
const { turf, project, __networkReach: api } = env;
const rectangle = (x, y, w, h) => turf.bboxPolygon([x, y, x+w, y+h]).geometry;
const station = geometry => ({ catchmentPolygon: geometry, walkMinutes: 15, catchmentPopulation: 8, catchmentJobs: 12 });
function run(shapes, read, minutes = 15) {
    project.stations = shapes.map(station);
    return api.calculate(project.stations, minutes, read);
}

test('overlapping walking boundaries use their union once, including triple coverage', async () => {
    const first = rectangle(0,0,3,1), second = rectangle(1,0,3,1), third = rectangle(2,0,3,1);
    const reads = [];
    const read = async shapes => {
        reads.push(shapes);
        return {uniquePopulation:5,multiPopulation:3,uniqueJobs:15,multiJobs:9};
    };
    const summary = await run([first,second,third],read);
    assert.deepEqual([summary.uniquePopulation, summary.multiPopulation, summary.uniqueJobs, summary.multiJobs], [5,3,15,9]);
    assert.equal(reads.length,1);
    assert.deepEqual(reads[0],[first,second,third]);
    const g=api.boundary(summary,turf);
    assert.equal(api.boundary(summary,turf),g);
    assert.ok(turf.booleanEqual(g, rectangle(0,0,5,1)));
    assert.ok(api.matches(summary, project.stations, 15));
    assert.ok(!api.matches(summary, project.stations, 10));
    assert.ok(!api.matches(summary, [station(first),station(first),station(third)],15));
    const repeated = await run([first,first,first],read);
    assert.ok(turf.booleanEqual(api.boundary(repeated,turf), first));
});
test('disjoint catchments retain both components and exclude holes', async () => {
    const ring = rectangle(0,0,3,3);
    ring.coordinates.push(rectangle(1,1,1,1).coordinates[0].reverse());
    const result = await run([ring,rectangle(10,0,1,1)], async () => ({uniquePopulation:6,uniqueJobs:0}));
    assert.equal(result.uniqueJobs,0);
    const g=api.boundary(result,turf);
    assert.equal(g.type,'MultiPolygon');
    assert.equal(turf.booleanPointInPolygon([1.5,1.5],g),false);
    assert.equal(turf.booleanPointInPolygon([10.1,0.2],g),true);
});
test('empty, off and incomplete boundaries never fetch extra summaries', async () => {
    const g = rectangle(0,0,3,1);
    let calls=0;
    const no = () => calls++;
    assert.equal((await run([],no)).empty,true);
    assert.equal((await run([g,g],no,0)).empty,true);
    const missing = await run([g,null],no);
    assert.equal(api.boundary(missing,turf),null);
    assert.equal(missing.uniquePopulation,undefined);
    assert.equal(calls,0);
    const one = await run([g],async()=>({uniqueJobs:44}));
    assert.equal(api.boundary(one,turf),g);
    assert.equal(one.uniqueJobs,44);
});
test('a failed building query never substitutes the raw sum or hides parcel geometry', async () => {
    const g = rectangle(0,0,3,1);
    const result = await run([g,g], async () => { throw Error('unavailable'); });
    assert.equal(result.uniquePopulation,undefined);
    assert.equal(result.multiJobs,undefined);
    assert.ok(api.boundary(result,turf));
});
test('walking time round trip restores the saved geometry only at the original location', () => {
    const s = {latlng:[10,20]};
    const g = rectangle(0,0,3,1);
    api.remember(s,15,{catchmentPolygon:g});
    assert.equal(api.original(s,10),null);
    assert.equal(api.original(s,15).catchmentPolygon,g);
    s.latlng[1]=21;
    assert.equal(api.original(s,15),null);
});
