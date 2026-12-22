// What the planner's unified top editing bar shows: the mode toggles
// (+ Track, + Station, Edit, Electrification) and, once a mode is active, the
// contextual actions beside them (gauge toggle, undo/redo, heights, finish/done,
// cancel, node actions, electrification choices). Pure: maps editor state to
// button models using the `t` passed in (the page's I18N.t).
(function initWorkBarState(root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.__workBarState = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function createWorkBarStateApi() {
    'use strict';

    // `short`: the symbol shown on compact/narrow screens instead of the label.
    function action(id, label, {
        enabled = true, variant = 'neutral', title = '', ariaLabel = '', pressed = null, short = '', group = '',
    } = {}) {
        return { id, label, enabled: !!enabled, variant, title, ariaLabel, pressed, short, group };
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

    function gaugeActions(t, state) {
        const current = state.gauge === 'g1000' ? 'g1000' : 'g1435';
        const locked = Boolean(state.extending);
        return [
            action('gauge:g1000', '🚊 1000', {
                enabled: !locked,
                pressed: current === 'g1000',
                title: locked ? t('workGaugeLocked') : t('workGauge1000Title'),
                ariaLabel: t('workGauge1000Title'),
                group: 'gauge',
            }),
            action('gauge:g1435', '🚇 1435', {
                enabled: !locked,
                pressed: current === 'g1435',
                title: locked ? t('workGaugeLocked') : t('workGauge1435Title'),
                ariaLabel: t('workGauge1435Title'),
                group: 'gauge',
            }),
        ];
    }

    function electrificationModel(t, state) {
        const { choice } = state.electrification;
        const choices = [
            ['contact_line', 'electrificationChoiceContactLine'],
            ['no', 'electrificationChoiceNone'],
            ['unknown', 'electrificationChoiceUnknown'],
        ].map(([id, key]) => action(`electrification:${id}`, t(key), {
            pressed: choice === id,
            variant: choice === id ? 'primary' : 'neutral',
            group: 'electrification',
        }));
        return {
            visible: true,
            showCenterTarget: false,
            actions: [...choices, action('done', t('workDone'), { variant: 'primary' })],
        };
    }

    function workBarModel(state = {}, t = key => key) {
        const mode = state.mode;
        if (state.electrification) return electrificationModel(t, state);
        if (mode === 'drawLine') {
            const points = state.draftPoints || 0;
            const actions = [...gaugeActions(t, state), ...historyActions(t, state)];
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
                showCenterTarget: !!state.centerTarget,
                actions,
            };
        }
        if (mode === 'edit') {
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
                showCenterTarget: !!(state.centerTarget && state.selectedNode && movable),
                actions,
            };
        }
        if (mode === 'placeStation') {
            return {
                visible: true,
                showCenterTarget: false,
                actions: [action('done', t('workDone'), { variant: 'primary' })],
            };
        }
        return { visible: false, showCenterTarget: false, actions: [] };
    }

    // The creation mode toggles in the unified top row: "+ Track" and "+ Station".
    // Opening the pencil already activates editing (when tracks exist) or track
    // drawing (when empty); these two buttons switch between drawing, placing
    // stations, and direct editing.
    function toolButtonsModel(state = {}, t = key => key) {
        const {
            canEdit = false, mode = 'explore', hasTracks = false,
        } = state;
        const why = (reasons) => reasons.find(([applies]) => applies)?.[1] || '';
        const button = ({ hint = '', ...fields }, reasons) => {
            const reason = why(reasons);
            return { ...fields, enabled: !reason, title: reason || hint };
        };
        const locked = [!canEdit, t('toolReasonLocked')];
        const needsTrack = (active) => [!active && !hasTracks, t('toolReasonNeedsTrack')];
        const track = button({
            label: t('newTrack'),
            ariaLabel: t('newTrackLabel'),
            hint: t('newTrackLabel'),
            active: mode === 'drawLine',
        }, [locked]);
        const station = button({
            label: t('newStation'),
            ariaLabel: t('newStationLabel'),
            hint: t('newStationLabel'),
            active: mode === 'placeStation',
        }, [locked, needsTrack(mode === 'placeStation')]);
        return { track, station };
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
