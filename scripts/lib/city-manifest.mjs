const CAPABILITY_PROVIDER_PATHS = Object.freeze({
    routing: ['providers.routing'],
    terrain: ['providers.terrain'],
    terrainTiles: ['providers.terrain'],
    population: ['providers.population'],
    jobs: ['providers.jobs'],
    stationParcels: ['providers.stationParcels'],
    referenceTransit: ['providers.referenceTransit'],
    referenceRail: ['providers.referenceRail'],
    station3d: ['station3d.worldProfile'],
    persistence: ['providers.persistence'],
});

// The ridership models of web/demand-models.js.
const DEMAND_MODELS = Object.freeze(['four-step', 'reach']);

// What things cost in this city, for the budget game (docs/city-budget.md); true: one figure for each gauge.
const BUDGET_FIGURES = Object.freeze({
    fareEur: false, trainHourEur: false, placeKmEur: false, trackKmYearEur: true, stationYearEur: true, depotYearEur: true,
    trainEur: true, developmentChargeEurM3: false, expropriationDays: false,
});

export const CAPABILITY_KEYS = Object.freeze([
    ...Object.keys(CAPABILITY_PROVIDER_PATHS),
    'campaigns',
]);

function valueAtPath(value, path) {
    return path.split('.').reduce((current, key) => current?.[key], value);
}

function isPresent(value) {
    return Array.isArray(value) ? value.length > 0 : value != null && value !== '';
}

function isSafePackScript(value) {
    return typeof value === 'string'
        && /^(?:[a-z0-9][a-z0-9._-]*\/)*[a-z0-9][a-z0-9._-]*\.js$/i.test(value)
        && !value.split('/').includes('..');
}

function isSafeRelativePath(value) {
    return typeof value === 'string'
        && value.length > 0
        && !value.startsWith('/')
        && !value.split('/').includes('..')
        && /^[a-z0-9][a-z0-9._/-]*$/i.test(value);
}

// A viewer's address on the deployed host: a path from the site root, which
// cannot name another host or climb out of it.
export function isSiteRootPath(value) {
    return typeof value === 'string'
        && /^\/[a-z0-9._/-]*$/i.test(value)
        && !value.startsWith('//')
        && !value.split('/').includes('..');
}

export function isLocalDevelopmentUrl(value) {
    return typeof value === 'string'
        && /^http:\/\/(?:localhost|127\.0\.0\.1)(?::[0-9]+)?(?:\/[a-z0-9._/-]*)?$/i.test(value)
        && !value.split('/').includes('..');
}

export function isPlainQuery(value) {
    return typeof value === 'string'
        && /^[a-z0-9._~-]+=[a-z0-9._~-]*(?:&[a-z0-9._~-]+=[a-z0-9._~-]*)*$/i.test(value);
}

