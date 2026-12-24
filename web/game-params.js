// Every price and rule of the budget game a player may change, in one list: the Play tab makes its sliders from it and a
// saved game keeps only what differs from it. A game played entirely at these defaults is a standard game, the only
// kind the leaderboard ranks. What a ride brings and the development charge start from the city's own figures
// (`budget` in its manifest). Pure UMD module.
(function initGameParams(root, factory) {
    const api = factory(root.__TRANSIT_CITY_CONFIG__?.budget);
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.__gameParams = api;
})(typeof window !== 'undefined' ? window : globalThis, function gameParamsFactory(CITY) {
    'use strict';

    const MILLION = 1_000_000;
    // unit: 'eur', 'percent' (a rate), 'factor' (percent of today's price), 'years', 'eurM3'.
    const LIST = [
        { group: 'budget', key: 'openingEur', unit: 'eur', value: 20 * MILLION, min: 0, max: 200 * MILLION, step: 5 * MILLION, en: 'Starting budget', hr: 'Početni proračun' },
        { group: 'budget', key: 'transferEur', unit: 'eur', value: 20 * MILLION, min: 0, max: 100 * MILLION, step: 5 * MILLION, en: 'City transfer per year', hr: 'Gradski prijenos godišnje' },
        { group: 'budget', key: 'loanRate', unit: 'percent', value: 4, min: 0, max: 10, step: 0.5, en: 'Loan interest', hr: 'Kamata na kredit' },
        { group: 'budget', key: 'loanYears', unit: 'years', value: 15, min: 5, max: 30, step: 5, en: 'Loan term', hr: 'Rok kredita' },
        { group: 'budget', key: 'debtLimitEur', unit: 'eur', value: 200 * MILLION, min: 0, max: 1000 * MILLION, step: 50 * MILLION, en: 'Debt limit', hr: 'Granica duga' },
        // One ride after discounts, passes and transfers, not the price on the ticket.
        { group: 'lines', key: 'fareEur', unit: 'eur', value: CITY?.fareEur, min: 0, max: 3, step: 0.1, en: 'Income per ride', hr: 'Prihod po vožnji' },
        { group: 'lines', key: 'runningCost', unit: 'factor', value: 100, min: 50, max: 200, step: 5, en: 'Running costs', hr: 'Troškovi pogona' },
        { group: 'lines', key: 'trackCost', unit: 'factor', value: 100, min: 50, max: 300, step: 5, en: 'Tracks and stations', hr: 'Pruge i stanice' },
        { group: 'lines', key: 'buildTime', unit: 'factor', value: 100, min: 0, max: 200, step: 10, en: 'Building time', hr: 'Trajanje gradnje' },
        { group: 'lines', key: 'trainCost', unit: 'factor', value: 100, min: 50, max: 200, step: 5, en: 'Trains', hr: 'Vozila' },
        { group: 'land', key: 'landPrice', unit: 'factor', value: 100, min: 25, max: 300, step: 5, en: 'Land prices', hr: 'Cijene zemljišta' },
        // Studies disagree: nothing measurable in Olsztyn, 1 to 27 % across 46 studies (docs/city-budget.md).
        { group: 'land', key: 'stationPremium', unit: 'percent', value: 5, min: 0, max: 25, step: 1, en: 'Land near a station', hr: 'Zemljište uz stanicu', plus: true },
        { group: 'land', key: 'flatPrice', unit: 'factor', value: 100, min: 50, max: 200, step: 5, en: 'Prices of new flats', hr: 'Cijene novih stanova' },
        { group: 'land', key: 'buildingCost', unit: 'factor', value: 100, min: 50, max: 200, step: 5, en: 'Building costs', hr: 'Cijena gradnje zgrada' },
        { group: 'land', key: 'developerMargin', unit: 'percent', value: 7, min: 0, max: 25, step: 1, en: "Developer's margin", hr: 'Marža investitora' },
        { group: 'land', key: 'chargeEurM3', unit: 'eurM3', value: CITY?.developmentChargeEurM3, min: 0, max: 150, step: 1, en: 'Development charge', hr: 'Komunalni doprinos' },
        { group: 'land', key: 'streetCost', unit: 'factor', value: 100, min: 25, max: 300, step: 5, en: 'Streets, parks and squares', hr: 'Ulice, parkovi i trgovi' },
    ].map(Object.freeze);
    const BY_KEY = new Map(LIST.map(param => [param.key, param]));

    function clamp(key, value) {
        const { min, max, step } = BY_KEY.get(key);
        const near = min + Math.round((Math.min(max, Math.max(min, value)) - min) / step) * step;
        return Math.min(max, Math.round(near * 1000) / 1000);
    }

    // What a saved game changed: known keys only, each inside its slider's range.
    function changed(raw) {
        const out = {};
        for (const { key, value } of LIST) {
            const given = raw?.[key];
            if (typeof given !== 'number' || !Number.isFinite(given)) continue;
            const kept = clamp(key, given);
            if (kept !== value) out[key] = kept;
        }
        return out;
    }

    const valueOf = (changes, key) => changes?.[key] ?? BY_KEY.get(key).value;

    return Object.freeze({ LIST: Object.freeze(LIST), GROUPS: Object.freeze(['budget', 'lines', 'land']), has: key => BY_KEY.has(key), clamp, changed, valueOf });
});
