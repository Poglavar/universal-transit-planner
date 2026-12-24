// The author's own change of the fleet must mark the proposal as changed, or Save stays closed
// after it. Opening the cab also adds a train where a line has none, and must not mark anything.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const read = name => readFile(new URL(`../web/${name}`, import.meta.url), 'utf8');
// The budget's side of the page stands in a file of its own since the game grew several plans.
const planner = await read('transit.js') + await read('budget-game.js');
const count = pattern => (planner.match(pattern) || []).length;

function buyer({ affordable = true, added = true } = {}) {
    const calls = [];
    const context = vm.createContext({
        trainPriceEur: () => 3.5e6, formatCost: String, ui: en => en, window: {},
        canAffordTrain: () => { calls.push('afford'); return affordable; },
        addTrainToLine: (line, offset) => { calls.push(`add at ${offset}`); return added ? {} : null; },
        settleBuildBudget: () => calls.push('settle'),
        markProjectDirty: () => calls.push('changed'),
        setStatusMessage: () => {},
    });
    const start = planner.indexOf('function buyTrain(');
    vm.runInContext(planner.slice(start, planner.indexOf('\n}\n', start) + 3), context);
    return { calls, buy: () => context.buyTrain({}, 40) };
}

test('buying a train pays for it and marks the proposal as changed', () => {
    const { calls, buy } = buyer();
    assert.equal(buy(), true);
    assert.deepEqual(calls, ['afford', 'add at 40', 'settle', 'changed']);
});

test('a train that cannot be paid for or added changes nothing', () => {
    const poor = buyer({ affordable: false });
    assert.equal(poor.buy(), false);
    assert.deepEqual(poor.calls, ['afford']);
    const refused = buyer({ added: false });
    assert.equal(refused.buy(), false);
    assert.equal(refused.calls.includes('changed'), false);
});

test('the depot popup and the line sheet buy their trains, and only the cab adds one directly', () => {
    assert.equal(count(/^ +buyTrain\(line(, depotOffset \|\| 0)?\);$/gm), 2);
    assert.equal(count(/addTrainToLine\(/g), 5, 'the function, buyTrain, leaving the budget and two cab paths');
});

test('deleting a train settles the budget and marks the proposal as changed', () => {
    assert.equal(count(/removeTrainFromLine\(line, train\);\s+if \(\(line\.trains \|\| \[\]\)\.length < trainsBefore\) \{\s+settleBuildBudget\(\);\s+markProjectDirty\(\);/g), 1);
});