export function validateCityManifest(city, expectedId = null) {
    const errors = [];
    const add = message => errors.push(message);

    if (!city || typeof city !== 'object' || Array.isArray(city)) {
        return ['manifest must be a JSON object'];
    }

    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(city.id || '')) add('id must be kebab-case');
    if (expectedId && city.id !== expectedId) add(`id ${city.id} does not match ${expectedId}`);
    if (typeof city.name !== 'string' || !city.name.trim()) add('name must be a non-empty string');
    if (!Array.isArray(city.center) || city.center.length !== 2
        || !Number.isFinite(city.center[0]) || city.center[0] < -90 || city.center[0] > 90
        || !Number.isFinite(city.center[1]) || city.center[1] < -180 || city.center[1] > 180) {
        add('center must be [latitude, longitude]');
    }
    if (!Number.isFinite(city.zoom) || city.zoom < 0 || city.zoom > 24) add('zoom must be between 0 and 24');

    const bounds = city.bounds || {};
    if (![bounds.west, bounds.south, bounds.east, bounds.north].every(Number.isFinite)) {
        add('bounds must contain finite west, south, east and north values');
    } else {
        if (bounds.west >= bounds.east) add('bounds.west must be less than bounds.east');
        if (bounds.south >= bounds.north) add('bounds.south must be less than bounds.north');
    }

    for (const key of ['locale', 'timezone', 'currency', 'dataRevision']) {
        if (typeof city[key] !== 'string' || !city[key].trim()) add(`${key} must be a non-empty string`);
    }
    if (!['metric', 'imperial'].includes(city.units)) add('units must be metric or imperial');
    if (!city.providers || typeof city.providers !== 'object') add('providers must be an object');
    if (!isPresent(city.providers?.basemap?.url)) add('providers.basemap.url is required');
    if (city.demand !== undefined) {
        const { model, today } = city.demand || {};
        if (!DEMAND_MODELS.includes(model)) add(`demand.model must be one of ${DEMAND_MODELS.join(', ')}`);
        if (model === 'four-step' && !today) add('demand.model four-step needs demand.today');
        if (today) {
            const shares = ['car', 'transit', 'bike', 'walk'].map(mode => today.shares?.[mode]);
            if (!shares.every(share => share > 0) || Math.abs(shares.reduce((sum, share) => sum + share, 0) - 1) > 0.001) add('demand.today.shares must be above 0 for car, transit, bike and walk, and add up to 1');
            if (!(today.boardingsPerYear > 0)) add('demand.today.boardingsPerYear must be above 0');
            if (!(today.boardingsPerTrip >= 1)) add('demand.today.boardingsPerTrip must be at least 1');
        }
    }
    for (const [key, perGauge] of Object.entries(BUDGET_FIGURES)) {
        const figures = perGauge ? ['g1000', 'g1435', 'monorail'].map(gauge => city.budget?.[key]?.[gauge]) : [city.budget?.[key]];
        if (!figures.every(figure => Number.isFinite(figure) && figure >= 0)) add(`budget.${key} must be 0 or more${perGauge ? ' for g1000, g1435 and monorail' : ''}`);
    }
    if (!Array.isArray(city.attributions)) {
        add('attributions must be an array');
    } else {
        city.attributions.forEach((attribution, index) => {
            if (!attribution || typeof attribution !== 'object' || Array.isArray(attribution)) {
                add(`attributions[${index}] must be an object`);
                return;
            }
            if (typeof attribution.name !== 'string' || !attribution.name.trim()) {
                add(`attributions[${index}].name must be a non-empty string`);
            }
            for (const field of ['url', 'license', 'licenseUrl']) {
                if (attribution[field] !== undefined
                    && (typeof attribution[field] !== 'string' || !attribution[field].trim())) {
                    add(`attributions[${index}].${field} must be a non-empty string when present`);
                }
            }
        });
    }
    if (city.cityPack !== undefined) {
        if (!city.cityPack || typeof city.cityPack !== 'object' || Array.isArray(city.cityPack)) {
            add('cityPack must be an object');
        } else {
            for (const phase of ['prePlanner', 'simulation']) {
                const scripts = city.cityPack[phase];
                if (scripts === undefined) continue;
                if (!Array.isArray(scripts) || !scripts.every(isSafePackScript)) {
                    add(`cityPack.${phase} must contain safe relative JavaScript paths`);
                }
            }
            if (city.cityPack.publicAssets !== undefined) {
                if (!Array.isArray(city.cityPack.publicAssets)) {
                    add('cityPack.publicAssets must be an array');
                } else {
                    city.cityPack.publicAssets.forEach((asset, index) => {
                        if (!asset || typeof asset !== 'object' || Array.isArray(asset)
                            || !isSafeRelativePath(asset.source)
                            || !isSafeRelativePath(asset.target)) {
                            add(`cityPack.publicAssets[${index}] must contain safe source and target paths`);
                        }
                    });
                }
            }
            for (const phase of Object.keys(city.cityPack)) {
                if (!['prePlanner', 'simulation', 'publicAssets'].includes(phase)) {
                    add(`cityPack.${phase} is not a supported loading phase`);
                }
            }
        }
    }
    if (city.objectBrowser !== undefined) {
        if (!city.objectBrowser || typeof city.objectBrowser !== 'object'
            || !isSafeRelativePath(city.objectBrowser.path)) {
            add('objectBrowser.path must be a safe relative path');
        }
    }
    // The country picks default providers where the city names none (ISO 3166-1 alpha-2).
    if (city.country !== undefined && !/^[A-Z]{2}$/.test(city.country)) {
        add('country must be a two-letter ISO 3166-1 code such as HR');
    }
    for (const key of ['ugtUrl', 'ugtApiUrl', 'landPricesUrl']) {
        if (city.providers?.[key] !== undefined && URL.parse(city.providers[key])?.protocol !== 'https:') {
            add(`providers.${key} must be an HTTPS URL`);
        }
    }
    if (city.providers?.account !== undefined) {
        for (const key of ['statusUrl', 'pageUrl']) {
            if (URL.parse(city.providers.account?.[key])?.protocol !== 'https:') add(`providers.account.${key} must be an HTTPS URL`);
        }
    }
    // 3D viewers by id from config/proposal-viewers.json, best first; whether each id exists
    // is checked against that catalog when the build resolves the list (proposal-viewers.mjs).
    if (city.providers?.proposalViewers !== undefined) {
        const listed = city.providers.proposalViewers;
        if (!Array.isArray(listed) || !listed.every(id => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id))) {
            add('providers.proposalViewers must be a list of viewer ids');
        } else if (new Set(listed).size !== listed.length) {
            add('providers.proposalViewers lists a viewer twice');
        }
    }
    if (city.station3d?.loadingScreen !== undefined) {
        const loadingScreen = city.station3d.loadingScreen;
        if (!loadingScreen || typeof loadingScreen !== 'object' || Array.isArray(loadingScreen)) {
            add('station3d.loadingScreen must be an object');
        } else {
            if (!isSafeRelativePath(loadingScreen.logoUrl)) {
                add('station3d.loadingScreen.logoUrl must be a safe relative path');
            }
            for (const field of ['logoAlt', 'background', 'foreground', 'accent']) {
                if (loadingScreen[field] !== undefined && typeof loadingScreen[field] !== 'string') {
                    add(`station3d.loadingScreen.${field} must be a string when present`);
                }
            }
        }
    }
    // Planned buildings are requested below the planner API base, so the endpoint is a
    // relative path there, never another origin.
    if (city.station3d?.worldProfile?.plannedBuildings !== undefined) {
        const plannedBuildings = city.station3d.worldProfile.plannedBuildings;
        if (!plannedBuildings || typeof plannedBuildings !== 'object' || Array.isArray(plannedBuildings)) {
            add('station3d.worldProfile.plannedBuildings must be an object');
        } else {
            if (!isSafeRelativePath(plannedBuildings.endpoint)) {
                add('station3d.worldProfile.plannedBuildings.endpoint must be a safe relative path');
            }
            if (plannedBuildings.radiusM !== undefined
                && !(typeof plannedBuildings.radiusM === 'number'
                    && Number.isFinite(plannedBuildings.radiusM) && plannedBuildings.radiusM > 0)) {
                add('station3d.worldProfile.plannedBuildings.radiusM must be a positive number when present');
            }
        }
    }
    // A building's floor plans, asked for below the planner API base when the walker
    // enters it: each endpoint names the one id it is asked for by.
    if (city.station3d?.worldProfile?.buildingInteriors !== undefined) {
        const interiors = city.station3d.worldProfile.buildingInteriors;
        if (!interiors || typeof interiors !== 'object' || Array.isArray(interiors)) {
            add('station3d.worldProfile.buildingInteriors must be an object');
        } else {
            for (const [field, token] of [['endpoint', '{objectId}'], ['buildingEndpoint', '{buildingId}']]) {
                const value = interiors[field];
                if (field === 'buildingEndpoint' && value === undefined) continue;
                if (typeof value !== 'string' || value.split(token).length !== 2
                    || !isSafeRelativePath(value.replace(token, 'id'))) {
                    add(`station3d.worldProfile.buildingInteriors.${field} must be a safe relative path naming ${token} once`);
                }
            }
        }
    }
    // The city's radio station: a live https stream the walk plays when the player turns it on.
    if (city.station3d?.worldProfile?.radio !== undefined) {
        const radio = city.station3d.worldProfile.radio;
        if (!radio || typeof radio !== 'object' || Array.isArray(radio)) {
            add('station3d.worldProfile.radio must be an object');
        } else {
            let url = null;
            try { url = new URL(radio.url); } catch { url = null; }
            if (url?.protocol !== 'https:') add('station3d.worldProfile.radio.url must be an https URL');
            if (typeof radio.name !== 'string' || !radio.name.trim()) {
                add('station3d.worldProfile.radio.name must be a non-empty string');
            }
        }
    }

    if (!city.features || typeof city.features !== 'object') {
        add('features must be an object');
    } else {
        for (const capability of CAPABILITY_KEYS) {
            if (typeof city.features[capability] !== 'boolean') {
                add(`features.${capability} must be boolean`);
            }
        }
        if (city.features.campaigns !== false) add('features.campaigns must be false');
        for (const [capability, paths] of Object.entries(CAPABILITY_PROVIDER_PATHS)) {
            if (city.features[capability] === true && !paths.some(path => isPresent(valueAtPath(city, path)))) {
                add(`features.${capability} requires one of: ${paths.join(', ')}`);
            }
        }
        if (city.features.terrainTiles === true && city.features.terrain !== true) {
            add('features.terrainTiles requires features.terrain');
        }
        if (city.features.terrain === true) {
            const operations = city.providerOperations?.terrain;
            for (const operation of ['metadata', 'coverage', 'point', 'profile', 'grid']) {
                if (operations?.[operation] !== true) {
                    add(`features.terrain requires providerOperations.terrain.${operation}`);
                }
            }
            const reference = city.terrainReference;
            for (const field of ['horizontalCrs', 'verticalReference', 'unit', 'revision']) {
                if (typeof reference?.[field] !== 'string' || !reference[field].trim()) {
                    add(`features.terrain requires terrainReference.${field}`);
                }
            }
            if (!['terrain', 'surface'].includes(reference?.surfaceType)) {
                add('features.terrain requires terrainReference.surfaceType terrain or surface');
            }
        }
        if (city.features.terrainTiles === true
            && city.providerOperations?.terrain?.tiles !== true) {
            add('features.terrainTiles requires providerOperations.terrain.tiles');
        }
    }

    return errors;
}

export function assertValidCityManifest(city, expectedId = null) {
    const errors = validateCityManifest(city, expectedId);
    if (errors.length) {
        throw new Error(`Invalid city manifest:\n- ${errors.join('\n- ')}`);
    }
    return city;
}
