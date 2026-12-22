// Pure state models for the planner's minimal floating editing controls:
//   - floating Undo icon button (visible only when there is a step to undo)
//   - single Browse <-> Edit pencil toggle
//   - touch-only centre-target pill while drawing on coarse-pointer screens
//   - Esc intent while drawing
// Texts come from the `t` function passed in (the page's I18N.t).
(function initWorkBarState(root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.__workBarState = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function createWorkBarStateApi() {
    'use strict';

    function undoButtonModel(state = {}, t = key => key) {
        const visible = Boolean(state.canUndo);
        const verb = t('workUndoVerb');
        const named = visible && state.undoLabel ? `${verb}: ${state.undoLabel}` : verb;
        return {
            visible,
            label: t('workUndo'),
            title: `${named} (Ctrl/Cmd+Z)`,
            ariaLabel: named,
        };
    }

    function editToggleModel(state = {}, t = key => key) {
        const enabled = Boolean(state.canEdit);
        const active = enabled && Boolean(state.editUnlocked);
        return {
            enabled,
            active,
            ariaLabel: t('editNetworkLabel'),
            title: enabled ? t('editNetworkLabel') : t('toolReasonLocked'),
        };
    }

    function touchDrawModel(state = {}, t = key => key) {
        const active = Boolean(state.centerTarget) && state.mode === 'drawLine';
        const joins = active && Boolean(state.snapJoins) && (state.draftPoints || 0) >= 1;
        return {
            visible: active,
            showCenterTarget: active,
            label: t(joins ? 'workJoinAndFinish' : 'workAddPoint'),
        };
    }

    // Esc while drawing never throws work away on its own. The first press
    // pauses (the points stay); a second press asks what to do with them.
    function escapeIntent({ mode, draftPoints = 0, penLifted = false } = {}) {
        if (mode !== 'drawLine') return 'none';
        if (draftPoints === 0) return 'leave';
        return penLifted ? 'ask' : 'lift-pen';
    }

    return Object.freeze({ undoButtonModel, editToggleModel, touchDrawModel, escapeIntent });
}));
