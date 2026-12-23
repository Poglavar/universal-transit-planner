// What a UGT plan is worth to the budget. The plan itself brings only shapes, floor areas and months. Prices come from the
// land price service (docs/provider-contracts.md), ownership from the holdings service, and the rules from the game's
// settings. What the services answered is kept with the game, so a reopened game has the prices it was played at.
// How the numbers were found: docs/city-budget.md. No DOM, no map.
(function (root) {
    'use strict';
    const SELLABLE_SHARE = 0.8, HEIGHT_PREMIUM_PER_FLOOR = 0.015, SOFT_COST_SHARE = 0.15, STOREY_M = 3;
    const WORKS_EUR_M2 = Object.freeze({ road: 150, square: 200, park: 30, lake: 30 });
    // Straight-line reach of a station's effect on land.
    const STATION_REACH_M = 500;
    const BASES = new Set(['assessed', 'nearby', 'estimate']);

    async function post(url, body, fetchImpl) {
        const response = await fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        if (response.status === 404) return null; // this city has no such service
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
    }

    // Everything the budget has to know about the land of one plan. Without a holdings service nothing is the city's,
    // without a price service nothing has a price.
    async function load({ pricesUrl, holdingsUrl }, effects, fetchImpl = root.fetch.bind(root)) {
        const { plots, publicLand, cleared } = effects;
        const shapes = [...plots, ...publicLand].map(item => item.geometry);
        const buildings = (cleared || []).map(({ key }) => Number(key)).filter(Number.isInteger);
        const held = (holdingsUrl && shapes.length && await post(holdingsUrl, { shapes, buildings }, fetchImpl))
            || { shapes: shapes.map(() => ({ cityShare: 0, private: [] })), buildings: [] };
        const pieces = publicLand.map((piece, index) => ({ key: piece.key, parcels: held.shapes[plots.length + index].private }));
        const parcels = [...new Map(pieces.flatMap(({ parcels: under }) => under).map(parcel => [parcel.parcelId, parcel])).values()];
        const asked = [...plots.map(plot => plot.geometry), ...parcels.map(parcel => parcel.point)];
        const answer = (pricesUrl && asked.length && await post(pricesUrl, { shapes: asked }, fetchImpl)) || { prices: asked.map(() => ({ landEurM2: null, newFlatEurM2: null })) };
        const parcelPrices = new Map(parcels.map(({ parcelId }, index) => [parcelId, answer.prices[plots.length + index].landEurM2]));
        return read({
            provider: answer.provider?.name, buildCostEurM2: answer.buildCostEurM2,
            plots: Object.fromEntries(plots.map((plot, index) => [plot.key, { cityShare: held.shapes[index].cityShare, ...answer.prices[index] }])),
            pieces: Object.fromEntries(pieces.map(({ key, parcels: under }) => [key, under.map(({ parcelId, areaM2 }) => ({ parcelId, areaM2, landEurM2: parcelPrices.get(parcelId) }))])),
            buildings: held.buildings,
        });
    }

    const amount = value => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null);
    const entries = value => (value && typeof value === 'object' ? Object.entries(value).slice(0, 5000) : []);
    const list = value => (Array.isArray(value) ? value.filter(item => item && typeof item === 'object').slice(0, 5000) : []);

    // An answer, or the same out of a saved game, which anyone could have written: numbers where numbers belong.
    function read(raw) {
        if (!raw || typeof raw !== 'object' || !raw.plots || typeof raw.plots !== 'object') return null;
        return {
            provider: typeof raw.provider === 'string' ? raw.provider.slice(0, 120) : null, buildCostEurM2: amount(raw.buildCostEurM2),
            plots: Object.fromEntries(entries(raw.plots).map(([key, plot]) => [key, { cityShare: Math.min(1, amount(plot?.cityShare) ?? 0), landEurM2: amount(plot?.landEurM2),
                newFlatEurM2: amount(plot?.newFlatEurM2), basis: BASES.has(plot?.basis) ? plot.basis : null }])),
            pieces: Object.fromEntries(entries(raw.pieces).map(([key, parcels]) => [key, list(parcels).filter(({ parcelId }) => Number.isInteger(parcelId))
                .map(({ parcelId, areaM2, landEurM2 }) => ({ parcelId, areaM2: amount(areaM2) ?? 0, landEurM2: amount(landEurM2) ?? 0 }))])),
            buildings: list(raw.buildings).filter(({ id, parcelId }) => Number.isInteger(id) && Number.isInteger(parcelId))
                .map(({ id, parcelId, valueEur }) => ({ id, parcelId, valueEur: amount(valueEur) ?? 0 })),
        };
    }

    // Left for the land per m² of new floor in a building of `floors` storeys: sales, less the developer's margin, less
    // building and soft costs, which grow with every storey.
    function residualPerFloorM2({ newFlatEurM2, buildCostEurM2, floors, margin }) {
        const k = HEIGHT_PREMIUM_PER_FLOOR, n = Math.max(1, floors || 1);
        const averageStorey = ((1 + k) ** n - 1) / (k * n);
        return SELLABLE_SHARE * newFlatEurM2 * (1 - margin) - (1 + SOFT_COST_SHARE) * buildCostEurM2 * averageStorey;
    }

    const nearStation = (geometry, stations, turf) => {
        const center = turf.centroid(turf.feature(geometry));
        return stations.some(([lat, lng]) => turf.distance(center, [lng, lat], { units: 'meters' }) <= STATION_REACH_M);
    };

    // The plan with money on it: every plot's city share, price today, price with the plan and development charge; every
    // street, park and square's cost and what is bought for it. `param(key)` is the game's setting, `stations` the
    // [lat, lng] of those with trains. What the city buys is paid without the premium its own line brings.
    function value(effects, land, param, stations, turf) {
        const factor = key => param(key) / 100;
        const premium = 1 + factor('stationPremium');
        const plots = effects.plots.map(plot => {
            const known = land.plots[plot.key];
            if (!known) return plot;
            const own = effects.buildings.filter(building => building.plotKey === plot.key);
            const floorAreaM2 = own.reduce((sum, building) => sum + (building.floorAreaM2 || 0), 0);
            const near = nearStation(plot.geometry, stations, turf);
            const lift = near ? premium : 1;
            const todayEur = known.landEurM2 === null ? null : known.landEurM2 * factor('landPrice') * plot.areaM2;
            const measured = own.length > 0 && own.every(building => building.floorAreaM2 !== null) && known.newFlatEurM2 !== null && land.buildCostEurM2 !== null;
            const builtEur = measured ? own.reduce((sum, building) => sum + building.floorAreaM2 * residualPerFloorM2({ newFlatEurM2: known.newFlatEurM2 * factor('flatPrice'),
                buildCostEurM2: land.buildCostEurM2 * factor('buildingCost'), floors: building.floors, margin: factor('developerMargin') }), 0) : null;
            return { ...plot, land: {
                cityShare: known.cityShare, basis: known.basis, nearStation: near,
                todayEur: todayEur === null ? null : Math.round(todayEur * lift),
                // The price today comes from land sold under today's rules; the right to build on it does not make it worth less.
                planEur: builtEur === null ? null : Math.round(Math.max(0, todayEur || 0, builtEur) * lift),
                chargeEur: Math.round(floorAreaM2 * STOREY_M * param('chargeEurM3')),
            } };
        });
        const values = new Map(land.buildings.map(building => [String(building.id), building]));
        const publicLand = effects.publicLand.map(piece => ({ ...piece,
            costEur: WORKS_EUR_M2[piece.kind] ? Math.round(piece.areaM2 * WORKS_EUR_M2[piece.kind] * (1 + SOFT_COST_SHARE) * factor('streetCost')) : null,
            purchases: purchasesUnder(piece, land.pieces[piece.key] || [], effects.cleared || [], values, factor('landPrice'), turf) }));
        return { ...effects, plots, publicLand };
    }

    // How much of a cleared building's footprint a piece takes. Shapes do not change, so each pair is measured once.
    const taken = new WeakMap();
    function shareTaken(piece, building, turf) {
        if (!taken.has(piece)) taken.set(piece, new Map());
        const known = taken.get(piece);
        if (!known.has(building.key)) {
            const sharedM2 = root.UgtPlan.overlapM2(building.geometry, piece.geometry, turf);
            known.set(building.key, sharedM2 > 1 ? Math.min(1, sharedM2 * (building.share || 1) / turf.area(turf.feature(building.geometry))) : 0);
        }
        return known.get(building.key);
    }

    // The private parcels under a street or park, and the private buildings cleared there by the share of the footprint it takes.
    function purchasesUnder(piece, parcels, cleared, values, landPrice, turf) {
        const bought = new Map(parcels.map(({ parcelId, areaM2, landEurM2 }) => [parcelId, { parcelId, landEur: Math.round(areaM2 * landEurM2 * landPrice), buildingsEur: 0 }]));
        for (const building of cleared) {
            const worth = values.get(building.key);
            const share = worth ? shareTaken(piece, building, turf) : 0;
            if (!share) continue;
            if (!bought.has(worth.parcelId)) bought.set(worth.parcelId, { parcelId: worth.parcelId, landEur: 0, buildingsEur: 0 });
            bought.get(worth.parcelId).buildingsEur += Math.round(worth.valueEur * share);
        }
        return [...bought.values()];
    }

    // What one cadastral parcel sells for, and what its owner is paid: the buildings too, without the city's own premium.
    function parcelPrices(parcel, param, stations, turf) {
        const landEur = (Number(parcel.market_value_eur) || 0) * param('landPrice') / 100;
        const near = Boolean(parcel.geometry) && nearStation(parcel.geometry, stations, turf);
        return { nearStation: near, landEur: Math.round(landEur), saleEur: Math.round(landEur * (near ? 1 + param('stationPremium') / 100 : 1)),
            expropriationEur: landEur > 0 ? Math.round(landEur + (Number(parcel.buildings_value_eur) || 0)) : 0 };
    }

    root.LandValues = Object.freeze({ STATION_REACH_M, WORKS_EUR_M2, load, read, value, residualPerFloorM2, parcelPrices });
})(globalThis);
