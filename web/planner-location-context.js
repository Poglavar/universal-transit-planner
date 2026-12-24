// Pure planner-location policy: geometry and coordinates are authoritative;
// `loc` is accepted only as an incoming one-time view hint and never persisted.
(function exposePlannerLocationContext(root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.__plannerLocationContext = api;
}(typeof window !== 'undefined' ? window : globalThis, function buildPlannerLocationContext() {
    const MAP_VIEW_PARAMS = Object.freeze(['lat', 'lon', 'zoom', 'view', 'bearing', 'tilt']);

    function knownLocationId(value, registry) {
        const id = String(value || '').trim().toLowerCase();
        return registry?.isKnown?.(id) ? id : null;
    }

    function locationFromCoordinates(search, registry) {
        try {
            const params = new URLSearchParams(search || '');
            const lat = Number.parseFloat(params.get('lat'));
            const lon = Number.parseFloat(params.get('lon'));
            if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
            return registry?.detectByLatLng?.(lat, lon) || null;
        } catch (_error) {
            return null;
        }
    }

    // The exact map view a link asks for (lat, lon and zoom), or null. lat and lon
    // without zoom only say where to start: a loaded project is then shown whole. A link
    // to the 3D view (view=3d) also holds its look: which way it faces and how far from
    // straight down, in degrees.
    function mapViewFromUrl(search) {
        const params = new URLSearchParams(search || '');
        const [lat, lon, zoom, , bearing, tilt] = MAP_VIEW_PARAMS.map(name => Number.parseFloat(params.get(name)));
        if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && zoom >= 0)) return null;
        return { lat, lon, zoom, ...(params.get('view') === '3d' ? { look: { bearing, tilt } } : {}) };
    }

    function setMapView(url, { lat, lon, zoom, look = null }) {
        url.searchParams.set('lat', lat.toFixed(6));
        url.searchParams.set('lon', lon.toFixed(6));
        url.searchParams.set('zoom', String(Number(zoom.toFixed(2))));
        const inLook = { view: look && '3d', bearing: look?.bearing.toFixed(0), tilt: look?.tilt.toFixed(0) };
        for (const [name, value] of Object.entries(inLook)) {
            if (value) url.searchParams.set(name, value);
            else url.searchParams.delete(name);
        }
    }

    function initialLocationId(search, registry, fallback = null) {
        const coordinateLocation = locationFromCoordinates(search, registry);
        if (coordinateLocation) return coordinateLocation;
        try {
            const params = new URLSearchParams(search || '');
            return knownLocationId(params.get('loc'), registry)
                || knownLocationId(fallback, registry)
                || null;
        } catch (_error) {
            return knownLocationId(fallback, registry);
        }
    }

    function geometryLocationId(tracks, registry) {
        if (!registry?.detectByPoints) return null;
        const points = [];
        for (const track of tracks || []) {
            for (const point of track?.latlngs || []) points.push(point);
        }
        return points.length > 0 ? registry.detectByPoints(points) : null;
    }

    function projectLocationId({
        tracks,
        storedLocationId,
        currentLocationId,
        registry,
        fallback = null,
    } = {}) {
        return geometryLocationId(tracks, registry)
            || knownLocationId(storedLocationId, registry)
            || knownLocationId(currentLocationId, registry)
            || knownLocationId(fallback, registry)
            || null;
    }

    function locationCenter(registry, locationId) {
        const id = knownLocationId(locationId, registry);
        const bbox = id && registry?.REGISTRY?.[id]?.bbox;
        if (!Array.isArray(bbox) || bbox.length !== 4) return null;
        const [west, south, east, north] = bbox.map(Number);
        if (![west, south, east, north].every(Number.isFinite)) return null;
        return { lat: (south + north) / 2, lon: (west + east) / 2 };
    }

    function withoutLegacyLocation(currentUrl) {
        const url = new URL(currentUrl);
        url.searchParams.delete('loc');
        return url.toString();
    }

    return {
        MAP_VIEW_PARAMS,
        geometryLocationId,
        initialLocationId,
        locationCenter,
        locationFromCoordinates,
        mapViewFromUrl,
        projectLocationId,
        setMapView,
        withoutLegacyLocation,
    };
}));
