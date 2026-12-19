// Geometry for the 60 × 40 network preview shared by the leaderboard and city map.
// Paths contain only projected numbers, never author-provided text or markup.
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.NetworkThumbnail = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
    const valid = p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])
        && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180;

    function paths(data) {
        const tracks = Array.isArray(data?.tracks) ? data.tracks : [];
        const stations = Array.isArray(data?.stations) ? data.stations : [];
        let north = -Infinity, south = Infinity, east = -Infinity, west = Infinity;
        function include(point) {
            if (!valid(point)) return;
            north = Math.max(north, point[0]);
            south = Math.min(south, point[0]);
            west = Math.min(west, point[1]);
            east = Math.max(east, point[1]);
        }
        for (const track of tracks) {
            if (Array.isArray(track?.latlngs)) track.latlngs.forEach(include);
        }
        for (const station of stations) include(station?.latlng);
        if (!Number.isFinite(north)) return null;

        // Fit the whole network with a three-pixel margin. North is up.
        const scale = 1 / (Math.max((east - west) / 54, (north - south) / 34) || 1);
        const midLat = (north + south) / 2, midLon = (east + west) / 2;
        const project = ([lat, lon]) => (30 + (lon - midLon) * scale).toFixed(1)
            + ',' + (20 - (lat - midLat) * scale).toFixed(1);
        const d = { surface: '', tunnel: '', stops: '' };
        for (const track of tracks) {
            if (!Array.isArray(track?.latlngs)) continue;
            let previous = null, run = null;
            for (const [i, point] of track.latlngs.entries()) {
                if (!valid(point)) {
                    previous = run = null;
                    continue;
                }
                const xy = project(point);
                if (previous && xy !== previous) {
                    const kind = track.levels?.[i - 1] < 0 || track.levels?.[i] < 0 ? 'tunnel' : 'surface';
                    if (run !== kind) d[kind] += 'M' + previous;
                    d[kind] += 'L' + xy;
                    run = kind;
                }
                previous = xy;
            }
        }
        // Round end caps turn zero-length segments into station dots.
        for (const station of stations) {
            if (valid(station?.latlng)) d.stops += 'M' + project(station.latlng) + 'h0';
        }
        return d.surface || d.tunnel || d.stops ? d : null;
    }
    return { paths };
});
