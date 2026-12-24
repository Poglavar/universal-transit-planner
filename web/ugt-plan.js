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

    // The city's part of a plot, less the land it had already sold there as cadastral parcels.
    function cityShareOf(plot, soldParcels, turf) {
        let share = plot.land?.cityShare || 0;
        for (const { geometry } of share ? soldParcels : []) {
            if (geometry) share -= overlapM2(plot.geometry, geometry, turf) / plot.areaM2;
        }
        return share > 0.01 ? share : 0;
    }

    function overlapM2(a, b, turf) {
        const shared = turf.booleanIntersects(a, b) ? turf.intersect(turf.featureCollection([turf.feature(a), turf.feature(b)])) : null;
        return shared ? turf.area(shared) : 0;
    }

    // What the city can sell in the plan: its part of every plot whose price with the plan is known.
    function cityPlots(effects, soldParcels, turf) {
        return effects.plots.filter(plot => plot.land?.planEur > 0).map(plot => {
            const share = cityShareOf(plot, soldParcels, turf);
            return { key: plot.key, geometry: plot.geometry, share, areaM2: Math.round(plot.areaM2 * share),
                todayEur: Math.round((plot.land.todayEur || 0) * share), priceEur: Math.round(plot.land.planEur * share) };
        }).filter(plot => plot.priceEur > 0);
    }

    // The plan's months once land sales are counted: nothing is built on a city plot, and nothing on
    // it is cleared, before the month of its sale. `soldMonths`: plot key -> month, for the city's plots;
    // an unsold one has none. Other owners build when the plan says. Streets, parks and squares wait for
    // the plan's first building: the city does not lay them out for a plan nobody builds.
    function timeline(effects, plots, soldMonths) {
        const waits = new Map(plots.map(({ key }) => [key, soldMonths.get(key) ?? Infinity]));
        const from = (month, key) => Math.max(month, waits.get(key) ?? 0);
        const buildings = effects.buildings.map(item => {
            const startMonth = from(item.startMonth, item.plotKey);
            return { ...item, startMonth, endMonth: startMonth + item.endMonth - item.startMonth };
        });
        const cleared = (effects.cleared || []).map(item => ({ ...item, startMonth: item.plotKeys?.length
            ? Math.min(...item.plotKeys.map(key => from(item.startMonth, key))) : item.startMonth }));
        const firstMonth = buildings.length ? Math.min(...buildings.map(item => item.startMonth)) : 0;
        const publicLand = (effects.publicLand || []).map(item => ({ ...item, startMonth: Math.max(item.startMonth, firstMonth) }));
        return { ...effects, buildings, cleared, publicLand };
    }

    // What has fallen due by a month, each thing by its key: a plot's development charge when its first building
    // starts, a street, park or square and the property bought for it when work on it starts.
    function bills(effects, plan, month) {
        const started = new Set(effects.buildings.filter(item => month >= item.startMonth).map(item => item.plotKey));
        const works = effects.publicLand.filter(item => month >= item.startMonth);
        const items = (list, eurOf) => list.map(item => ({ key: item.key, eur: eurOf(item) })).filter(({ eur }) => Number.isFinite(eur));
        return [{ type: 'charge', plan, items: items(effects.plots.filter(plot => started.has(plot.key)), plot => plot.land?.chargeEur) },
            { type: 'works', plan, items: items(works, item => item.costEur) },
            { type: 'purchase', plan, items: items(works, item => item.purchaseEur || undefined) }];
    }

    // What the city buys for the plan's streets, parks and squares: the private land under them and the
    // buildings cleared there. A parcel it expropriated is already its own; one of its own that it sold
    // there is bought back at that price.
    function withPurchases(effects, soldParcels, expropriations, turf) {
        const taken = new Set(expropriations.map(({ parcelId }) => parcelId));
        const boughtBack = item => soldParcels.reduce((sum, { geometry, marketValueEur }) => (geometry
            ? sum + marketValueEur * overlapM2(item.geometry, geometry, turf) / turf.area(geometry) : sum), 0);
        return { ...effects, publicLand: (effects.publicLand || []).map(item => (item.purchases ? { ...item,
            purchaseEur: Math.round(item.purchases.filter(({ parcelId }) => !taken.has(parcelId))
                .reduce((sum, { landEur, buildingsEur }) => sum + landEur + buildingsEur, boughtBack(item))) } : item)) };
    }

    // Two plans cannot stand on the same land.
    function overlap(a, b, turf) {
        const boxed = effects => [...effects.plots, ...effects.publicLand, ...effects.buildings].map(({ geometry }) => ({ geometry, box: turf.bbox(geometry) }));
        const others = boxed(b);
        return boxed(a).some(one => others.some(two => one.box[0] < two.box[2] && two.box[0] < one.box[2] && one.box[1] < two.box[3] && two.box[1] < one.box[3]
            && overlapM2(one.geometry, two.geometry, turf) > 1));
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
        return { month, ...count, ...change(effects, month),
            yearsLeft: Math.max(0, ...effects.buildings.filter(item => Number.isFinite(item.endMonth)).map(item => (item.endMonth - month) / 12)) };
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

    // The plans published for a city: { cid, title, at: [lat, lng] }, newest first. A plan published again under the same
    // name is a new version, so only the latest of each name is listed.
    const LIST_PAGE = 50, LIST_PAGES = 10;
    async function published(apiUrl, city, fetchImpl = root.fetch.bind(root)) {
        const byTitle = new Map();
        for (let offset = 0, page = 0; offset !== null && page < LIST_PAGES; page += 1) {
            const url = new URL('plans', apiUrl);
            url.search = new URLSearchParams({ city, limit: LIST_PAGE, offset });
            const response = await fetchImpl(url.href);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const { plans, nextOffset } = await response.json();
            for (const { cid, title, content } of plans) {
                const at = String(content?.view?.at || '').split(',').slice(0, 2).map(Number);
                if (title && at.length === 2 && at.every(Number.isFinite) && !byTitle.has(title)) byTitle.set(title, { cid, title, at });
            }
            offset = nextOffset;
        }
        return [...byTitle.values()];
    }

    // What each plan adds: Map(cid → { people, jobs }), without those that could not be read. A few at a time.
    const SIZE_READERS = 4;
    async function sizes(apiUrl, plans, fetchImpl) {
        const known = new Map(), waiting = plans.map(({ cid }) => cid);
        await Promise.all(Array.from({ length: SIZE_READERS }, async () => {
            while (waiting.length) {
                const cid = waiting.shift();
                const { effects } = await load(apiUrl, cid, fetchImpl).catch(() => ({}));
                if (effects) known.set(cid, { people: effects.totals.people - (effects.totals.clearedPeople || 0), jobs: effects.totals.jobs - (effects.totals.clearedJobs || 0) });
            }
        }));
        return known;
    }

    // Those to offer: the ones in view or close to it, or with a search every one whose name has all its words. The
    // largest come first, and without sizes the nearest to the middle of the map.
    const NEARBY_M = 10_000;
    const plain = text => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();
    function choices(plans, { search = '', centre, inView, taken = [], sizes: known = new Map() }) {
        const words = plain(search).split(/\s+/).filter(Boolean);
        const added = ({ size }) => (size ? size.people + size.jobs : 0);
        const metres = ([lat, lng]) => Math.hypot(lat - centre.lat, (lng - centre.lng) * Math.cos(centre.lat * Math.PI / 180)) * 111320;
        return plans.filter(({ cid }) => !taken.includes(cid)).map(plan => ({ ...plan, distanceM: metres(plan.at), size: known.get(plan.cid) || null }))
            .filter(plan => (words.length ? words.every(word => plain(plan.title).includes(word)) : plan.distanceM <= NEARBY_M || inView(plan.at)))
            .sort((a, b) => added(b) - added(a) || a.distanceM - b.distanceM);
    }

    root.UgtPlan = Object.freeze({ DAYS_PER_MONTH, cidOf, load, published, sizes, choices, cityPlots, overlapM2, timeline, bills, withPurchases, overlap, phase, reach, change, progress, reachedByAny });
})(globalThis);
