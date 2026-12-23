// The planner may release the current project only to the UGT tab opened for it.
import assert from 'node:assert/strict';
import test from 'node:test';
import '../web/ugt-link.js';

const { openProposal, parcelUrl } = globalThis.UgtLink;
const origin = 'https://map.test';
const file = new File(['unsaved proposal'], 'transit-project.json');

function fakeBrowser() {
    const host = {
        tab: {},
        open(href, target) {
            assert.equal(target, '_blank');
            this.url = new URL(href);
            return this.tab;
        },
        addEventListener(type, fn) { this[type] = fn; },
        removeEventListener(type, fn) { assert.equal(this[type], fn); delete this[type]; },
        setTimeout(fn) { this.timeout = fn; return 1; },
        clearTimeout(id) { assert.equal(id, 1); delete this.timeout; },
    };
    return host;
}

test('the project goes once to the expected tab and origin, outside the map URL', async () => {
    const browser = fakeBrowser();
    const result = openProposal(browser, origin + '/?city=demo', [45, 16], file);
    assert.deepEqual(Object.fromEntries(browser.url.searchParams), { city: 'demo', at: '45,16,14', transit: '1' });
    const sent = [];
    const ready = {
        source: browser.tab, origin, data: { type: 'ugt:transit-ready' },
        ports: [{ postMessage: value => sent.push(value), close: () => sent.push('closed') }],
    };
    browser.message({ ...ready, origin: 'https://other.test' });
    browser.message({ ...ready, source: {} });
    browser.message({ ...ready, data: {} });
    browser.message({ ...ready, ports: [] });
    assert.deepEqual(sent, []);
    browser.message(ready);
    assert.equal(await result, null);
    assert.equal(sent[0], file);
    assert.equal(sent[1], 'closed');
    assert.equal(browser.message, undefined);
    assert.equal(browser.timeout, undefined);
});

test('blocked popups and tabs that never connect leave no listener holding the project', async () => {
    const browser = fakeBrowser();
    const open = () => openProposal(browser, origin, [45, 16], file);
    const pending = open();
    browser.timeout();
    assert.equal(await pending, 'ugtTimeout');
    assert.equal(browser.message, undefined);
    browser.tab = null;
    assert.equal(await open(), 'ugtBlocked');
    assert.equal(browser.message, undefined);
});

test('parcelUrl links directly to the selected parcel id and map center in UGT', () => {
    const href = parcelUrl(origin + '/?city=demo', {
        parcel_key: 'HR-335258-4341/2',
        latlng: [45.801234, 15.978901],
    });
    const parsed = new URL(href);
    assert.equal(parsed.searchParams.get('city'), 'demo');
    assert.equal(parsed.searchParams.get('parcel'), 'HR-335258-4341/2');
    assert.equal(parsed.searchParams.get('at'), '45.801234,15.978901,17');
    assert.equal(parcelUrl('', { parcel_key: 'HR-1-1' }), '');
});
