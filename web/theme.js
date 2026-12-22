// Theme controller for Universal Transit Planner (transit.html & leaderboard.html).
// Defaults to automatic OS preference (prefers-color-scheme) with optional
// manual override ('light' | 'dark') persisted in localStorage. Visual styles
// live exclusively in external stylesheets (theme.css).
(function initUtpTheme(root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.__utpTheme = api;
})(typeof window !== 'undefined' ? window : globalThis, function utpThemeFactory(root) {
    'use strict';

    const STORAGE_KEY = 'utp-theme';
    const VALID = new Set(['auto', 'light', 'dark']);
    const media = typeof root.matchMedia === 'function'
        ? root.matchMedia('(prefers-color-scheme: dark)')
        : null;

    function normalize(value) {
        const key = String(value || '').trim().toLowerCase();
        return VALID.has(key) ? key : 'auto';
    }

    function getPreference() {
        try {
            return normalize(root.localStorage?.getItem(STORAGE_KEY));
        } catch {
            return 'auto';
        }
    }

    function resolvedTheme(preference = getPreference()) {
        const pref = normalize(preference);
        if (pref === 'dark' || pref === 'light') return pref;
        return media?.matches ? 'dark' : 'light';
    }

    function apply(preference = getPreference(), { notify = true } = {}) {
        const pref = normalize(preference);
        const resolved = resolvedTheme(pref);
        const docEl = root.document?.documentElement;
        if (docEl) {
            if (pref === 'auto') docEl.removeAttribute('data-theme');
            else docEl.dataset.theme = pref;
            docEl.dataset.resolvedTheme = resolved;
        }
        syncControls(pref);
        if (notify && typeof root.dispatchEvent === 'function' && typeof root.CustomEvent === 'function') {
            root.dispatchEvent(new root.CustomEvent('utp:themechange', {
                detail: { preference: pref, resolved },
            }));
        }
        return { preference: pref, resolved };
    }

    function setPreference(value) {
        const pref = normalize(value);
        try {
            if (pref === 'auto') root.localStorage?.removeItem(STORAGE_KEY);
            else root.localStorage?.setItem(STORAGE_KEY, pref);
        } catch {
            // Session theme still applies when storage is blocked.
        }
        return apply(pref, { notify: true });
    }

    function syncControls(preference = getPreference()) {
        const doc = root.document;
        if (!doc) return;
        for (const button of doc.querySelectorAll('[data-theme-choice]')) {
            const active = normalize(button.dataset.themeChoice) === preference;
            button.classList.toggle('active', active);
            button.setAttribute('aria-pressed', String(active));
        }
    }

    // Apply immediately before first paint to prevent a light/dark flash.
    apply(getPreference(), { notify: false });

    if (media && typeof media.addEventListener === 'function') {
        media.addEventListener('change', () => {
            if (getPreference() === 'auto') apply('auto', { notify: true });
        });
    }

    if (typeof root.addEventListener === 'function') {
        root.addEventListener('storage', (event) => {
            if (event.key === STORAGE_KEY) apply(getPreference(), { notify: true });
        });
    }

    return Object.freeze({
        STORAGE_KEY,
        getPreference,
        setPreference,
        resolvedTheme,
        apply,
        syncControls,
    });
});
