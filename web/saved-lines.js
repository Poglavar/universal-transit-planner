// How the planner reads the lines of a saved proposal: which stations a line serves, its depot
// and how many trains run on it. A file of its own so the reading can be tested without the page;
// it stood inside web/transit.js, where it left the train count out, so every proposal opened
// again ran one train per line whatever had been saved.
//
// UMD so it stays a classic script in the page and can still be loaded by the node tests.
// Pure — no DOM, no map library.
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.SavedLines = api;
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
    'use strict';

    // One saved line as the planner reads it: a service along its stations, or, in saves from
    // before a line listed its stations, one whole track. null when it names neither. The train
    // count is kept only when the save holds a whole number of trains, none included; without
    // one the planner starts the line with a single train (trainsToStart).
    function readSavedLine(line, trackCount) {
        const trains = Number.isInteger(line?.trainCount) && line.trainCount >= 0 ? { trainCount: line.trainCount } : {};
        const rawColor = typeof line?.color === 'string' ? line.color.trim() : '';
        const color = /^#[0-9a-f]{6}$/i.test(rawColor) ? { color: rawColor.toLowerCase() } : {};
        if (Array.isArray(line?.stationIndices) && line.stationIndices.length >= 2) {
            return {
                stationIndices: line.stationIndices.filter(i => Number.isInteger(i) && i >= 0),
                depotStationIndex: Number.isInteger(line?.depotStationIndex) ? line.depotStationIndex : -1,
                ...trains,
                ...color,
            };
        }
        // Fallback: legacy line with trackIndex (shouldn't happen in true v6 data)
        const trackIndex = Number.isInteger(line?.trackIndex) ? line.trackIndex : -1;
        if (trackIndex < 0 || trackIndex >= trackCount) return null;
        return { trackIndex, ...trains, ...color };
    }

    // How many trains a line starts with. A line with trains running keeps as many when they
    // are put back. Else a line read from a saved proposal runs the count it was saved with,
    // and that may be none: the author deleted its last train. Else (a line just drawn, whose
    // list of trains is still empty, or a save without a count) it starts with one.
    function trainsToStart(runningCount, savedCount) {
        if (Number.isInteger(runningCount) && runningCount > 0) return runningCount;
        return Number.isInteger(savedCount) && savedCount >= 0 ? savedCount : 1;
    }

    // The saved lines that name a service, in their saved order.
    function readSavedLines(rawLines, trackCount) {
        return (Array.isArray(rawLines) ? rawLines : []).map(line => readSavedLine(line, trackCount)).filter(Boolean);
    }

    return { readSavedLine, readSavedLines, trainsToStart };
}));
