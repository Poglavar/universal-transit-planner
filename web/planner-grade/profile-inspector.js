// What the height strip's inspector shows for the selected node or station:
// its name and chainage ("Stanica 1 · 2+340"), the ground under it and how far
// above or below the ground it lies, and its height. Also the ± step (0,1 m,
// Shift 0,5 m) and the reading of a typed height. Pure: transit.js passes the
// strip's selection and I18N.t, and renders the result.
(function initProfileInspector(root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.__profileInspector = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function createProfileInspectorApi() {
    'use strict';

    const STEP_M = 0.1;
    const SHIFT_STEP_M = 0.5;
    // Closer to the ground than this reads as "at ground level", not "0,0 m above".
    const AT_GRADE_M = 0.05;

    const finite = (value) => typeof value === 'number' && Number.isFinite(value);

    // Railway chainage: kilometres + metres, "2+340".
    function formatChainage(metres) {
        if (!finite(metres)) return '';
        const whole = Math.max(0, Math.round(metres));
        return `${Math.floor(whole / 1000)}+${String(whole % 1000).padStart(3, '0')}`;
    }

    // One decimal, with the language's decimal mark.
    function formatMetres(value, language) {
        if (!finite(value)) return '';
        const text = (Math.round(value * 10) / 10).toFixed(1);
        return language === 'hr' ? text.replace('.', ',') : text;
    }

    // A typed height, with a comma or a point; null when it is not a number.
    function parseMetres(text) {
        const cleaned = String(text ?? '').trim().replace(/\s+/g, '').replace(',', '.').replace('−', '-');
        if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
        return Number(cleaned);
    }

    // One tap of + or −: 0,1 m, or 0,5 m with Shift, landing on a whole 0,1 m.
    function steppedElevation(elevAslM, direction, shift = false) {
        if (!finite(elevAslM) || !(direction === 1 || direction === -1)) return null;
        const step = shift ? SHIFT_STEP_M : STEP_M;
        return Math.round((elevAslM + direction * step) * 10) / 10;
    }

    function inspectorModel(selection, t, language) {
        if (!selection) return null;
        const station = selection.kind === 'station';
        const name = station ? (selection.name || t('profileInspectorStation')) : t('profileInspectorNode');
        const facts = [];
        if (finite(selection.terrainAslM)) {
            facts.push(t('profileInspectorTerrain', { value: formatMetres(selection.terrainAslM, language) }));
            if (finite(selection.elevAslM)) {
                const diff = selection.elevAslM - selection.terrainAslM;
                facts.push(Math.abs(diff) < AT_GRADE_M
                    ? t('profileInspectorAtGrade')
                    : t(diff > 0 ? 'profileInspectorAbove' : 'profileInspectorBelow',
                        { value: formatMetres(Math.abs(diff), language) }));
            }
        }
        return {
            kind: station ? 'station' : 'node',
            title: `${name} · ${formatChainage(selection.displayDM)}`,
            facts: facts.join(' · '),
            value: formatMetres(selection.elevAslM, language),
            // A station is removed on the map, so only a node offers removal.
            showRemove: !station,
            removable: !station && Boolean(selection.removable),
            removeTitle: station ? ''
                : t(selection.removable ? 'profileInspectorRemoveNodeTitle' : 'profileInspectorRemoveNodeFixed'),
        };
    }

    return Object.freeze({
        STEP_M, SHIFT_STEP_M,
        formatChainage, formatMetres, parseMetres, steppedElevation, inspectorModel,
    });
}));
