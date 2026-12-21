// An explicit copy carries a price snapshot in the URL fragment. It is not
// sent in HTTP requests and opening it must never change localStorage.
(function (root) {
    'use strict';
    const objectKey = /^(?:[1-9]\d*\|(?:at-grade|(?:station|fill|cut|tunnel|viaduct)\|\d+)|transfer\|[1-9]\d*)$/;

    function snapshot({ rates, overrides }, defaults) {
        const params = new URLSearchParams({ prices: '1' });
        for (const [name, value] of Object.entries(defaults)) {
            if (rates[name] !== value) params.set(name, rates[name]);
        }
        for (const [key, value] of Object.entries(overrides)) params.set(key, value);
        return '#' + params.toString();
    }

    // Runtime IDs can have gaps after deletions. Saved projects are rebuilt
    // in array order with new IDs, so encode their one-based positions.
    function encode(entries, tracks, links, rates, defaults) {
        const shared = {};
        for (const { objects, overrides } of entries) {
            for (const { key, shareKey } of objects) {
                if (!Object.hasOwn(overrides, key)) continue;
                const parts = (shareKey || key).split('|');
                const transfer = parts[0] === 'transfer';
                const slot = transfer ? 1 : 0;
                const index = (transfer ? links : tracks).findIndex(item => String(item.id) === parts[slot]);
                if (index < 0) continue;
                parts[slot] = index + 1;
                shared[parts.join('|')] = overrides[key];
            }
        }
        return snapshot({ rates, overrides: shared }, defaults);
    }

    function decode(hash, defaults) {
        const params = new URLSearchParams(hash.replace(/^#/, ''));
        if (params.get('prices') !== '1') return null;
        const rates = { ...defaults };
        const overrides = {};
        for (const [key, raw] of params) {
            if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) continue;
            const value = Number(raw);
            if (value > Number.MAX_SAFE_INTEGER) continue;
            if (Object.hasOwn(defaults, key)) rates[key] = key.endsWith('Multiplier') ? value : Math.round(value);
            else if (objectKey.test(key) && Number.isSafeInteger(value)) overrides[key] = value;
        }
        return { rates, overrides };
    }

    root.__structureLink = { encode, decode, snapshot };
}(globalThis));
