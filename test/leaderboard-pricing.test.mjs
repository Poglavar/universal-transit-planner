import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const local = new Map();
const browser = vm.createContext({ localStorage: {
    getItem: key => local.get(key), setItem: (key, value) => local.set(key, value),
    removeItem: key => local.delete(key),
} });
const pricingSource = await readFile(new URL('../web/transit-pricing.js', import.meta.url), 'utf8');
for (const name of ['planner-grade/civil-objects', 'transit-pricing']) {
    vm.runInContext(await readFile(new URL('../web/' + name + '.js', import.meta.url), 'utf8'), browser);
}
const pricing = browser.TransitPricing;
const { DEFAULT_PRICING, projectQuantities, repriceProjects, objectCostScope } = pricing;
const track = { latlngs: [[1, 0], [1, .01]], levels: [0, 0], gauge: 'g1000' };
const data = {
    tracks: [track, { ...track, gauge: 'g1435', levels: [-1, -1] }],
    stations: [{ trackIndex: 0 }, { trackIndex: 1, stationType: 'depot', structureKind: 'cut' }],
    transferLinks: [{ linkType: 'underground' }, { linkType: 'overground' }],
};
const items = projectQuantities(data);
const quantities = new Map([[1, items], [2, items]]);
const saved = Object.freeze([1, 2].map(id => Object.freeze({
    id, total_population: '1000', total_jobs: id === 1 ? '500' : null,
})));

test('compact mixed-gauge bills agree with full project metrics under different unit prices', () => {
    local.clear();
    assert.equal(items.length, 6);
    assert.doesNotMatch(JSON.stringify(items), /latlng|levels|profile|segments|catchment/i);
    assert.equal(items[3].gauge, 'g1435');
    for (const rates of [DEFAULT_PRICING, { ...DEFAULT_PRICING, tunnelMultiplier: 3.4, g1435Depot: 102333 }]) {
        const [first, second] = repriceProjects(saved, quantities, rates);
        const total = Math.round(pricing.computeProjectMetrics(data, {}, rates).totalCostEur);
        assert.equal(first.total_cost_eur, total);
        assert.equal(second.total_cost_eur, total);
        assert.equal(first.cost_per_person, total / 1000);
        assert.equal(first.cost_per_job, total / 500);
        assert.equal(second.cost_per_job, null);
    }
});

test('changing station, transfer or track prices affects only the matching saved project', () => {
    local.clear();
    const [before] = repriceProjects(saved, quantities, DEFAULT_PRICING);
    for (const [key, eur] of [['station|0', 0], ['transfer|1', 42], ['1|at-grade', 55]]) {
        pricing.setObjectCost(objectCostScope(1), key, eur);
        const [first, second] = repriceProjects(saved, quantities, DEFAULT_PRICING);
        assert.ok(first.total_cost_eur < before.total_cost_eur);
        if (key === 'station|0') assert.equal(first.total_cost_eur, before.total_cost_eur - 5000000);
        if (key === 'transfer|1') assert.equal(first.total_cost_eur, before.total_cost_eur - 20000000 + 42);
        assert.equal(second.total_cost_eur, before.total_cost_eur);
        pricing.clearObjectCost(objectCostScope(1), key);
        assert.deepEqual(repriceProjects(saved, quantities, DEFAULT_PRICING)[0], before);
    }
});

test('a matched platform price moves once to the saved station without crossing scopes', () => {
    local.clear();
    for (const id of [1, 2]) pricing.setObjectCost(objectCostScope(id), '1|station|40', 0);
    const matches = [['1|station|40', 'station|0']];
    pricing.migrateStationCosts(objectCostScope(1), matches);
    pricing.migrateStationCosts(objectCostScope(1), matches);
    assert.deepEqual({ ...pricing.getObjectCosts(objectCostScope(1)) }, { 'station|0': 0 });
    assert.deepEqual({ ...pricing.getObjectCosts(objectCostScope(2)) }, { '1|station|40': 0 });
});

test('public mode retains custom rates and per-project overrides for the next comparison', () => {
    local.clear();
    assert.equal(pricing.usesMyPrices(), false);
    pricing.savePricing({ ...DEFAULT_PRICING, g1000TrackPerKm: 25000000 });
    pricing.setObjectCost(objectCostScope(1), 'station|0', 53000);
    assert.equal(pricing.usesMyPrices(), true);
    pricing.setPriceMode(false);
    assert.equal(pricing.usesMyPrices(), false);
    assert.deepEqual(pricing.activeRates(), DEFAULT_PRICING);
    pricing.setPriceMode(true);
    assert.equal(pricing.activeRates().g1000TrackPerKm, 25000000);
    assert.equal(pricing.getObjectCosts(objectCostScope(1))['station|0'], 53000);
    assert.equal(pricing.isPriceChange(pricing.OBJECT_COST_STORAGE_KEY), true);
    assert.equal(pricing.isPriceChange('other-setting'), false);
});

test('prices typed for an unsaved draft last as long as its page, and never reach the browser store', () => {
    const store = new Map();
    const page = () => {
        const context = vm.createContext({ localStorage: {
            getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value),
        } });
        vm.runInContext(pricingSource, context);
        return context.TransitPricing;
    };
    const first = page();
    first.setObjectCost('project:5', 'track|0', 7);
    first.setObjectCost('draft', 'track|0', 9);
    assert.equal(first.getObjectCosts('draft')['track|0'], 9);
    first.clearObjectCost('project:5', 'missing');
    assert.equal(first.getObjectCosts('draft')['track|0'], 9);

    // What an older version of the planner left behind.
    const [key] = [...store.keys()];
    store.set(key, JSON.stringify({ ...JSON.parse(store.get(key)), draft: { 'track|0': 11 } }));
    const next = page();
    assert.equal(next.hasObjectCosts('draft'), false);
    assert.equal(next.getObjectCosts('project:5')['track|0'], 7);
});
