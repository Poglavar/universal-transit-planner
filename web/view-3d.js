// The 3D view of the map: a 3D viewer of the city (?embed=1) in one frame that is shown at two
// sizes. Over the whole map it is the page's 3D mode, switched with 2D | 3D above the map or the 3
// key: the same place at the same scale, to look at; drawing and editing go back to the flat map.
// It loads unseen under the flat map, which stays in use until all of the same view is drawn. It
// rises from that map's own view and comes back down to it.
// As a small window beside the height profile it follows the node or station being worked on.
//
// Either way it shows the WORKING project, drafts included, the planner's own clock and the
// vehicles the map shows, sent by postMessage. What the viewer sends back is its camera and what is
// clicked in it; the page's own panel shows that, and 3D marks what is selected in the page.
// The working state is read from transit.js's own globals (project, buildCanonicalProjectData),
// so no editor code path needed changing.
//
// Which viewer: the first of the city's viewers whose area holds the whole proposal and the place
// looked at (viewer-link.js, configured in config/proposal-viewers.json); for Zagreb the city map,
// Grad u 3D, then the relief viewer. The messages: docs/proposal-viewers.md. When an edit takes the
// line into another viewer's area, the frame changes viewer; with none, both ways in are greyed and
// say where else to see it in 3D.
//
// UMD so the pure helpers (edit diffing, chainage walking) run under the node
// tests; the DOM wiring only engages in the page.
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.view3d = api;
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    // How often the page is looked at for something new to show.
    // Polling, deliberately: geometry mutates in a dozen places (vertex drags,
    // inserts, deletions, stripe PVI edits, undo) and instrumenting each one
    // couples this preview to all of them; a snapshot diff catches every path,
    // including ones added later.
    const POLL_MS = 250;

    const EARTH_RADIUS_M = 6371000;
    function haversineM(a, b) {
        const toRad = (d) => (d * Math.PI) / 180;
        const dLat = toRad(b[0] - a[0]);
        const dLon = toRad(b[1] - a[1]);
        const s = Math.sin(dLat / 2) ** 2
            + Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLon / 2) ** 2;
        return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(s));
    }

    // The latlng a chainage lands on, walking the polyline. Self-contained so
    // the preview does not reach into transit.js's chainage machinery.
    function chainageToLatLng(latlngs, dM) {
        if (!Array.isArray(latlngs) || latlngs.length === 0) return null;
        if (!(dM > 0)) return { lat: latlngs[0][0], lon: latlngs[0][1] };
        let walked = 0;
        for (let i = 0; i + 1 < latlngs.length; i++) {
            const leg = haversineM(latlngs[i], latlngs[i + 1]);
            if (walked + leg >= dM && leg > 0) {
                const t = (dM - walked) / leg;
                return {
                    lat: latlngs[i][0] + (latlngs[i + 1][0] - latlngs[i][0]) * t,
                    lon: latlngs[i][1] + (latlngs[i + 1][1] - latlngs[i][1]) * t,
                };
            }
            walked += leg;
        }
        const last = latlngs[latlngs.length - 1];
        return { lat: last[0], lon: last[1] };
    }

    // Where the latest edit happened, from two snapshots of project_data
    // tracks: the first vertex whose coordinates differ, a vertex inserted or
    // removed, or — when the geometry is unchanged — the profile point that
    // moved, located along the line by its chainage. Null when nothing
    // locatable changed (a removed track, a metadata edit).
    function findEditedNode(previousTracks, nextTracks) {
        const prev = previousTracks || [];
        const next = nextTracks || [];
        for (let t = 0; t < next.length; t++) {
            const nextTrack = next[t] || {};
            const prevTrack = prev[t];
            const nextLatlngs = nextTrack.latlngs || [];
            if (!prevTrack) {
                // A whole new track: look at its far end, where drawing goes on.
                const last = nextLatlngs[nextLatlngs.length - 1];
                return last ? { lat: last[0], lon: last[1] } : null;
            }
            const prevLatlngs = prevTrack.latlngs || [];
            const shared = Math.min(prevLatlngs.length, nextLatlngs.length);
            for (let i = 0; i < shared; i++) {
                if (prevLatlngs[i][0] !== nextLatlngs[i][0]
                    || prevLatlngs[i][1] !== nextLatlngs[i][1]) {
                    return { lat: nextLatlngs[i][0], lon: nextLatlngs[i][1] };
                }
            }
            if (nextLatlngs.length !== prevLatlngs.length) {
                // Insert or delete past the shared prefix: the edit is at the
                // first differing position, clamped into the surviving line.
                const at = Math.min(shared, nextLatlngs.length - 1);
                const node = nextLatlngs[at];
                return node ? { lat: node[0], lon: node[1] } : null;
            }
            const edited = editedProfilePoint(prevTrack, nextTrack);
            if (edited) return chainageToLatLng(nextLatlngs, edited.dM);
        }
        return null;
    }

    // The chainage of a profile edit: a PVI that moved, appeared or vanished —
    // matched by position in metres, because the stripe identifies nodes by
    // chainage, not by index.
    function editedProfilePoint(prevTrack, nextTrack) {
        const prevPvis = prevTrack.verticalProfile?.pvis || [];
        const nextPvis = nextTrack.verticalProfile?.pvis || [];
        const byChainage = new Map(prevPvis.map((pvi) => [Math.round(pvi.dM), pvi]));
        for (const pvi of nextPvis) {
            const before = byChainage.get(Math.round(pvi.dM));
            if (!before || before.elevAslM !== pvi.elevAslM || before.locked !== pvi.locked) {
                return { dM: pvi.dM };
            }
            byChainage.delete(Math.round(pvi.dM));
        }
        const removed = byChainage.values().next().value;
        return removed ? { dM: removed.dM } : null;
    }


    // The nearest point on any track to a clicked spot, with its distance —
    // how a map click decides whether it was aimed at the line. Equirectangular
    // locally: at click scales the error is negligible.
    function nearestOnTracks(tracks, lat, lon) {
        const mPerDegLat = 111320;
        const mPerDegLon = 111320 * Math.cos((lat * Math.PI) / 180);
        let best = null;
        for (const track of tracks || []) {
            const pts = track.latlngs || [];
            for (let i = 0; i + 1 < pts.length; i++) {
                const ax = (pts[i][1] - lon) * mPerDegLon;
                const ay = (pts[i][0] - lat) * mPerDegLat;
                const bx = (pts[i + 1][1] - lon) * mPerDegLon;
                const by = (pts[i + 1][0] - lat) * mPerDegLat;
                const dx = bx - ax;
                const dy = by - ay;
                const lengthSq = dx * dx + dy * dy;
                const t = lengthSq > 0 ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / lengthSq)) : 0;
                const px = ax + t * dx;
                const py = ay + t * dy;
                const distanceM = Math.hypot(px, py);
                if (!best || distanceM < best.distanceM) {
                    best = {
                        distanceM,
                        lat: pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t,
                        lon: pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t,
                    };
                }
            }
        }
        return best;
    }

    const api = { findEditedNode, chainageToLatLng, editedProfilePoint, nearestOnTracks };


    // ---- page wiring (skipped entirely under node) ---------------------------
    if (typeof document === 'undefined') return api;

    // How close the small window comes to the spot being worked on: metres of ground per pixel, and
    // for a viewer without a scale the distance that is about the same.
    const WINDOW_SCALE = 0.7;
    const FOCUS_DISTANCE_M = 260;
    // The 3D mode opens looking north, from a height at which streets and buildings both read.
    const FIRST_LOOK = Object.freeze({ bearing: 0, tilt: 50 });
    // Interaction-aware pacing. Streaming every hover position into the iframe made IT the load:
    // each focus can reselect tiles and rebuild geometry, and that GPU churn janked the parent's
    // own pointer. So focus is sent on a TRAILING debounce (the spot where the pointer settles),
    // and the heavier project sync runs only in pointer-quiet gaps, from an idle callback.
    const FOCUS_SETTLE_MS = 220;
    const SYNC_QUIET_MS = 350;
    // A viewer put away keeps its picture ready for this long, then frees the graphics card.
    const KEEP_HIDDEN_MS = 5 * 60 * 1000;
    // A viewer that has not said anything about its view for this long is not going to draw it.
    const GIVE_UP_MS = 90 * 1000;
    // On the way back to the flat map the viewer says when it is above it; it is not waited for longer.
    const LANDING_MS = 3000;

    const runtime = () => window.__TRANSIT_RUNTIME_CONFIG__ || {};
    const byId = id => document.getElementById(id);

    let panel = null;
    let iframe = null;
    let size = null;            // null: put away; 'window' beside the profile; 'full' over the map
    // What the viewer still has to draw before it is seen: 'look', the view as it will be looked at;
    // then 'above', the same place from straight above, like the flat map it takes over from.
    let waiting = null;
    let asked = 0;              // the number of the last view that was waited for
    let giveUpTimer = null;
    let loaded = null;          // how much of the awaited view has come, in percent, once the viewer says
    // While 3D comes down to the flat map, which is the page's again already and lies under it:
    // { flat: that map's view, timer }.
    let landing = null;
    let viewer = null;          // the viewer in the frame, as the city's configuration lists it
    let viewerOrigin = '';
    let viewerReady = false;
    let pollTimer = null;
    let putAwayTimer = null;
    let windowStyle = null;     // where the small window was dragged and stretched to
    let lastSerialized = '';
    let lastTracks = null;
    let lastFocusKey = '';
    let lastState = '';
    let lastPointerAt = 0;
    let focusTimer = null;
    let pendingFocus = null;
    let syncQueued = false;
    // The flat map's view that 3D was last sent, and where 3D has gone since: moved by somebody, or
    // to a spot that was pointed at.
    let sentView = '';
    // The working project's tracks, lines and stations in the order 3D knows them by.
    let sentIds = { track: [], line: [], station: [] };
    let movedView = null;
    let look = { ...FIRST_LOOK };

    // 3D is over the whole map and seen. While it still loads, and from the moment it is left, the
    // page is the flat map's.
    const isFull = () => size === 'full' && !waiting && !landing;
    // Only a viewer with the second contract takes a camera and says where it looks.
    const takesState = () => window.ViewerLink.takesState(viewer);
    const notePointer = () => { lastPointerAt = performance.now(); };

    // The viewer for the proposal as it stands, seen from here; null when the city has none.
    function viewerForProject() {
        const points = window.ViewerLink.projectPoints(project);
        const { lat, lng } = map.getCenter();
        const viewers = runtime().city?.proposalViewers;
        const holdsAll = window.ViewerLink.pickViewer(viewers, size === 'full' || !points.length ? [...points, [lat, lng]] : points);
        return holdsAll && window.ViewerLink.viewerEmbedAddress(holdsAll, window.location, window.__transitI18n.currentLanguage) ? holdsAll : null;
    }

    // Why there is no 3D here, and the planner's own 3D where the city has it.
    function noViewerTitle() {
        const { t } = window.__transitI18n;
        return [t('noProposalViewerHint'), runtime().capabilities?.station3d === true ? t('plannerOwn3dHint') : ''].filter(Boolean).join(' ');
    }

    // Pixels of the map under the page's panels. In a phone's 3D mode the menu covers all of it.
    function insets() {
        if (size !== 'full') return { left: 0, top: 0, right: 0, bottom: 0 };
        const phone = window.matchMedia('(max-width: 768px)').matches;
        const shown = element => element && !element.classList.contains('hidden') && element.offsetParent !== undefined && element.offsetHeight > 0;
        const fromBottom = element => (shown(element) ? Math.max(0, window.innerHeight - element.getBoundingClientRect().top) : 0);
        const objects = byId('civilObjectsPanel');
        const menu = !phone && document.body.classList.contains('sidebar-open') ? byId('controls').offsetWidth + 10 : 0;
        const toolbar = byId('mapActionToolbar').getBoundingClientRect();
        // What is selected opens over a phone's map, from its top or from its bottom.
        const sheet = byId('selectionSheet');
        const above = phone && shown(sheet) && sheet.getBoundingClientRect().top < window.innerHeight / 4;
        return {
            left: 0,
            top: Math.round(Math.max(toolbar.height && toolbar.top < window.innerHeight / 2 ? toolbar.bottom : 0, above ? sheet.getBoundingClientRect().bottom : 0)),
            right: Math.round(Math.max(menu, !phone && shown(objects) ? objects.offsetWidth : 0)),
            bottom: Math.round(Math.max(fromBottom(byId('elevationDock')), ...(phone ? [fromBottom(objects), above ? 0 : fromBottom(sheet)] : []))),
        };
    }

    const EXISTING = { tram: 'tram', rail: 'train' };
    function vehicles() {
        const shown = window.simClock.vehiclesShown();
        return {
            designs: shown,
            existing: shown ? Object.keys(EXISTING).filter(name => EXISTING_NETWORKS[name].level() === 2).map(name => EXISTING[name]) : [],
        };
    }

    function send(message) {
        if (viewerReady) iframe.contentWindow.postMessage(message, viewerOrigin);
    }

    const sendClock = () => send({ type: 'viewer:state', clock: { seconds: window.simClock.getSimTimeSec(), speed: window.simClock.getSpeedMultiplier() } });

    // What is selected, as 3D knows it: its place in the project that was sent. Null for nothing, and
    // for what 3D does not draw.
    function selectedIn3d() {
        const { type, id, ref } = selectedObject || {};
        const kind = type === 'train' ? 'line' : type;
        const index = sentIds[kind]?.indexOf(type === 'train' ? ref.line.id : id) ?? -1;
        if (index < 0) return null;
        return { kind: type, index, ...(type === 'train' ? { train: ref.line.trains.indexOf(ref.train) } : {}) };
    }

    // Which line a click on a track means: the only one that runs there. Where several do the track is
    // selected, whose panel lists them.
    const LINE_REACH_M = 15;
    function lineAt(lat, lon) {
        const there = project.lines.filter((line) => {
            const latlngs = getLineProfileLatLngs(line);
            return latlngs && nearestOnTracks([{ latlngs }], lat, lon)?.distanceM < LINE_REACH_M;
        });
        return there.length === 1 ? there[0] : null;
    }

    // A click in 3D selects as one on the flat map does, and the same panel shows it.
    function onPick(picked) {
        if (!isFull()) {
            if (picked?.kind === 'station') sendFocus(picked.lat, picked.lon);
            return;
        }
        if (currentMode !== 'explore') return;
        const { kind, index, train, lat, lon, x, y } = picked || {};
        const find = (list, ids) => list.find(({ id }) => id === ids[index]);
        const line = kind === 'train' ? find(project.lines, sentIds.line) : kind === 'track' ? lineAt(lat, lon) : null;
        const at = picked && L.latLng(lat, lon);
        const before = insets();
        const object = kind === 'station' ? find(project.stations, sentIds.station) : line || (kind === 'track' ? find(project.tracks, sentIds.track) : null);
        if (!object) deselectObject();
        else if (line?.trains?.[train]) selectObject('train', line.trains[train].id, { train: line.trains[train], line }, at);
        else selectObject(line ? 'line' : kind, object.id, object, at);
        // It is in sight already, so 3D stays where it is, unless what opened covers the place.
        lastFocusKey = pointedFocus()?.key || lastFocusKey;
        syncState();
        if (object && covers({ x, y }, before)) sendFocus(lat, lon);
    }

    // Whether a place clicked in 3D is under what has opened since. 3D's middle is the middle of what
    // the panels leave free, so it moves as they open; before: what they covered at the click.
    const CLEAR_PX = 24;
    function covers({ x, y }, before) {
        const { top, bottom } = insets();
        const sheet = byId('selectionSheet').getBoundingClientRect();
        const nowY = y + (top - before.top - (bottom - before.bottom)) / 2;
        return (sheet.width > 0 && x < sheet.right + CLEAR_PX && nowY < sheet.bottom + CLEAR_PX) || nowY > window.innerHeight - bottom - CLEAR_PX;
    }

    // What is drawn over the project in 3D, as switched under Map symbols.
    const marks = () => ({ stationNames: byId('toggle3dStationNames').checked, lines: byId('toggle3dLines').checked });

    // What the panels cover, which vehicles run, what is drawn over the project and what is selected, when it has changed.
    function syncState() {
        const covered = insets();
        for (const [side, pixels] of Object.entries(covered)) panel.style.setProperty(`--view-3d-covered-${side}`, `${pixels}px`);
        const state = { insets: covered, vehicles: vehicles(), marks: marks(), selected: selectedIn3d() };
        const serialized = JSON.stringify(state);
        if (!viewerReady || serialized === lastState) return;
        lastState = serialized;
        send({ type: 'viewer:state', ...state });
    }

    function flatView() {
        const { lat, lng } = map.getCenter();
        return { lat, lon: lng, zoom: map.getZoom() };
    }

    // 3D goes to where the flat map is.
    function sendView(facing = look) {
        const flat = flatView();
        sentView = JSON.stringify(flat);
        movedView = null;
        const view = window.MapCamera.toViewer(flat, insets());
        if (!takesState()) {
            send({ type: 'reljef:focus', lat: view.lat, lon: view.lon, distanceM: view.metresPerPixel * window.innerHeight });
        } else {
            send({ type: 'viewer:state', cut: true, view: { ...view, ...facing } });
        }
    }

    // Everything the viewer is to show: on its arrival, and when it is brought out again. Where to
    // look comes first, so that it loads that place and no other.
    function sendAll() {
        lastState = '';
        syncState();
        sendClock();
        if (size === 'window') firstFocus();
        // The small window is enlarged where it is, and shows more around it.
        else if (movedView && takesState()) send({ type: 'viewer:state', cut: true, view: movedView });
        else sendView();
        lastFocusKey = pointedFocus()?.key || '';
        syncProject();
        // A viewer that frames each proposal it is given is told again.
        if (size === 'full' && !takesState()) sendView();
        askWhenDrawn();
    }

    // Nothing of the viewer is seen until it has drawn what it was asked for: the flat map stays
    // under a spinner on 3D, the small window shows a spinner of its own.
    function wait() {
        waiting = 'look';
        panel.classList.add('is-waiting');
        panel.inert = true;
        loaded = null;
        keepWaiting();
    }

    // A slow connection is waited for as long as pieces of the view keep coming.
    function keepWaiting() {
        clearTimeout(giveUpTimer);
        giveUpTimer = setTimeout(() => giveUp('viewerNotLoaded'), GIVE_UP_MS);
    }

    function onComing(share) {
        keepWaiting();
        if (!Number.isFinite(share)) return;
        loaded = Math.max(loaded ?? 0, Math.min(99, Math.round(share * 100)));
        refreshSwitch();
    }

    // The next try starts from nothing.
    function giveUp(reason) {
        putAway();
        discard();
        showToast(window.__transitI18n.t(reason), true);
    }

    function askWhenDrawn() {
        if (!viewerReady || !waiting) return;
        // A viewer of the first contract does not say: it is seen once it runs.
        if (takesState()) send({ type: 'viewer:state', whenDrawn: ++asked });
        else reveal();
    }

    function onDrawn() {
        // Taking over from the flat map, 3D begins like it and then rises, so the eye can follow.
        if (size === 'full' && waiting === 'look' && !movedView) {
            waiting = 'above';
            sendView({ bearing: 0, tilt: 0 });
            askWhenDrawn();
            return;
        }
        const rises = waiting === 'above';
        reveal();
        if (rises) send({ type: 'viewer:state', view: look });
    }

    function stopWaiting() {
        waiting = null;
        clearTimeout(giveUpTimer);
        panel.classList.remove('is-waiting');
        panel.inert = false;
    }

    function reveal() {
        stopWaiting();
        if (isFull()) window.gameReplay?.close();
        document.body.classList.toggle('is-3d', isFull());
        changed();
    }

    // The flat map goes to where 3D was moved to.
    function takeViewBack() {
        if (!movedView) return;
        const { lat, lon, zoom } = window.MapCamera.toMap(movedView, insets());
        movedView = null;
        map.setView([lat, lon], zoom, { animate: false });
    }

    // Back to the flat map the way it came: 3D turns north and looks straight down, at the scale of
    // the flat map, and then gives way to it.
    function land() {
        landing = {};
        clearTimeout(focusTimer);
        pendingFocus = null;
        takeViewBack();
        const flat = flatView();
        landing.flat = JSON.stringify(flat);
        iframe.inert = true;
        document.body.classList.remove('is-3d');
        if (takesState()) {
            const view = { ...window.MapCamera.toViewer(flat, insets()), bearing: 0, tilt: 0 };
            send({ type: 'viewer:state', view, whenThere: ++asked });
            landing.timer = setTimeout(fadeAway, LANDING_MS);
        } else fadeAway();
        changed();
    }

    function fadeAway() {
        const landed = landing;
        clearTimeout(landed.timer);
        panel.classList.add('is-leaving');
        Promise.allSettled(panel.getAnimations().map(({ finished }) => finished))
            .then(() => { if (landing === landed) putAway(); });
    }

    function stopLanding() {
        if (!landing) return;
        clearTimeout(landing.timer);
        landing = null;
        iframe.inert = false;
        panel.classList.remove('is-leaving');
    }

    // 3D is wanted again before it was gone.
    function riseAgain() {
        stopLanding();
        sentView = JSON.stringify(flatView());
        reveal();
        if (takesState()) send({ type: 'viewer:state', view: look });
    }

    // Loads a viewer into the frame. The new page announces itself when it is
    // ready, and everything is sent to it then.
    function showViewer(candidate) {
        viewer = candidate;
        const url = window.ViewerLink.viewerEmbedAddress(candidate, window.location, window.__transitI18n.currentLanguage);
        viewerOrigin = new URL(url, window.location.href).origin;
        viewerReady = false;
        forgetSent();
        wait();
        panel.dataset.places = takesState() ? 'itself' : 'beside';
        iframe.src = url;
    }

    function forgetSent() {
        lastSerialized = lastState = lastFocusKey = '';
        lastTracks = null;
        clearTimeout(focusTimer);
        pendingFocus = null;
    }

    function workingPayload() {
        const projectData = buildCanonicalProjectData();
        const name = byId('projectNameLabel')?.textContent?.trim();
        // Station names as the page shows them: a name nobody has changed is saved in Croatian.
        const { translateText } = window.__transitI18n;
        const stations = (projectData?.stations || []).map(station => (station.name ? { ...station, name: translateText(station.name) } : station));
        return { id: 'draft', author_name: name || 'Radna verzija', project_data: { ...projectData, tracks: projectData?.tracks || [], stations } };
    }

    // Beside the profile the view comes close to the spot; over the whole map it keeps its height.
    function sendFocus(lat, lon) {
        const metresPerPixel = isFull() ? (movedView || window.MapCamera.toViewer(flatView(), insets())).metresPerPixel : WINDOW_SCALE;
        movedView = { lat, lon, metresPerPixel };
        if (takesState()) send({ type: 'viewer:state', view: movedView });
        else send({ type: 'reljef:focus', lon, lat, distanceM: FOCUS_DISTANCE_M });
        if (isFull()) scheduleAddress();
    }

    // Trailing debounce: the LAST pointed spot wins, once pointing pauses.
    function scheduleFocus(focus) {
        pendingFocus = focus;
        clearTimeout(focusTimer);
        focusTimer = setTimeout(() => {
            if (!pendingFocus) return;
            sendFocus(pendingFocus.lat, pendingFocus.lon);
            lastFocusKey = pendingFocus.key;
            pendingFocus = null;
        }, FOCUS_SETTLE_MS);
    }

    // A map click aimed at the line (within this many metres of it) drives
    // the focus to the nearest point ON the line.
    const MAP_CLICK_SNAP_M = 400;
    let mapClickFocus = null;

    function onMapClick(event) {
        const hit = nearestOnTracks(project?.tracks, event.latlng.lat, event.latlng.lng);
        if (hit && hit.distanceM <= MAP_CLICK_SNAP_M) {
            mapClickFocus = { key: `m:${hit.lat.toFixed(5)}:${hit.lon.toFixed(5)}`, lat: hit.lat, lon: hit.lon };
        }
    }

    // The editing spot the user has POINTED AT, in priority order: the profile,
    // the vertex whose popup is open, a freshly inserted vertex, the selected
    // station. These are transit.js/route-edit.js top-level bindings — classic
    // scripts share one global lexical scope, so they are readable here without
    // any instrumentation of the editor.
    function pointedFocus() {
        // The stripe drives first: transit.js already mirrors the strip
        // pointer onto the map as elevationHoverMarker, live during drags
        // too — its position IS "the part of the track being pointed at".
        if (elevationHoverMarker) {
            const at = elevationHoverMarker.getLatLng();
            return { key: `h:${at.lat.toFixed(5)}:${at.lng.toFixed(5)}`, lat: at.lat, lon: at.lng };
        }
        if (mapClickFocus) return mapClickFocus;
        if (activeVertexSelection?.track) {
            const { track, vertexIndex } = activeVertexSelection;
            const node = track.latlngs?.[vertexIndex];
            if (node) return { key: `v:${project.tracks.indexOf(track)}:${vertexIndex}`, lat: node[0], lon: node[1] };
        }
        if (freshVertex) {
            const node = project.tracks.find(track => track.id === freshVertex.trackId)?.latlngs?.[freshVertex.vertexIndex];
            if (node) return { key: `f:${freshVertex.trackId}:${freshVertex.vertexIndex}`, lat: node[0], lon: node[1] };
        }
        if (selectedObject?.type === 'station' && selectedObject.ref?.latlng) {
            const [lat, lon] = selectedObject.ref.latlng;
            return { key: `s:${selectedObject.id}`, lat, lon };
        }
        return null;
    }

    // The cheap per-tick half: notice what is being pointed at, and queue the
    // heavy sync for a quiet moment. Never does serialization work itself.
    function tick() {
        if (landing) return;
        syncState();
        if (!viewerReady) return;
        // Under the flat map 3D loads what that shows, not what is pointed at on it.
        const pointed = !(waiting && size === 'full') && pointedFocus();
        if (pointed && pointed.key !== lastFocusKey && pointed.key !== pendingFocus?.key) scheduleFocus(pointed);
        if (syncQueued || performance.now() - lastPointerAt < SYNC_QUIET_MS) return;
        syncQueued = true;
        const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 60));
        idle(() => { syncQueued = false; if (size && viewerReady && !landing) syncProject(); }, { timeout: 700 });
    }

    // The heavy half: serialize the working project, ship it if it changed,
    // and locate the edit for the fallback focus. Runs idle-time only.
    function syncProject() {
        const payload = workingPayload();
        const serialized = JSON.stringify(payload.project_data);
        if (serialized === lastSerialized) return;
        // The edit may have taken the line out of this viewer's area, or
        // back into a better one's.
        const fitting = viewerForProject();
        if (fitting && fitting.id !== viewer.id) {
            showViewer(fitting);
            return;
        }
        send({ type: 'reljef:project', payload });
        const ids = list => list.map(({ id }) => id);
        const at = ({ latlng }) => latlng.join();
        const stationAt = new Map(project.stations.map(station => [at(station), station.id]));
        sentIds = { track: ids(project.tracks), line: ids(project.lines), station: payload.project_data.stations.map(station => stationAt.get(at(station))) };
        syncState();
        // The small window follows the work; over the whole map the camera is the reader's.
        const edited = size === 'window' && lastTracks && !pendingFocus && findEditedNode(lastTracks, payload.project_data.tracks);
        if (edited) scheduleFocus({ key: '', lat: edited.lat, lon: edited.lon });
        lastSerialized = serialized;
        lastTracks = payload.project_data.tracks;
    }

    // The small window's first spot: what is pointed at, else the far end of the line drawn last.
    function firstFocus() {
        const pointed = pointedFocus();
        const last = project.tracks.at(-1)?.latlngs?.at(-1);
        if (pointed) lastFocusKey = pointed.key;
        if (pointed) sendFocus(pointed.lat, pointed.lon);
        else if (last) sendFocus(last[0], last[1]);
    }

    function onMessage(event) {
        if (event.origin !== viewerOrigin || event.source !== iframe?.contentWindow) return;
        const { type, view, picked, whenDrawn, whenThere, share } = event.data || {};
        if (type === 'reljef:ready') {
            viewerReady = true;
            sendAll();
        } else if (type === 'viewer:drawn') {
            if (waiting && whenDrawn === asked) onDrawn();
        } else if (type === 'viewer:coming') {
            if (waiting && whenDrawn === asked) onComing(share);
        } else if (type === 'viewer:there') {
            if (landing && whenThere === asked) fadeAway();
        } else if (type === 'viewer:stuck') {
            // Without a number the viewer could not even start.
            if (waiting && whenDrawn === undefined) giveUp('viewerNotLoaded');
            else if (waiting && whenDrawn === asked) giveUp('viewerNoData');
        } else if (type === 'viewer:view' && !waiting && !landing && [view?.lat, view?.lon, view?.metresPerPixel].every(Number.isFinite)) {
            movedView = view;
            look = { bearing: view.bearing, tilt: view.tilt };
            if (isFull()) scheduleAddress();
        } else if (type === 'viewer:pick' && !waiting && !landing) {
            onPick(picked);
        } else if (type === 'viewer:leave' && isFull()) {
            showMap();
        }
    }

    // The address says where 3D looks, as it does for the flat map; browsers limit how often it may change.
    let addressTimer = null;
    function scheduleAddress() {
        clearTimeout(addressTimer);
        addressTimer = setTimeout(syncMapViewToUrl, 250);
    }

    function build() {
        panel = document.createElement('div');
        panel.className = 'view-3d';
        panel.hidden = true;
        panel.innerHTML = `
            <div class="view-3d-header">
                <h3>3D pregled</h3>
                <div class="view-3d-tools">
                    <button type="button" class="view-3d-tool view-3d-enlarge" aria-label="Povećaj" title="Povećaj">
                        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9.5 2.5h4v4M13.5 2.5l-4.5 4.5M6.5 13.5h-4v-4M2.5 13.5l4.5-4.5"/></svg>
                    </button>
                    <button type="button" class="view-3d-tool view-3d-close" aria-label="Zatvori" title="Zatvori">
                        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>
                    </button>
                </div>
            </div>
            <iframe class="view-3d-frame" title="3D prikaz karte" allow="fullscreen"></iframe>`;
        iframe = panel.querySelector('iframe');
        panel.querySelector('.view-3d-close').addEventListener('click', putAway);
        panel.querySelector('.view-3d-enlarge').addEventListener('click', () => show('full'));
        makeDraggable(panel.querySelector('.view-3d-header'), panel);
        // Among the map's own layers: over its tiles and lines, under its scale and credit. What
        // is done to it is not done to the map.
        L.DomEvent.disableClickPropagation(panel);
        L.DomEvent.disableScrollPropagation(panel);
        // Whoever reaches for the flat map while 3D comes down to it gets it at once.
        panel.addEventListener('click', () => { if (landing) putAway(); });
        map.getContainer().append(panel);
        window.addEventListener('message', onMessage);
    }

    // Shows the 3D view at a size; false when there is no viewer for this place.
    function show(next) {
        if (landing && next === 'full') {
            riseAgain();
            return true;
        }
        if (landing) putAway();
        if (size === next) return true;
        // Leaflet reports the end of a move here, which is not yet one under 3D.
        if (next === 'full') map.stop();
        const before = size;
        const wasFull = isFull();
        size = next;
        const candidate = viewerForProject();
        if (!candidate) {
            size = before;
            return false;
        }
        if (!panel) build();
        clearTimeout(putAwayTimer);
        if (next === 'full') {
            sentView = JSON.stringify(flatView());
            windowStyle = panel.getAttribute('style');
            panel.removeAttribute('style');
        } else if (before === 'full') {
            if (wasFull) takeViewBack();
            panel.setAttribute('style', windowStyle || '');
        }
        panel.dataset.size = next;
        panel.hidden = false;
        wait();
        document.body.classList.remove('is-3d');
        if (candidate.id !== viewer?.id) showViewer(candidate);
        else if (viewerReady) sendAll();
        if (!before) {
            mapClickFocus = null;
            map.on('click', onMapClick);
            window.addEventListener('pointermove', notePointer, { capture: true, passive: true });
            window.addEventListener('pointerdown', notePointer, { capture: true, passive: true });
            pollTimer = setInterval(tick, POLL_MS);
        }
        changed();
        return true;
    }

    function putAway() {
        if (!size) return;
        if (isFull()) takeViewBack();
        stopLanding();
        movedView = null;
        // The 3D mode has no place of its own to remember; the small window keeps the one it was given.
        if (size === 'full') panel.setAttribute('style', windowStyle || '');
        size = null;
        stopWaiting();
        panel.hidden = true;
        document.body.classList.remove('is-3d');
        clearInterval(pollTimer);
        clearTimeout(focusTimer);
        pendingFocus = null;
        map.off('click', onMapClick);
        window.removeEventListener('pointermove', notePointer, { capture: true });
        window.removeEventListener('pointerdown', notePointer, { capture: true });
        // Removing the iframe is what actually frees the embedded WebGL
        // context and its GPU memory; hiding it only stops the drawing.
        putAwayTimer = setTimeout(discard, KEEP_HIDDEN_MS);
        changed();
    }

    function discard() {
        clearTimeout(putAwayTimer);
        window.removeEventListener('message', onMessage);
        panel.remove();
        panel = iframe = viewer = null;
        viewerReady = false;
        forgetSent();
    }

    // The flat map again, where 3D was left; or 3D is not waited for any longer.
    function showMap() {
        if (isFull()) land();
        else if (size === 'full' && !landing) putAway();
    }

    // Drawing and editing are done on the flat map; only heights are, in the strip, beside 3D.
    let staying = false;
    const leaveToEdit = () => { if (!staying) showMap(); };
    function stayDuring(startEditing) {
        staying = true;
        try { startEditing(); } finally { staying = false; }
    }

    function changed() {
        refreshSwitch();
        ensureTrainAnimationLoop();
        syncMapViewToUrl();
    }

    // Dragging by the header, so the panel goes wherever it is least in the
    // way — it deliberately has no backdrop and takes no focus.
    function makeDraggable(handle, box) {
        let start = null;
        handle.addEventListener('pointerdown', (event) => {
            // Its buttons are pressed, not dragged.
            if (event.target.closest('button')) return;
            start = { x: event.clientX, y: event.clientY, rect: box.getBoundingClientRect() };
            handle.setPointerCapture(event.pointerId);
        });
        handle.addEventListener('pointermove', (event) => {
            if (!start) return;
            box.style.left = `${start.rect.left + event.clientX - start.x}px`;
            box.style.top = `${start.rect.top + event.clientY - start.y}px`;
            box.style.right = 'auto';
        });
        handle.addEventListener('pointerup', () => { start = null; });
    }

    // 2D | 3D above the map, and the profile's own button for the small window. Greyed, with the
    // reason, where no viewer has ground.
    const switchButtons = [...document.querySelectorAll('#mapViewSwitch [data-map-view]')];
    const windowButton = byId('openReliefPreview');
    const ownTitles = new Map();

    function refreshSwitch() {
        for (const button of switchButtons) {
            button.setAttribute('aria-pressed', String((button.dataset.mapView === '3d') === isFull()));
            const busy = button.dataset.mapView === '3d' && size === 'full' && Boolean(waiting);
            button.setAttribute('aria-busy', String(busy));
            if (busy && loaded !== null) button.dataset.loaded = loaded;
            else delete button.dataset.loaded;
        }
        const candidate = viewerForProject();
        const unavailable = !size && !candidate;
        for (const button of [switchButtons.at(-1), windowButton]) {
            // Read when first needed, after i18n.js has translated the page.
            if (!ownTitles.has(button)) ownTitles.set(button, button.title);
            // The profile's buttons rest while it loads (transit.js); the reason holds beyond that.
            const loading = button === windowButton && byId('elevationDock').classList.contains('is-loading');
            if (unavailable) button.dataset.unavailable = '';
            else delete button.dataset.unavailable;
            button.disabled = unavailable || loading;
            const title = unavailable ? noViewerTitle()
                : button.getAttribute('aria-busy') === 'true' ? `${window.__transitI18n.t('viewerLoading')}${loaded === null ? '' : ` ${loaded} %`}`
                : button === windowButton ? ownTitles.get(button)
                    : `${window.ViewerLink.viewerLabel(candidate || viewer, window.__transitI18n.currentLanguage)} (3)`;
            if (button.title !== title) button.title = title;
        }
    }

    for (const button of switchButtons) {
        button.addEventListener('click', () => (button.dataset.mapView === '3d' ? show('full') : showMap()));
    }
    windowButton.addEventListener('click', () => show('window'));

    // The flat map has moved, by the planner under 3D (to a chosen track, a search) or by anybody
    // while 3D loads: 3D goes there.
    // Leaflet also says so after a move of nothing.
    map.on('moveend', () => {
        if (landing) {
            // It has gone somewhere else than where 3D comes down.
            if (landing.flat && landing.flat !== JSON.stringify(flatView())) putAway();
            return;
        }
        if (size !== 'full' || !viewerReady || JSON.stringify(flatView()) === sentView) return;
        sendView();
        if (waiting) {
            waiting = 'look';
            loaded = null;
            askWhenDrawn();
        }
    });
    window.simClock.onChange(() => { if (size) sendClock(); });
    setInterval(() => {
        const dock = byId('elevationDock');
        if (size === 'window' && dock.classList.contains('hidden')) putAway();
        refreshSwitch();
    }, 800);

    Object.assign(api, {
        isFull,
        leaveToEdit,
        showMap,
        stayDuring,
        toggle: () => (size === 'full' && !landing ? showMap() : show('full')),
        // Opens 3D as a link asks for it.
        open({ bearing, tilt }) {
            if (Number.isFinite(bearing)) look.bearing = bearing;
            if (Number.isFinite(tilt)) look.tilt = tilt;
            return show('full');
        },
        // What the address holds while 3D is over the map or on its way there, else null.
        view() {
            if (size !== 'full' || landing) return null;
            return { ...(movedView && !waiting ? window.MapCamera.toMap(movedView, insets()) : flatView()), look: { ...look } };
        },
    });
    // A link to 3D opens once its project is on the map.
    if (linkedLook) initialProjectLoadPromise.finally(() => api.open(linkedLook));
    return api;
}));
