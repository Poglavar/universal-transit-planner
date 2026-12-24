// The 3D view's own arithmetic (web/view-3d.js), and the names of its buttons.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

// The page loads it as a classic script; here it runs the same way, with a `module` to fill and
// no document, so only its pure helpers are made.
const source = await readFile(new URL('../web/view-3d.js', import.meta.url), 'utf8');
const loaded = { exports: {} };
vm.runInNewContext(source, { module: loaded });
const view = loaded.exports;
const plain = value => JSON.parse(JSON.stringify(value));

test('the spot just edited is the corner that moved, the end that grew or the height that changed', () => {
    const track = { latlngs: [[45.8, 15.9], [45.8, 15.95], [45.8, 16]], verticalProfile: { pvis: [{ dM: 0, elevAslM: 110 }, { dM: 1000, elevAslM: 112 }] } };
    const moved = { ...track, latlngs: [[45.8, 15.9], [45.81, 15.95], [45.8, 16]] };
    assert.deepEqual(plain(view.findEditedNode([track], [moved])), { lat: 45.81, lon: 15.95 });
    const grown = { ...track, latlngs: [...track.latlngs, [45.8, 16.05]] };
    assert.deepEqual(plain(view.findEditedNode([track], [grown])), { lat: 45.8, lon: 16.05 });
    const raised = { ...track, verticalProfile: { pvis: [{ dM: 0, elevAslM: 110 }, { dM: 1000, elevAslM: 118 }] } };
    const spot = view.findEditedNode([track], [raised]);
    assert.ok(spot.lon > 15.912 && spot.lon < 15.914, `1000 m along the line, not ${spot.lon}`);
    assert.equal(view.findEditedNode([track], [track]), null);
});

test('each text of the view and of 2D | 3D has an English version', async () => {
    const i18n = await readFile(new URL('../web/i18n.js', import.meta.url), 'utf8');
    const html = await readFile(new URL('../web/transit.html', import.meta.url), 'utf8');
    const switchHtml = html.slice(html.indexOf('id="mapViewSwitch"'), html.indexOf('</div>', html.indexOf('id="mapViewSwitch"')));
    const inPage = [...switchHtml.matchAll(/(?:aria-label|title)="([^"]+)"/g)].map(match => match[1]);
    assert.equal(inPage.length, 2);
    for (const label of ['Povećaj', 'Zatvori', '3D pregled', '3D prikaz karte', ...inPage]) {
        assert.ok(inPage.includes(label) || source.includes(`"${label}"`) || source.includes(`>${label}<`), `${label} is in the view`);
        assert.ok(i18n.includes(`'${label}': '`), `${label} has an English text`);
    }
});
