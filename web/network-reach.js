// Share station boundaries between building totals and one merged parcel footprint.
(function (root) {
    'use strict';
    function matches(coverage, stations, minutes) {
        return !!coverage && coverage.minutes === minutes && coverage.boundaries.length === stations.length
            && stations.every((station, i) => station.catchmentPolygon === coverage.boundaries[i]
                && station.walkMinutes === minutes);
    }

    async function calculate(stations, minutes, fetchStats) {
        const boundaries = stations.map(s => s.catchmentPolygon);
        const snapshot = { minutes, boundaries };
        if (!stations.length || !minutes) return { ...snapshot, empty: true };
        if (stations.some(s => s.walkMinutes !== minutes || !s.catchmentPolygon)) return snapshot;
        snapshot.complete = true;
        try {
            // The server groups by building ID before summing the estimates.
            return { ...snapshot, ...await fetchStats(boundaries) };
        } catch {
            // Never replace a failed query with the sum of overlapping station counts.
            return snapshot;
        }
    }

    // Only build the land boundary when Doseg is opened. Do not fetch a partial
    // summary for a project that is still loading some of its walking areas.
    const unions = new WeakMap();
    function boundary(coverage, turf) {
        if (!coverage?.complete) return null;
        if (!unions.has(coverage)) {
            const all = coverage.boundaries;
            const shape = all.length === 1 ? all[0] :
                turf.union(turf.featureCollection(all.map(g => turf.feature(g))))?.geometry;
            unions.set(coverage, shape || null);
        }
        return unions.get(coverage);
    }

    // Round-tripping the time control must restore the saved walking polygon.
    // Once a stop moves, only the new position's walking area can be used.
    const saved = new WeakMap();
    function remember(station, minutes, data) {
        if (data?.catchmentPolygon) saved.set(station, { position: [...station.latlng], minutes, data });
    }
    function original(station, minutes) {
        const hit = saved.get(station);
        if (!hit || hit.minutes !== minutes || hit.position.some((v,i) => v !== station.latlng[i])) return null;
        return { catchmentPolygon: hit.data.catchmentPolygon,
            catchmentPopulation: hit.data.population, catchmentJobs: hit.data.jobs };
    }
    root.__networkReach = { calculate, matches, boundary, remember, original };
}(globalThis));
