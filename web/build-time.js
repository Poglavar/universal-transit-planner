// How long a section takes to build, from what is in it. Work on tracks and on stations goes on side by side, so a section
// takes as long as the longer of the two. Rates are fitted to finished projects: docs/city-budget.md lists them.
// Pure UMD module.
(function initBuildTime(root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.BuildTime = api;
})(typeof window !== 'undefined' ? window : globalThis, function buildTimeFactory() {
    'use strict';

    // Months before the first metre is done (permits, pipes and cables, machines, and testing at the end), then per km.
    const TRACK_MONTHS = Object.freeze({
        'at-grade': Object.freeze({ start: 12, perKm: 1.8 }),
        fill: Object.freeze({ start: 12, perKm: 2.5 }),
        cut: Object.freeze({ start: 12, perKm: 2.5 }),
        viaduct: Object.freeze({ start: 15, perKm: 3 }),
        tunnel: Object.freeze({ start: 24, perKm: 6 }),
    });
    const STATION_MONTHS = Object.freeze({ surface: 6, elevated: 18, cut: 18, covered: 36, tunnel: 48 });
    const DEPOT_MONTHS = 24;
    const TRANSFER_MONTHS = Object.freeze({ overground: 3, underground: 24 });
    const DAYS_PER_MONTH = 365 / 12;

    // `metres` by kind of structure, `stations` [{ kind, depot }], `transfers` ['underground' | 'overground'].
    function days({ metres = {}, stations = [], transfers = [] }) {
        const kinds = Object.entries(metres).filter(([, lengthM]) => lengthM > 0).map(([kind, lengthM]) => ({ ...(TRACK_MONTHS[kind] || TRACK_MONTHS['at-grade']), km: lengthM / 1000 }));
        const track = kinds.length ? Math.max(...kinds.map(({ start }) => start)) + kinds.reduce((sum, { perKm, km }) => sum + perKm * km, 0) : 0;
        const longest = Math.max(track, ...stations.map(({ kind, depot }) => Math.max(depot ? DEPOT_MONTHS : 0, STATION_MONTHS[kind] || STATION_MONTHS.surface)),
            ...transfers.map(type => TRANSFER_MONTHS[type] || TRANSFER_MONTHS.overground));
        return Math.round(longest * DAYS_PER_MONTH);
    }

    return Object.freeze({ TRACK_MONTHS, STATION_MONTHS, DEPOT_MONTHS, TRANSFER_MONTHS, days });
});
