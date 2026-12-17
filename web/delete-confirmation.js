// What the planner asks before deleting a route, station or line: the dialog's
// title, warning and button, naming whatever goes with the deleted object.
// Pure: transit.js gathers the facts, passes I18N.t, and shows the dialog.
(function initDeleteConfirmation(root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.__deleteConfirmation = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function createDeleteConfirmationApi() {
    'use strict';

    // Counts follow a colon, so the sentence reads right for any number.
    function deletionPrompt(kind, facts, t) {
        if (kind === 'track') {
            const parts = [t('deleteTrackMessage', { name: facts.name, length: facts.lengthKm.toFixed(1) })];
            if (facts.stationCount > 0) parts.push(t('deleteTrackStations', { count: facts.stationCount }));
            parts.push(t('deleteIrreversible'));
            return { title: t('deleteTrackTitle'), message: parts.join(' '), confirmLabel: t('deleteTrackConfirm') };
        }
        if (kind === 'station') {
            const depot = Boolean(facts.depot);
            return {
                title: t(depot ? 'deleteDepotTitle' : 'deleteStationTitle'),
                message: `${t(depot ? 'deleteDepotMessage' : 'deleteStationMessage', { name: facts.name })} ${t('deleteIrreversible')}`,
                confirmLabel: t(depot ? 'deleteDepotConfirm' : 'deleteStationConfirm'),
            };
        }
        if (kind === 'line') {
            const parts = [t('deleteLineMessage', { name: facts.name })];
            if (facts.trainCount > 0) parts.push(t('deleteLineTrains', { count: facts.trainCount }));
            parts.push(t('deleteLineKeeps'), t('deleteIrreversible'));
            return { title: t('deleteLineTitle'), message: parts.join(' '), confirmLabel: t('deleteLineConfirm') };
        }
        throw new Error(`Unknown deletion kind: ${kind}`);
    }

    return Object.freeze({ deletionPrompt });
}));
