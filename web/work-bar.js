// The unified top editing bar: renders the contextual actions beside the mode
// toggles in #mapActionPanel whenever a mode (drawing, network editing, station
// placement, or electrification) is active, plus the centre target on touch
// screens. Pure state lives in work-bar-state.js. Loaded before transit.js as a
// classic script and shares its global scope at call time.

function workBarUsesCenterTarget() {
    return window.matchMedia('(pointer: coarse)').matches;
}

// Whether a press at the centre target would join the route under it and
// finish the drawing, as handleLineClick decides it from the same snap.
function drawingPreviewJoins() {
    if (currentMode !== 'drawLine' || draftPenLifted || currentLinePoints.length < 1 || !lastSnappedLatLng) return false;
    if (isRepeatOfLastDraftPoint(lastSnappedLatLng)) return false;
    if (lastReferenceRailSnap) return true;
    return lastSnappedTrackId != null && !(extendingTrack && lastSnappedTrackId === extendingTrack.track.id);
}

// Any open dialog (Esc's "what now?", saving, help) owns the keyboard: the
// work shortcuts must not change the map behind it.
function isPlannerDialogOpen() {
    return Boolean(document.querySelector('.modal-overlay:not(.hidden)'));
}

function workBarStateInput() {
    const role = currentMode === 'edit' ? selectedVertexRole() : null;
    const steps = pendingWorkStepLabels();
    const electrificationTrack = trackElectrificationEditor?.track || null;
    return {
        mode: currentMode,
        editUnlocked: typeof isEditingUnlocked === 'function' ? isEditingUnlocked() : false,
        electrification: electrificationTrack ? {
            trackName: I18N.t('trackName', { id: electrificationTrack.id }),
            choice: trackElectrificationEditor.choice,
            rangeStart: trackElectrificationEditor.rangeStartIndex,
        } : null,
        gauge: draftGauge(),
        heightsVisible: editProfileVisible,
        draftPoints: currentMode === 'drawLine' ? currentLinePoints.length : 0,
        extending: Boolean(extendingTrack),
        penLifted: draftPenLifted,
        canUndo: canUndoWork(),
        canRedo: canRedoWork(),
        undoLabel: steps.undo,
        redoLabel: steps.redo,
        centerTarget: workBarUsesCenterTarget(),
        snapJoins: drawingPreviewJoins(),
        selectedNode: role ? { removable: role.removable, movable: role.movable, reason: role.reason } : null,
    };
}

function createWorkBarButton({ id, label, short, enabled, variant, title, ariaLabel, pressed }) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `work-bar-btn work-bar-btn-${variant}`;
    button.dataset.workAction = id;
    if (short) {
        const full = document.createElement('span');
        full.className = 'work-bar-btn-label';
        full.textContent = label;
        const brief = document.createElement('span');
        brief.className = 'work-bar-btn-short';
        brief.setAttribute('aria-hidden', 'true');
        brief.textContent = short;
        button.append(full, brief);
        button.classList.add('work-bar-btn-compact');
        button.setAttribute('aria-label', label);
    } else {
        button.textContent = label;
    }
    button.disabled = !enabled;
    if (pressed !== null && pressed !== undefined) button.setAttribute('aria-pressed', String(Boolean(pressed)));
    if (title) button.title = title;
    if (ariaLabel) button.setAttribute('aria-label', ariaLabel);
    return button;
}

// The buttons are rebuilt on every change, so a button that had keyboard focus
// hands it to its successor with the same action. Consecutive actions sharing a
// `group` (e.g. gauge toggle, electrification choices) are wrapped in a
// segmented control.
function renderWorkBarActions(container, actions) {
    const focusedAction = container.contains(document.activeElement)
        ? document.activeElement.dataset.workAction
        : null;
    const nodes = [];
    for (let i = 0; i < actions.length; i += 1) {
        const item = actions[i];
        if (item.group) {
            const segment = document.createElement('div');
            segment.className = 'work-bar-segmented';
            segment.setAttribute('role', 'group');
            segment.dataset.workGroup = item.group;
            while (i < actions.length && actions[i].group === item.group) {
                segment.append(createWorkBarButton(actions[i]));
                i += 1;
            }
            i -= 1;
            nodes.push(segment);
        } else {
            nodes.push(createWorkBarButton(item));
        }
    }
    container.replaceChildren(...nodes);
    if (focusedAction) {
        const successor = container.querySelector(`[data-work-action="${focusedAction}"]`);
        if (successor && !successor.disabled) successor.focus();
    }
}

