// The live 3D panel's own arithmetic (web/relief-preview.js): how much of the window's foot the
// enlarged panel leaves to the elevation stripe.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

// The page loads it as a classic script; here it runs the same way, with a `module` to fill and
// no document, so only its pure helpers are made.
const source = await readFile(new URL('../web/relief-preview.js', import.meta.url), 'utf8');
const loaded = { exports: {} };
vm.runInNewContext(source, { module: loaded });
const preview = loaded.exports;

test('the enlarged panel stops above the elevation stripe, with a gap', () => {
    // A window 900 px tall whose stripe starts at 700: 200 px of stripe and its margin, plus 8.
    assert.equal(preview.clearanceAboveDockPx(900, 700), 208);
    assert.equal(preview.clearanceAboveDockPx(900, 700.4, 12), 212);
    // The stripe grows when its settings open: the panel gives way by as much.
    assert.equal(preview.clearanceAboveDockPx(900, 560), 348);
});

test('with no stripe on screen the enlarged panel keeps only the gap', () => {
    assert.equal(preview.clearanceAboveDockPx(900, null), 8);
    assert.equal(preview.clearanceAboveDockPx(900, undefined), 8);
    assert.equal(preview.clearanceAboveDockPx(900, NaN), 8);
    // A stripe scrolled or laid out beyond the window takes nothing from it.
    assert.equal(preview.clearanceAboveDockPx(900, 900), 8);
    assert.equal(preview.clearanceAboveDockPx(900, 1200), 8);
    assert.equal(preview.clearanceAboveDockPx(900, 0), 8);
    assert.equal(preview.clearanceAboveDockPx(null, 700), 8);
});

test('the panel offers enlarging, shrinking and closing, each named in the dictionary', async () => {
    const i18n = await readFile(new URL('../web/i18n.js', import.meta.url), 'utf8');
    for (const label of ['Povećaj', 'Smanji', 'Zatvori', '3D pregled', '3D pregled trase']) {
        assert.ok(source.includes(`"${label}"`) || source.includes(`>${label}<`), `${label} is in the panel`);
        assert.match(i18n, new RegExp(`'${label}': '[^']+'`), `${label} has an English text`);
    }
});
