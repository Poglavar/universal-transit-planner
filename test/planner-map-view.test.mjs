import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const module = { exports: {} };
vm.runInNewContext(readFileSync(new URL('../web/planner-location-context.js', import.meta.url), 'utf8'), { module, URLSearchParams });
const api = module.exports;

test('the view written to the address is the view read back', () => {
    const url = new URL('https://planner.example/?project=5&layers=public');
    api.setMapView(url, { lat: 45.8011234567, lon: 15.9712345678, zoom: 18.7349 });
    assert.equal(url.search, '?project=5&layers=public&lat=45.801123&lon=15.971235&zoom=18.73');
    const view = api.mapViewFromUrl(url.search);
    assert.deepEqual({ ...view }, { lat: 45.801123, lon: 15.971235, zoom: 18.73 });
    const again = new URL(url);
    api.setMapView(again, view);
    assert.equal(again.href, url.href);
});

test('a link without a complete, possible view does not claim one', () => {
    for (const search of ['', '?lat=45.8&lon=15.9', '?lat=45.8&zoom=13', '?lat=x&lon=15.9&zoom=13', '?lat=95&lon=15.9&zoom=13', '?lat=45.8&lon=15.9&zoom=-1']) {
        assert.equal(api.mapViewFromUrl(search), null, search);
    }
    assert.deepEqual({ ...api.mapViewFromUrl('?lat=0&lon=0&zoom=0') }, { lat: 0, lon: 0, zoom: 0 });
});

test('the base map reaches as far in as every overlay', () => {
    const source = readFileSync(new URL('../web/transit.js', import.meta.url), 'utf8');
    const zoomOf = text => Number(/\bmaxZoom: (\d+)/.exec(text)?.[1]);
    const layers = source.split('L.tileLayer(').slice(1).map(text => zoomOf(text.slice(0, text.indexOf('})'))));
    assert.ok(layers.length >= 4);
    assert.ok(layers.every(zoom => zoom === layers[0]), `tile layers stop at different zooms: ${layers}`);
});
