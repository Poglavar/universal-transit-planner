// Minimal floating editing controls: the floating Undo icon (shown only when
// there is something to undo), the touch-only centre-target draw pill while
// actively drawing on coarse-pointer screens, and Enter-to-finish while
// drawing. Pure state lives in work-bar-state.js. Loaded before transit.js as
// a classic script and shares its global scope at call time.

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
    const steps = pendingWorkStepLabels();
    return {
        mode: currentMode,
        editUnlocked: typeof isEditingUnlocked === 'function' ? isEditingUnlocked() : false,
        draftPoints: currentMode === 'drawLine' ? currentLinePoints.length : 0,
        canUndo: canUndoWork(),
        undoLabel: steps.undo,
        centerTarget: workBarUsesCenterTarget(),
        snapJoins: drawingPreviewJoins(),
    };
}

// What the touch add button last said, so panning only redraws when a press
// would now do something else (add a point, or join and finish).
let workBarRenderedJoin = false;

function refreshWorkBar() {
    if (typeof map === 'undefined') return;
    if (typeof updateElevationDock === 'function') updateElevationDock();
    if (currentMode === 'drawLine' && workBarUsesCenterTarget()) {
        updateDrawingPointerPreview(map.getCenter());
    }
    const input = workBarStateInput();
    workBarRenderedJoin = input.snapJoins;
    const undo = window.__workBarState.undoButtonModel(input, I18N.t);
    const touchDraw = window.__workBarState.touchDrawModel(input, I18N.t);

    const undoBtn = document.getElementById('undoMapAction');
    if (undoBtn) {
        undoBtn.classList.toggle('hidden', !undo.visible);
        undoBtn.disabled = !undo.visible;
        undoBtn.title = undo.title;
        undoBtn.setAttribute('aria-label', undo.ariaLabel);
    }

    const touchPill = document.getElementById('touchDrawPill');
    const touchAddBtn = document.getElementById('touchDrawAddPoint');
    if (touchPill) touchPill.classList.toggle('hidden', !touchDraw.visible);
    if (touchAddBtn && touchDraw.visible) touchAddBtn.textContent = touchDraw.label;

    document.getElementById('mapCenterTarget')?.classList.toggle('hidden', !touchDraw.showCenterTarget);
    document.body.classList.toggle('work-bar-open', currentMode === 'drawLine');
    ensureWorkBarMapWatch();
    syncViewportChrome();
}

function addDraftPointAtCenter() {
    if (currentMode !== 'drawLine') return;
    handleLineClick({ latlng: map.getCenter() });
}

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
    if (toolbar) {
        new ResizeObserver(() => syncViewportChrome()).observe(toolbar);
        L.DomEvent.disableClickPropagation(toolbar);
        L.DomEvent.disableScrollPropagation(toolbar);
    }
    const undoBtn = document.getElementById('undoMapAction');
    if (undoBtn) {
        undoBtn.addEventListener('click', () => {
            if (!undoBtn.disabled) undoWork();
        });
    }
    const touchPill = document.getElementById('touchDrawPill');
    if (touchPill) {
        L.DomEvent.disableClickPropagation(touchPill);
        L.DomEvent.disableScrollPropagation(touchPill);
    }
    const touchAddBtn = document.getElementById('touchDrawAddPoint');
    if (touchAddBtn) {
        touchAddBtn.addEventListener('click', () => addDraftPointAtCenter());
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
