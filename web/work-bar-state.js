// What the planner's work bar shows: the one screen-anchored bar of controls
// for drawing a route, editing the network (map and heights), placing stations
// and editing a route's electrification. Pure: it maps the editor state to a
// title, a hint and the buttons with their state; work-bar.js renders the
// result and wires the buttons. It also decides which of the 📝 tool buttons
// can be used, which transit.js applies. Texts come from the `t` passed in
// (the page's I18N.t), so this file holds message keys, not words.
(function initWorkBarState(root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.__workBarState = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function createWorkBarStateApi() {
    'use strict';

    // `short`: the symbol a phone shows instead of the label, where the
    // label would not fit on one row.
    function action(id, label, {
        enabled = true, variant = 'neutral', title = '', ariaLabel = '', pressed = null, short = '',
    } = {}) {
        return { id, label, enabled: !!enabled, variant, title, ariaLabel, pressed, short };
    }

    // The buttons name the step they would take back or redo, e.g.
    // "Poništi: dodavanje čvora", on hover and for screen readers.
    function historyAction(t, id, labelKey, verbKey, stepLabel, enabled, shortcut, short) {
        const verb = t(verbKey);
        const named = enabled && stepLabel ? `${verb}: ${stepLabel}` : verb;
        return action(id, t(labelKey), {
            enabled,
            title: `${named} (${shortcut})`,
            ariaLabel: named,
            short,
        });
    }

    function historyActions(t, state) {
        return [
            historyAction(t, 'undo', 'workUndo', 'workUndoVerb', state.undoLabel, Boolean(state.canUndo), 'Ctrl/Cmd+Z', '↶'),
            historyAction(t, 'redo', 'workRedo', 'workRedoVerb', state.redoLabel, Boolean(state.canRedo), 'Ctrl/Cmd+Shift+Z', '↷'),
        ];
    }

    function drawingHint(t, state) {
        if (state.penLifted) return t('workHintDrawPaused');
        const points = state.draftPoints || 0;
        if (state.centerTarget) return t(points === 0 ? 'workHintDrawTargetFirst' : 'workHintDrawTargetNext');
        return t(points === 0 ? 'workHintDrawFirst' : 'workHintDrawNext');
    }

    function editHint(t, state) {
        if (state.selectedNode) {
            if (!state.selectedNode.removable && state.selectedNode.reason) {
                return state.centerTarget && state.selectedNode.movable
                    ? `${state.selectedNode.reason} ${t('workHintNodeMovableToTarget')}`
                    : state.selectedNode.reason;
            }
            return t(state.centerTarget ? 'workHintNodeTarget' : 'workHintNode');
        }
        const parts = [t(state.focusedTrack ? 'workHintEditFocused' : 'workHintEditPick')];
        if (state.problemCount > 0) parts.push(t('workHintProblems', { count: state.problemCount }));
        if (state.hiddenNodes > 0) parts.push(t('workHintHiddenNodes', { count: state.hiddenNodes }));
        return parts.join(' ');
    }

    // Electrification is its own task: a click on a stretch applies the chosen
    // state at once (in route editing the same click would add a node), so it
    // never shares the bar with geometry editing.
    function electrificationModel(t, state) {
        const { choice, rangeStart, trackName } = state.electrification;
        const choices = [
            ['contact_line', 'electrificationChoiceContactLine'],
            ['no', 'electrificationChoiceNone'],
            ['unknown', 'electrificationChoiceUnknown'],
        ].map(([id, key]) => action(`electrification:${id}`, t(key), {
            pressed: choice === id,
            variant: choice === id ? 'primary' : 'neutral',
        }));
        return {
            visible: true,
            title: t('workTitleElectrification', { track: trackName }),
            hint: Number.isInteger(rangeStart)
                ? t('workHintElectrificationRange', { node: rangeStart + 1 })
                : t('workHintElectrification'),
            showFigures: false,
            showCenterTarget: false,
            actions: [...choices, action('done', t('workDone'), { variant: 'primary' })],
        };
    }

    function workBarModel(state = {}, t = key => key) {
        const mode = state.mode;
        if (state.electrification) return electrificationModel(t, state);
        if (mode === 'drawLine') {
            const points = state.draftPoints || 0;
            const actions = historyActions(t, state);
            // With the centre target on a route (or existing rail) the press
            // joins there and finishes, as a click there does; the button says so.
            if (state.centerTarget) {
                const joins = Boolean(state.snapJoins) && points >= 1;
                actions.push(action('add-point', t(joins ? 'workJoinAndFinish' : 'workAddPoint'), { variant: 'primary' }));
            }
            actions.push(action('finish', t('workFinish'), {
                enabled: points >= 2,
                variant: state.centerTarget ? 'neutral' : 'primary',
                title: t(points >= 2 ? 'workFinishTitle' : 'workFinishNeedsTwo'),
            }));
            actions.push(action('cancel', t('workCancel'), { variant: 'danger' }));
            return {
                visible: true,
                title: t(state.extending ? 'workTitleExtend' : 'workTitleNewTrack'),
                hint: drawingHint(t, state),
                showFigures: points >= 2,
                showCenterTarget: !!state.centerTarget,
                actions,
            };
        }
        if (mode === 'edit') {
            // "Visine" shows or hides the height strip of the route being worked
            // on; it says which by being pressed.
            const actions = [action('heights', t('workHeights'), {
                pressed: Boolean(state.heightsVisible),
                title: t(state.heightsVisible ? 'workHeightsHide' : 'workHeightsShow'),
                short: '▤',
            }), ...historyActions(t, state)];
            const movable = Boolean(state.selectedNode?.movable);
            if (state.selectedNode) {
                if (state.centerTarget) {
                    actions.push(action('move-node', t('workMoveNodeHere'), {
                        enabled: movable,
                        variant: movable ? 'primary' : 'neutral',
                        title: movable ? '' : state.selectedNode.reason,
                    }));
                }
                actions.push(action('remove-node', t('workRemoveNode'), {
                    enabled: state.selectedNode.removable,
                    variant: 'danger',
                    title: state.selectedNode.removable ? t('workRemoveNodeTitle') : state.selectedNode.reason,
                }));
            }
            actions.push(action('done', t('workDone'), { variant: state.selectedNode ? 'neutral' : 'primary' }));
            return {
                visible: true,
                title: state.selectedNode
                    ? t('workTitleSelectedNode')
                    : state.focusedTrackName
                        ? t('workTitleEditTrack', { track: state.focusedTrackName })
                        : t('workTitleEditNetwork'),
                hint: editHint(t, state),
                showFigures: false,
                showCenterTarget: !!(state.centerTarget && state.selectedNode && movable),
                actions,
            };
        }
        if (mode === 'placeStation') {
            return {
                visible: true,
                title: t('workTitleNewStation'),
                hint: t('workHintStation'),
                showFigures: false,
                showCenterTarget: false,
                actions: [action('done', t('workDone'), { variant: 'primary' })],
            };
        }
        return { visible: false, title: '', hint: '', showFigures: false, showCenterTarget: false, actions: [] };
    }

    // The 📝 tool buttons: what each says and whether it can be used now. They
    // only start tasks: the task under way is shown pressed, and finishing it
    // belongs to the work bar alone. A button that cannot be used is disabled,
    // with the reason as its title. Choosing a new route's gauge allows nothing
    // else. While drawing, the other tools stay usable: they end the drawing,
    // asking before a point is dropped.
    function toolButtonsModel(state = {}, t = key => key) {
        const {
            canEdit = false, mode = 'explore', picking = false, hasTracks = false,
            hasSelectedTrack = false, electrificationActive = false,
            referenceRailAvailable = false,
        } = state;
        const why = (reasons) => reasons.find(([applies]) => applies)?.[1] || '';
        // A usable button keeps its hint as the title; an unusable one says why.
        const button = ({ hint = '', ...fields }, reasons) => {
            const reason = why(reasons);
            return { ...fields, enabled: !reason, title: reason || hint };
        };
        const locked = [!canEdit, t('toolReasonLocked')];
        const pickingReason = [picking, t('toolReasonPicking')];
        // Starting a tool that works on routes needs one; the active one is
        // shown pressed whatever the network holds.
        const needsTrack = (active) => [!active && !hasTracks, t('toolReasonNeedsTrack')];
        const track = button({
            label: t('newTrack'),
            ariaLabel: t('newTrackLabel'),
            active: mode === 'drawLine' || picking,
        }, [locked]);
        const station = button({
            label: t('newStation'),
            ariaLabel: t('newStationLabel'),
            active: mode === 'placeStation',
        }, [locked, pickingReason, needsTrack(mode === 'placeStation')]);
        const routeEdit = button({
            label: t('editNetwork'),
            ariaLabel: t('editNetworkLabel'),
            active: mode === 'edit',
        }, [locked, pickingReason, needsTrack(mode === 'edit')]);
        const electrification = button({
            label: t('toolElectrification'),
            active: electrificationActive,
        }, [locked, pickingReason,
            [!electrificationActive && !hasSelectedTrack, t('toolReasonSelectTrack')]]);
        const reference = button({ active: false, hint: t('toolReferenceHint') }, [
            locked, pickingReason,
            [!referenceRailAvailable, t('toolReasonNoReferenceRail')],
        ]);
        return { track, station, routeEdit, electrification, reference };
    }

    // Esc while drawing never throws work away on its own. The first press
    // pauses (the points stay); a second press asks what to do with them.
    function escapeIntent({ mode, draftPoints = 0, penLifted = false } = {}) {
        if (mode !== 'drawLine') return 'none';
        if (draftPoints === 0) return 'leave';
        return penLifted ? 'ask' : 'lift-pen';
    }

    return Object.freeze({ workBarModel, toolButtonsModel, escapeIntent });
}));
