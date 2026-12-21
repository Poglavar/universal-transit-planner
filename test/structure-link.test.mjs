import assert from 'node:assert/strict';
import test from 'node:test';
import '../web/structure-link.js';

const { encode, decode, snapshot } = globalThis.__structureLink;
const defaults = { cutMultiplier: 2, g1000Station: 5000000 };

test('shared prices follow saved track and transfer order, including a zero price', () => {
    const overrides = { '4|station|54': 7000010, '4|at-grade': 0, '1|cut|0': 3, 'transfer|9': 15 };
    const objects = ['4|at-grade', '4|station|54', 'transfer|9'].map(key => ({ key }));
    const rates = { ...defaults, cutMultiplier: 1.75 };
    const hash = encode([{ objects, overrides }], [{ id: 2 }, { id: 4 }], [{ id: 9 }], rates, defaults);
    assert.match(hash, /2%7Cstation%7C54=7000010/);
    const decoded = decode(hash, defaults);
    assert.deepEqual(decoded, { rates, overrides: { '2|station|54': 7000010, '2|at-grade': 0, 'transfer|1': 15 } });
    assert.equal(snapshot(decoded, defaults), hash);
});

test('a local station override shares the solved chainage without leaking its local key', () => {
    const objects = [{ key: 'station|0', shareKey: '8|station|42' }];
    const hash = encode([{ objects, overrides: { 'station|0': 25 } }], [{ id: 8 }], [], defaults, defaults);
    assert.deepEqual(decode(hash, defaults).overrides, { '1|station|42': 25 });
});

test('legacy links remain local and invalid price fields are discarded', () => {
    assert.equal(decode('#anything', defaults), null);
    assert.equal(decode('#prices=2', defaults), null);
    assert.deepEqual(decode('#prices=1&1|at-grade=-1&transfer|2=1.5&1|x|5=0&__proto__=1&cutMultiplier=NaN&1|cut|0=99999999999999999', defaults),
        { rates: defaults, overrides: {} });
});
