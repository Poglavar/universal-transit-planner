// Pure: one place looked at in two maps. The flat map (Leaflet) counts its view from the middle of
// the page and in zoom levels; a 3D viewer from the middle of the part no panel covers, and in
// metres of ground per pixel. Pixels are the page's; insets are how many of them panels cover, by side.
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.MapCamera = api;
}(typeof window !== 'undefined' ? window : globalThis, function () {
    'use strict';

    const TILE_PX = 256;
    // Web Mercator: metres per pixel at the equator, zoom 0.
    const EQUATOR_M_PER_PX = 156543.03392804097;
    const radians = degrees => degrees * Math.PI / 180;

    const scaleOfZoom = (zoom, lat) => EQUATOR_M_PER_PX * Math.cos(radians(lat)) / 2 ** zoom;
    const zoomOfScale = (metresPerPixel, lat) => Math.log2(EQUATOR_M_PER_PX * Math.cos(radians(lat)) / metresPerPixel);

    // The place this many pixels right of and below another on a north-up map.
    function shifted({ lat, lon }, zoom, right, down) {
        const worldPx = TILE_PX * 2 ** zoom;
        const y = Math.log(Math.tan(Math.PI / 4 + radians(lat) / 2)) - down * 2 * Math.PI / worldPx;
        return { lat: (2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180 / Math.PI, lon: lon + right * 360 / worldPx };
    }

    // From the middle of the page to the middle of what is not covered.
    const offCentre = ({ left = 0, top = 0, right = 0, bottom = 0 }) => [(left - right) / 2, (top - bottom) / 2];

    function toViewer({ lat, lon, zoom }, insets) {
        const place = shifted({ lat, lon }, zoom, ...offCentre(insets));
        return { ...place, metresPerPixel: scaleOfZoom(zoom, place.lat) };
    }

    function toMap({ lat, lon, metresPerPixel }, insets) {
        const zoom = zoomOfScale(metresPerPixel, lat);
        const [right, down] = offCentre(insets);
        return { ...shifted({ lat, lon }, zoom, -right, -down), zoom };
    }

    return { scaleOfZoom, toMap, toViewer, zoomOfScale };
}));
