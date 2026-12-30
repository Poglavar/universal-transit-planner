// Product adapter for the independently packaged Station3D engine. City data
// is injected by the selected manifest; world rules remain inside Station3D.
(function initPlannerStation3D(root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (!root || !root.document) return;
    root.__transitPlannerStation3DConfig = api;
    root.__station3DAssetConfig = Object.freeze({
        // Beside the page's own files: a deployment may keep them in a folder of their own (<base>).
        rootUrl: new URL('vendor/station3d/', root.document.baseURI).href,
    });
    root.__transitPlannerStation3DReady = api.install(root);
}(typeof window === 'undefined' ? null : window, function createPlannerStation3DAdapter() {
    'use strict';

    const DEFAULT_WORLD_PROFILE = Object.freeze({
        id: 'default',
        buildings: 'overture',
        farBuildings: true,
        decorEnabled: false,
        apiDecor: true,
        passengers: false,
        water: true,
        bakedTiles: Object.freeze({
            manifestUrl: 'station3d/baked-city/manifest.json',
            zoom: 16,
            radius: 2,
            keepRadius: 3,
        }),
        terrain: Object.freeze({
            surfaceStyle: 'grass',
            source: 'copernicus-glo30',
        }),
    });

    function createConfiguration(runtimeConfig = {}) {
        if (!runtimeConfig.apiBaseUrl) {
            throw new Error('Station3D requires the planner API base URL');
        }
        const city = runtimeConfig.city || {};
        const worldProfile = city.station3d?.worldProfile || DEFAULT_WORLD_PROFILE;
        const loadingScreen = city.station3d?.loadingScreen;
        return Object.freeze({
            world: Object.freeze({
                id: `transit-planner-${city.id || 'default'}`,
                apiBaseUrl: runtimeConfig.apiBaseUrl,
                bounds: city.bounds || null,
                attributions: Object.freeze(city.attributions || []),
                worldProfile,
                // Who names the photo ride's 3D tileset; null leaves it to Station3D's own Cesium ion token.
                realityMeshEndpoint: city.station3d?.realityMeshEndpoint || null,
            }),
            host: Object.freeze({
                name: city.name ? `${city.name} Transit Planner` : 'Universal Transit Planner',
                loadingScreen: loadingScreen && typeof loadingScreen === 'object'
                    ? Object.freeze({ ...loadingScreen })
                    : null,
                devOverlays: true,
                campaigns: false,
            }),
        });
    }

    function configure(station3D, runtimeConfig, onExit = null) {
        if (!station3D || typeof station3D.configureWorld !== 'function'
            || typeof station3D.configureHost !== 'function') {
            throw new Error('Installed Station3D package does not expose configuration APIs');
        }
        const configuration = createConfiguration(runtimeConfig);
        station3D.configureWorld(configuration.world);
        station3D.configureHost(onExit ? { ...configuration.host, onExit } : configuration.host);
        return station3D;
    }

    function waitForPackageLoader(root) {
        if (root.__station3DReady) return Promise.resolve(root.__station3DReady);
        return new Promise((resolve) => {
            root.addEventListener('station3d:loader-ready', () => {
                resolve(root.__station3DReady);
            }, { once: true });
        }).then(ready => ready);
    }

    async function install(root) {
        const station3D = await waitForPackageLoader(root);
        const onExit = root.__station3dDeepLink?.station3DExit(root, () => station3D.close());
        return configure(station3D, root.__TRANSIT_RUNTIME_CONFIG__ || {}, onExit);
    }

    return Object.freeze({ DEFAULT_WORLD_PROFILE, createConfiguration, configure, install });
}));
