(function initRouteEditHistory(root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.__routeEditHistory = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function createRouteEditHistoryApi() {
    'use strict';

    // An entry with a redo function can be redone after it is undone; one
    // without stays undo-only. A new push ends the redo branch, as everywhere.
    function createHistory(limit = 50) {
        const maxEntries = Number.isInteger(limit) && limit > 0 ? limit : 50;
        const entries = [];
        const redoEntries = [];

        return Object.freeze({
            push(entry) {
                if (!entry || typeof entry.undo !== 'function') {
                    throw new TypeError('An undo entry needs an undo function.');
                }
                entries.push(entry);
                if (entries.length > maxEntries) entries.shift();
                redoEntries.length = 0;
                return entry;
            },
            undo() {
                const entry = entries.pop();
                if (!entry) return null;
                try {
                    entry.undo();
                } catch (error) {
                    entries.push(entry);
                    throw error;
                }
                if (typeof entry.redo === 'function') redoEntries.push(entry);
                return entry;
            },
            redo() {
                const entry = redoEntries.pop();
                if (!entry) return null;
                try {
                    entry.redo();
                } catch (error) {
                    redoEntries.push(entry);
                    throw error;
                }
                entries.push(entry);
                if (entries.length > maxEntries) entries.shift();
                return entry;
            },
            clear() {
                entries.length = 0;
                redoEntries.length = 0;
            },
            peek() {
                return entries[entries.length - 1] || null;
            },
            // The entry the next redo would apply.
            peekRedo() {
                return redoEntries[redoEntries.length - 1] || null;
            },
            get size() {
                return entries.length;
            },
            get redoSize() {
                return redoEntries.length;
            },
        });
    }

    function isUndoShortcut(event) {
        return !!event
            && (event.metaKey || event.ctrlKey)
            && !event.altKey
            && !event.shiftKey
            && String(event.key || '').toLowerCase() === 'z';
    }

    // Ctrl/Cmd+Shift+Z everywhere, plus Ctrl+Y as on Windows.
    function isRedoShortcut(event) {
        if (!event || event.altKey || !(event.metaKey || event.ctrlKey)) return false;
        const key = String(event.key || '').toLowerCase();
        return (key === 'z' && !!event.shiftKey) || (key === 'y' && !!event.ctrlKey && !event.shiftKey);
    }

    function isEditableTarget(target) {
        const tagName = String(target?.tagName || '').toUpperCase();
        return tagName === 'INPUT'
            || tagName === 'TEXTAREA'
            || tagName === 'SELECT'
            || !!target?.isContentEditable;
    }

    return Object.freeze({ createHistory, isUndoShortcut, isRedoShortcut, isEditableTarget });
}));
