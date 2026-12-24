// The game inside a saved project, `project_data.game`: the budget's own record (city-finance.js), the UGT plans with
// the prices they were played at, and the day everything on the map was built. It is also what the replay reads:
// the result over time, never an edit that was undone. Pure UMD module.
(function initGameSave(root, factory) {
    const api = factory(typeof require === 'function' ? require('./city-finance.js') : root.__cityFinance);
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.__gameSave = api;
})(typeof window !== 'undefined' ? window : globalThis, function gameSaveFactory(FINANCE) {
    'use strict';

    const MAX_PLANS = 20;
    const amount = value => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0);
    const list = value => (Array.isArray(value) ? value : []);
    // null is something drawn that is only planned. Work on the rest started on day `from` and it opens on `day`, which may
    // still be to come. Games saved by planner 1.10 know only the day, when things were built at once.
    const built = item => (item === null ? null : { paidEur: amount(item?.paidEur), day: amount(item?.day), from: Math.min(amount(item?.day), item?.from === undefined ? Infinity : amount(item.from)) });

    // The game of a saved project, or null. city-finance.js and land-values.js check their own parts when they load them.
    // Planner 1.9.0 saved a budget without days under `finance`.
    function read(projectData, cidOf) {
        const { game, finance } = projectData || {};
        if (game && typeof game === 'object') {
            const things = game.built || {};
            const seen = new Set();
            return { ...game,
                built: { tracks: list(things.tracks).map(built), stations: list(things.stations).map(built), transferLinks: list(things.transferLinks).map(built),
                    trains: list(things.trains).map(fleet => ({ paidEur: amount(fleet?.paidEur), days: list(fleet?.days).slice(0, 1000).map(amount), ordered: Math.min(100, Math.floor(amount(fleet?.ordered))) })) },
                plans: list(game.plans).slice(0, MAX_PLANS).map(plan => ({ cid: cidOf(plan?.cid), startDay: amount(plan?.startDay), land: plan?.land ?? null }))
                    .filter(({ cid }) => cid && !seen.has(cid) && seen.add(cid)) };
        }
        if (!finance || typeof finance !== 'object') return null;
        const paid = kind => list(finance.builtPaid?.[kind]).map(paidEur => built({ paidEur }));
        return { ...finance, plans: [], built: { tracks: paid('tracks'), stations: paid('stations'), transferLinks: paid('transferLinks'),
            trains: list(finance.builtPaid?.trains).map(paidEur => ({ paidEur: amount(paidEur), days: [], ordered: 0 })) } };
    }

    // The balance and whom the lines reached at the end of a day. `state` is the budget's own (getState or serialize).
    function figuresAt(state, day) {
        const months = state.months.slice(0, FINANCE.monthOf(day));
        const cashEur = state.entries.reduce((sum, entry) => (entry.day <= day ? sum + entry.eur : sum), state.openingEur)
            + months.reduce((sum, [fares, transfer, running, debt]) => sum + fares + transfer - running - debt, 0);
        const [, , , , residents, jobs, ridersPerDay] = months.at(-1) || [];
        return { cashEur, residents: residents || 0, jobs: jobs || 0, ridersPerDay: ridersPerDay || 0 };
    }

    // What happened, for the timeline's marks: sales, purchases, loans and changed settings, newest last.
    const TOLD = new Set(['parcel', 'plot', 'expropriation', 'loan', 'param']);
    const events = state => state.entries.filter(entry => TOLD.has(entry.type));

    return Object.freeze({ MAX_PLANS, read, figuresAt, events });
});
