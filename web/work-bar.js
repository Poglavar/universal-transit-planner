// The work bar: one bar at the bottom of the map that holds the controls and
// guidance for drawing a route, editing the network (map and heights), placing
// stations and editing a route's electrification, plus
// the centre target used to place and move points on touch screens. What it
// shows is decided by work-bar-state.js; this file renders that and wires the
// buttons. Loaded before transit.js as a classic script and shares its global
// scope (map, currentMode, the drawing and editing functions) at call time.

function workBarUsesCenterTarget() {
    return window.matchMedia('(pointer: coarse)').matches;
}

function workBarDraftFigures() {
    if (currentLinePoints.length < 2) return '';
    // An extension's points start at the route's end, so this is the length
    // being added either way. The price is the plain at-grade rate: the
    // structures a route needs are only known once its height profile exists.
    const gauge = draftGauge();
    const lengthKm = turf.length(
        turf.lineString(currentLinePoints.map(([lat, lng]) => [lng, lat])),
        { units: 'kilometers' },
    );
    const costEur = lengthKm * getCurrentTrackUnitPrice(gauge, 'at-grade');
    const parts = [
        `${lengthKm.toFixed(lengthKm >= 10 ? 0 : 1)} km`,
        I18N.t('workAtGradeCost', { cost: formatCost(costEur) }),
    ];
    // One tight bend shows up as violations on both of its stretches, so the
    // count is of the points where the route turns too sharply.
    const bends = getCurveViolationVertexIndices(getDraftTrackCurveCheck(currentLinePoints).violations).length;
    if (bends > 0) parts.push(I18N.t('workTightBends', { count: bends }));
    return parts.join(' · ');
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
        electrification: electrificationTrack ? {
            trackName: I18N.t('trackName', { id: electrificationTrack.id }),
            choice: trackElectrificationEditor.choice,
            rangeStart: trackElectrificationEditor.rangeStartIndex,
        } : null,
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
        focusedTrack: Boolean(routeEditFocusTrack),
        focusedTrackName: routeEditFocusTrack ? I18N.t('trackName', { id: routeEditFocusTrack.id }) : '',
        problemCount: trackGeometryProblemCount,
        hiddenNodes: hiddenVertexHandleCount,
    };
}

// The buttons are rebuilt on every change, so a button that had the keyboard
// focus hands it to its successor with the same action.
function renderWorkBarActions(container, actions) {
    const focusedAction = container.contains(document.activeElement)
        ? document.activeElement.dataset.workAction
        : null;
    container.replaceChildren(...actions.map(({ id, label, short, enabled, variant, title, ariaLabel, pressed }) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `work-bar-btn work-bar-btn-${variant}`;
        button.dataset.workAction = id;
        // A button with a short form shows only its symbol on a phone (CSS);
        // its name stays the full label.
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
        // A switch (Visine, an electrification state) says whether it is on.
        if (pressed !== null && pressed !== undefined) button.setAttribute('aria-pressed', String(Boolean(pressed)));
        if (title) button.title = title;
        if (ariaLabel) button.setAttribute('aria-label', ariaLabel);
        return button;
    }));
    if (focusedAction) {
        const successor = container.querySelector(`[data-work-action="${focusedAction}"]`);
        if (successor && !successor.disabled) successor.focus();
    }
}

// What the add button last said, so panning only redraws the bar when a press
// would now do something else (add a point, or join and finish).
let workBarRenderedJoin = false;

function refreshWorkBar() {
    const bar = document.getElementById('workBar');
    if (!bar || typeof map === 'undefined') return;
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
    bar.classList.toggle('hidden', !model.visible);
    document.body.classList.toggle('work-bar-open', model.visible);
    document.getElementById('mapCenterTarget')?.classList.toggle('hidden', !model.showCenterTarget);
    ensureWorkBarMapWatch();
    if (!model.visible) return;
    document.getElementById('workBarTitle').textContent = model.title;
    const figures = document.getElementById('workBarFigures');
    figures.textContent = model.showFigures ? workBarDraftFigures() : '';
    figures.classList.toggle('hidden', !figures.textContent);
    document.getElementById('workBarHint').textContent = model.hint;
    renderWorkBarActions(document.getElementById('workBarActions'), model.actions);
}

function addDraftPointAtCenter() {
    if (currentMode !== 'drawLine') return;
    handleLineClick({ latlng: map.getCenter() });
}

function runWorkBarAction(id) {
    if (trackElectrificationEditor) {
        if (id === 'done') {
            stopTrackElectrificationEditor();
            setStatusMessage(I18N.t('electrificationDone'));
        } else if (id.startsWith('electrification:')) {
            chooseTrackElectrificationState(id.slice('electrification:'.length));
        }
        refreshWorkBar();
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
    const bar = document.getElementById('workBar');
    // Toasts sit just above the bar, whose height depends on its hint and on
    // how its buttons wrap.
    new ResizeObserver(() => {
        document.documentElement.style.setProperty('--work-bar-height', `${Math.round(bar.offsetHeight)}px`);
    }).observe(bar);
    // Clicks on the bar must not reach the map below it.
    L.DomEvent.disableClickPropagation(bar);
    L.DomEvent.disableScrollPropagation(bar);
    bar.addEventListener('click', (event) => {
        const button = event.target.closest('[data-work-action]');
        if (!button || button.disabled) return;
        runWorkBarAction(button.dataset.workAction);
    });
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
