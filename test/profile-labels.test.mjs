import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const self = {};
for (const file of ['tunnel-cover-rule.js', 'planner-grade/profile-strip.js']) {
    vm.runInNewContext(readFileSync(new URL('../web/' + file, import.meta.url), 'utf8'), { self, globalThis: self });
}
const { stationLabels } = self.__profileStrip;
const plot = { x0: 40, w: 245 };
const measure = (name, selected) => name.length * (selected ? 7 : 6);

test('a selected station wins even near the edge of a crowded or reversed profile', () => {
    const marks = [44, 80, 83, 140, 180, 283].map((x, i) => ({ name: 'Stop ' + i, x, selected: i === 1 }));
    for (const list of [marks, marks.slice().reverse()]) {
        const labels = stationLabels(list, plot, measure);
        assert.equal(labels[0].name, 'Stop 1');
        assert.ok(labels.length < marks.length && labels.length > 1);
        let edge = plot.x0;
        for (const label of labels.sort((a, b) => a.left - b.left)) {
            assert.ok(label.left >= edge);
            edge = label.left + label.width;
            assert.ok(edge <= plot.x0 + plot.w);
        }
    }
});