// What the add button last said, so panning only redraws the bar when a press
// would now do something else (add a point, or join and finish).
let workBarRenderedJoin = false;

function refreshWorkBar() {
    const actionsEl = document.getElementById('workBarActions');
    if (!actionsEl || typeof map === 'undefined') return;
    // The height strip follows the route being worked on.
    if (typeof updateElevationDock === 'function') updateElevationDock();
    // On touch screens the centre target is the pointer. Its snap comes
    // first, so the bar describes what a press there would do.
    if (currentMode === 'drawLine' && workBarUsesCenterTarget()) {
        updateDrawingPointerPreview(map.getCenter());
    }
    const input = workBarStateInput();
    workBarRenderedJoin = input.snapJoins;
    const model = window.__workBarState.workBarModel(input, I18N.t);
    actionsEl.classList.toggle('hidden', !model.visible);
    document.body.classList.toggle('work-bar-open', model.visible && currentMode !== 'explore');
    document.getElementById('mapCenterTarget')?.classList.toggle('hidden', !model.showCenterTarget);
    ensureWorkBarMapWatch();
    if (!model.visible) {
        actionsEl.replaceChildren();
        syncViewportChrome();
        return;
    }
    if (!mapActionsOpen) setMapActionsOpen(true);
    renderWorkBarActions(actionsEl, model.actions);
    syncViewportChrome();
}

function addDraftPointAtCenter() {
    if (currentMode !== 'drawLine') return;
    handleLineClick({ latlng: map.getCenter() });
}

function runWorkBarAction(id) {
    if (trackElectrificationEditor) {
        if (id === 'done') {
            stopTrackElectrificationEditor();
            setMapActionsOpen(false);
            setStatusMessage(I18N.t('electrificationDone'));
        } else if (id.startsWith('electrification:')) {
            chooseTrackElectrificationState(id.slice('electrification:'.length));
        }
        refreshWorkBar();
        return;
    }
    if (id.startsWith('gauge:')) {
        setDraftGauge(id.slice('gauge:'.length));
        return;
    }
    if (id === 'heights') {
        editProfileVisible = !editProfileVisible;
        refreshWorkBar();
        return;
    }
    if (id === 'undo') undoWork();
    else if (id === 'redo') redoWork();
    else if (id === 'add-point') addDraftPointAtCenter();
    else if (id === 'finish') finishCurrentTrack();
    else if (id === 'cancel') requestDrawingCancel();
    else if (id === 'remove-node' && activeVertexSelection) {
        requestTrackVertexRemoval(activeVertexSelection.track, activeVertexSelection.vertexIndex);
    } else if (id === 'move-node') moveSelectedVertexToCenter();
    else if (id === 'done') {
        if (currentMode === 'edit') finishEditMode();
        else if (currentMode === 'placeStation') {
            setMode('explore');
            setStatusMessage('Postavljanje stanica isključeno.');
        }
    }
}

// The centre target stands in for the pointer on touch screens: as the map is
// panned under it, the draft line and the junction marker follow it exactly
// as they follow a mouse. Bound on first use, once the map exists.
let workBarMapWatchBound = false;
function ensureWorkBarMapWatch() {
    if (workBarMapWatchBound) return;
    workBarMapWatchBound = true;
    map.on('move', () => {
        if (currentMode !== 'drawLine' || !workBarUsesCenterTarget() || draggingVertex) return;
        updateDrawingPointerPreview(map.getCenter());
        if (drawingPreviewJoins() !== workBarRenderedJoin) refreshWorkBar();
    });
    const toolbar = document.getElementById('mapActionToolbar');
    const actionsEl = document.getElementById('workBarActions');
    if (toolbar) {
        new ResizeObserver(() => syncViewportChrome()).observe(toolbar);
        L.DomEvent.disableClickPropagation(toolbar);
        L.DomEvent.disableScrollPropagation(toolbar);
    }
    if (actionsEl) {
        actionsEl.addEventListener('click', (event) => {
            const button = event.target.closest('[data-work-action]');
            if (!button || button.disabled) return;
            runWorkBarAction(button.dataset.workAction);
        });
    }
    // Enter finishes the route, as double-click does; only when nothing else
    // (a button, a field, a dialog) has the keyboard.
    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' || currentMode !== 'drawLine') return;
        if (event.target !== document.body && !event.target.closest?.('#map')) return;
        if (isPlannerDialogOpen()) return;
        if (currentLinePoints.length < 2) return;
        event.preventDefault();
        finishCurrentTrack();
    });
}
