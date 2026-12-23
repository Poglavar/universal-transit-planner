// A published UGT plan inside the transit project: which of its buildings stand on a given day of
// the budget calendar, and how many residents and jobs it adds to a walking area. UGT works out the
// plan's effects (GET /plans/<cid>/effects); this file only runs them through time. No DOM, no map.
(function (root) {
    'use strict';
    const DAYS_PER_MONTH = 365 / 12;
    const CID = /\bbaf(?:krei|ybei)[a-z2-7]{52}\b/;

    // A plan's link, or the id by itself.
    const cidOf = text => String(text || '').match(CID)?.[0] || null;

    async function load(apiUrl, cid, fetchImpl = root.fetch.bind(root)) {
        const response = await fetchImpl(new URL(`plans/${cid}/effects`, apiUrl).href);
        if (response.status === 404) return { error: 'missing' };
        if (!response.ok) return { error: 'unavailable' };
        const effects = await response.json();
        return effects?.planCid === cid && Array.isArray(effects.buildings) ? { effects } : { error: 'unavailable' };
    }

    const phase = (item, month) => (month >= item.endMonth ? 'standing' : month >= item.startMonth ? 'construction' : 'planned');

    // Which buildings a walking area reaches does not change with time; remember it per area.
    const reached = new WeakMap();
    function reach(effects, area, turf) {
        if (!area) return { buildings: [], cleared: [] };
        if (!reached.has(area)) reached.set(area, new WeakMap());
        const known = reached.get(area);
        if (!known.has(effects)) {
            const inside = item => turf.booleanIntersects(item.geometry, area);
            known.set(effects, { buildings: effects.buildings.filter(inside), cleared: (effects.cleared || []).filter(inside) });
        }
        return known.get(effects);
    }

    // Residents and jobs added by the finished buildings, less those of the buildings cleared.
    function change({ buildings, cleared }, month) {
        const total = { people: 0, jobs: 0 };
        for (const item of buildings) {
            if (phase(item, month) !== 'standing') continue;
            total.people += item.people || 0;
            total.jobs += item.jobs || 0;
        }
        for (const item of cleared || []) {
            if (month < item.startMonth) continue;
            total.people -= item.people;
            total.jobs -= item.jobs;
        }
        return total;
    }

    function progress(effects, days) {
        const month = days / DAYS_PER_MONTH;
        const count = { standing: 0, construction: 0, planned: 0 };
        for (const building of effects.buildings) count[phase(building, month)] += 1;
        return { month, ...count, ...change(effects, month), yearsLeft: Math.max(0, (effects.totals.months - month) / 12) };
    }

    // The same buildings, each once, over all the stations' areas.
    function reachedByAny(effects, areas, month, turf) {
        const buildings = new Set(), cleared = new Set();
        for (const area of areas) {
            const hit = reach(effects, area, turf);
            hit.buildings.forEach(item => buildings.add(item));
            hit.cleared.forEach(item => cleared.add(item));
        }
        return change({ buildings: [...buildings], cleared: [...cleared] }, month);
    }

    root.UgtPlan = Object.freeze({ DAYS_PER_MONTH, cidOf, load, phase, reach, change, progress, reachedByAny });
})(globalThis);
