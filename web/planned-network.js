// What of the drawn network is open, what is being built and what is only planned. Without a budget everything drawn is
// open. In a game with a budget everything is drawn as a plan, dashed on the map, and built section by section. A section
// is paid for when work on it starts and opens when it is done (build-time.js says how long that takes). The build ledger
// (city-finance.js) knows which is which; section-plan.js knows what a section covers and where a track may be cut.
// Loads before transit.js and shares the page's globals with it, as budget-game.js does.
'use strict';

const isBudgetGame = () => Boolean(window.cityFinance?.getState().budgetConstrained);
const isBuilt = object => !buildLedger || buildLedger.isBuilt(object);
// Paid for: open, or being built.
const isOrdered = object => !buildLedger || buildLedger.isOrdered(object);
const networkObjects = () => [...project.tracks, ...project.stations, ...project.transferLinks];
const hasPlannedParts = () => networkObjects().some(object => !isOrdered(object));
const hasUnopenedParts = () => networkObjects().some(object => !isBuilt(object));
const openStations = () => project.stations.filter(isBuilt);
const linkEnds = link => [_stationById.get(link.stationIdA), _stationById.get(link.stationIdB)];

// ─── The network as section-plan.js reads it ────────────────────────────────
const trackLengthM = track => trackVertexChainages(track).at(-1) || 0;
function sectionNetwork() {
    const index = new Map(project.tracks.map((track, at) => [track.id, at]));
    const byId = new Map(project.tracks.map(track => [track.id, track]));
    return {
        tracks: project.tracks.map(track => ({ latlngs: track.latlngs, levels: track.levels, gauge: track.gauge, lengthM: trackLengthM(track) })),
        stations: project.stations.map(station => ({ trackIndex: index.get(station.trackId),
            dM: byId.has(station.trackId) ? trackChainageAtLatLng(byId.get(station.trackId), ...station.latlng) : 0 })),
    };
}

// Where a track may be parted: level, on a full level and clear of its curves, so both parts still join and still curve alike.
function cutTest(track) {
    const chainages = trackVertexChainages(track);
    const curves = buildTrackCurvePlan(track.latlngs, track.gauge).turns.filter(Boolean)
        .map(turn => [chainages[turn.vertexIndex], turn.tangentM]);
    const levelAt = dM => {
        const point = nearestPointOnTrack(track, ...latLngAtChainage(track, dM));
        return getContinuousTrackLevel(track, point.segmentIndex, point.t);
    };
    return dM => curves.every(([at, tangentM]) => Math.abs(at - dM) > tangentM + 1)
        && isFullTrackLevel(levelAt(dM)) && [dM - 2, dM + 2].every(near => levelAt(near) === levelAt(dM));
}

// The section through these stations and over these whole tracks: { stretches: Map(track → [[from, to], …]), stations,
// links }, or null when no track joins two of the stations.
function sectionOf(chosenStations, wholeTracks = []) {
    const { tracks, stations } = sectionNetwork();
    const spans = window.__sectionPlan.route(tracks, stations, chosenStations.map(station => project.stations.indexOf(station)));
    if (!spans) return null;
    const stretches = new Map();
    for (const [trackIndex, list] of spans) {
        const track = project.tracks[trackIndex], { lengthM } = tracks[trackIndex];
        const onTrack = project.stations.flatMap((station, at) => (stations[at].trackIndex === trackIndex
            ? [{ dM: stations[at].dM, halfSpanM: stationProfileHalfSpanM(station) }] : []));
        const around = { lengthM, stations: onTrack, mayCut: cutTest(track),
            freeStart: isTrackEndpointFree(track, 0), freeEnd: isTrackEndpointFree(track, track.latlngs.length - 1) };
        stretches.set(track, isOrdered(track) && hasPlannedParts() ? list
            : window.__sectionPlan.mergeSpans(list.map(span => window.__sectionPlan.wholeStretch(span, around))));
    }
    for (const track of wholeTracks) stretches.set(track, [[0, trackLengthM(track)]]);
    const covered = project.stations.filter((station, at) => (stretches.get(project.tracks[stations[at].trackIndex]) || [])
        .some(([from, to]) => stations[at].dM >= from - 1 && stations[at].dM <= to + 1));
    const inSection = [...new Set([...chosenStations, ...covered])];
    const links = project.transferLinks.filter(link => {
        const ends = linkEnds(link);
        return ends.some(station => inSection.includes(station)) && ends.every(station => inSection.includes(station) || (isBudgetGame() && isOrdered(station)));
    });
    return { stretches, stations: inSection, links };
}

// The structures under a track, with their prices.
function trackObjects(track) {
    const rates = PRICING_API.getObjectRates(track.gauge, activePricing), overrides = currentObjectCostOverrides();
    return PRICING_API.detectTrackObjects(pricingTrackView(track))
        .map(object => ({ ...object, costEur: window.__civilObjects.objectCostEur(object, rates, overrides) }));
}

// What the section costs and how many days it takes. In a game that is what is left to build of it, with a first train
// for each line it opens.
function sectionQuote(section) {
    const game = isBudgetGame(), counts = object => !game || !isOrdered(object);
    const stretches = [...section.stretches].filter(([track]) => counts(track));
    const lengthM = stretches.reduce((sum, [, spans]) => sum + spans.reduce((total, [from, to]) => total + to - from, 0), 0);
    let trackEur = 0;
    const metres = {};
    for (const [track, spans] of stretches) {
        const objects = trackObjects(track);
        for (const [from, to] of spans) {
            trackEur += window.__sectionPlan.costBetween(objects, from, to);
            window.__sectionPlan.lengthsBetween(objects, from, to, metres);
        }
    }
    const stations = section.stations.filter(counts), links = section.links.filter(counts);
    const factor = game ? gameFactor('trackCost') : 1;
    const runs = (line, withSection) => lineRun(line, buildLineStationStops(line), { counts: isOrdered, section: withSection });
    const opened = game ? project.lines.filter(line => !(line.trains || []).length && !lineFleet(line).ordered && !runs(line, null) && runs(line, section)) : [];
    const priced = objects => objects.reduce((sum, object) => sum + (object.cost || 0), 0);
    const parts = { trackEur: trackEur * factor, stationsEur: priced(stations) * factor, linksEur: priced(links) * factor,
        trainsEur: opened.reduce((sum, line) => sum + trainPriceEur(line), 0) };
    // A station stands on built track, or on track this section builds.
    const grounded = stations.every(station => {
        const track = project.tracks.find(item => item.id === station.trackId);
        return !track || isOrdered(track) || section.stretches.has(track);
    });
    const days = Math.round((game ? gameFactor('buildTime') : 1) * window.BuildTime.days({ metres, transfers: links.map(link => link.linkType),
        stations: stations.map(station => ({ depot: station.stationType === 'depot', kind: getStationStructureKind(project.tracks.find(item => item.id === station.trackId), station) })) }));
    return { ...parts, days, lengthM, stations: stations.length, opened, grounded,
        totalEur: Object.values(parts).reduce((sum, eur) => sum + eur, 0), nothingLeft: !stretches.length && !stations.length && !links.length };
}

// ─── The lines on what is built ─────────────────────────────────────────────
// Where a line's trains run: null for its whole length, false while no two of its stations are joined, else { fromM,
// toM, stops } on its longest open part. `counts` says what of the network to go by, and a `section` counts as well.
function lineRun(line, stops, { counts = isBuilt, section = null } = {}) {
    const stationBuilt = station => counts(station) || Boolean(section?.stations.includes(station));
    const stations = stops.map(stop => _stationById.get(stop.stationId));
    if (counts === isBuilt && !hasUnopenedParts()) return null;
    const network = sectionNetwork();
    const legBuilt = (a, b) => {
        const spans = window.__sectionPlan.route(network.tracks, network.stations, [a, b].map(station => project.stations.indexOf(station)));
        return Boolean(spans) && [...spans].every(([trackIndex, list]) => {
            const track = project.tracks[trackIndex], added = section?.stretches.get(track) || [];
            return counts(track) || list.every(([from, to]) => added.some(([start, end]) => start <= from + 1 && end >= to - 1));
        });
    };
    const part = window.__sectionPlan.runningPart(stops.map((stop, at) => ({ offsetM: stop.offsetMeters, built: stationBuilt(stations[at]) })),
        stations.slice(1).map((station, at) => legBuilt(stations[at], station)));
    if (!part.stops.length) return false;
    const wholeLine = part.stops.length === stops.length;
    return { fromM: wholeLine ? 0 : part.fromM, toM: wholeLine ? Infinity : part.toM, stops: part.stops.map(at => stops[at]) };
}

// The stops a line's trains call at now. Remembers on the line where they run (stepPlannerTrain turns them there).
function runningLineStops(line) {
    const stops = buildLineStationStops(line);
    line.run = lineRun(line, stops);
    if (line.run === false) return [];
    if (!line.run) return stops;
    for (const train of line.trains || []) train.distanceMeters = Math.max(line.run.fromM, Math.min(line.run.toM, train.distanceMeters));
    return line.run.stops;
}

// ─── How it looks on the map ────────────────────────────────────────────────
// Everything drawn for an object: its own shape and the markings that belong to it.
const networkLayers = () => [
    ...project.tracks.map(track => [track, [track.layer, track.hitLayer, track.decorGroup, track.stationEnvelopeGroup]]),
    ...project.stations.map(station => [station, [station.markerLayer, station.catchmentLayer]]),
    ...project.transferLinks.map(link => [link, [link.layer]]),
];
function eachLayerElement(layer, visit) {
    if (!layer) return;
    if (layer.eachLayer) layer.eachLayer(child => eachLayerElement(child, visit));
    else if (layer.getElement?.()) visit(layer.getElement());
}
// The plan is dashed, and what is being built is in the colour of works. The replay leaves out what work had not started on.
let plannedLookShown = false;
function syncPlannedLook() {
    const replayed = Boolean(window.gameReplay?.isOpen?.()), day = shownDay();
    const special = Boolean(buildLedger) && (replayed || hasUnopenedParts());
    if (!special && !plannedLookShown) return;
    plannedLookShown = special;
    for (const [object, layers] of networkLayers()) {
        const started = !buildLedger || buildLedger.startOf(object) <= day, open = !buildLedger || buildLedger.dayOf(object) <= day;
        for (const layer of layers) {
            eachLayerElement(layer, element => {
                element.classList.toggle('is-planned', !started && !replayed);
                element.classList.toggle('is-not-built', !started && replayed);
                element.classList.toggle('is-in-works', started && !open);
            });
        }
    }
}

// ─── Building ───────────────────────────────────────────────────────────────
// The day up to which openings show in the lines and on the map.
let openedThrough = 0;
// Something opened, work started, or everything became a plan: lines, map, money and reach follow.
function afterBuiltChange() {
    openedThrough = budgetDay();
    rebuildStationIndex();
    for (const line of project.lines) {
        if (line.stationIds?.length >= 2) updateLineStationStopsFromIds(line);
        else updateLineStationStops(line);
    }
    if (typeof PassengerDemand !== 'undefined') PassengerDemand.invalidateGravityCache();
    _lastDemandResult = null;
    updateDemandLabels();
    updateTracksListUI();
    updateProjectSummary();
    refreshBuiltReach();
    syncUgtPlans();
}

// Whatever was finished by today opens, and the trains ordered with it start.
function openFinishedWorks() {
    const today = budgetDay(), since = Math.min(openedThrough, today);
    const opened = networkObjects().filter(object => { const day = buildLedger.dayOf(object); return day > since && day <= today; });
    if (opened.length) {
        afterBuiltChange();
        startOrderedTrains();
        window.worksProgress.opened(opened);
    }
    openedThrough = today;
}

// The day a line could first run: its second station opened. A fast calendar notices it later.
const lineOpeningDay = line => Math.min(budgetDay(), lineStops(line).map(station => buildLedger.dayOf(station)).sort((a, b) => a - b)[1] ?? budgetDay());

function startOrderedTrains() {
    const ready = project.lines.filter(line => lineFleet(line).ordered && line.run !== false);
    syncTrainDays();
    for (const line of ready) {
        const fleet = lineFleet(line), count = fleet.ordered;
        fleet.ordered = 0;
        for (let train = 0; train < count; train += 1) {
            if (addTrainToLine(line, line.stationStops[0]?.offsetMeters || 0)) fleet.trainDays.push(lineOpeningDay(line));
        }
    }
    if (ready.length) updateProjectSummary();
}

// Parts a track at the ends of the stretches and gives back the pieces that lie in them.
function carveTrack(track, spans) {
    const lengthM = trackLengthM(track);
    const cuts = [...new Set(spans.flat())].filter(dM => dM > 1 && dM < lengthM - 1).sort((a, b) => b - a);
    const pieces = [];
    let rest = track, end = lengthM;
    for (const cut of cuts) {
        const parted = splitTrackAtPoint(rest, ...latLngAtChainage(rest, cut));
        if (!parted) continue;
        pieces.push({ track: parted.trackB, middle: (cut + end) / 2 });
        rest = parted.trackA;
        end = cut;
    }
    pieces.push({ track: rest, middle: end / 2 });
    return pieces.filter(({ middle }) => spans.some(([from, to]) => middle > from && middle < to)).map(piece => piece.track);
}

function buildSection(section) {
    const quote = sectionQuote(section);
    if (quote.nothingLeft || !quote.grounded || !canAfford(quote.totalEur)) return false;
    setMode('explore');
    const tracks = [...section.stretches].filter(([track]) => !isOrdered(track)).flatMap(([track, spans]) => carveTrack(track, spans));
    for (const object of [...tracks, ...section.stations, ...section.links]) {
        if (!isOrdered(object)) buildLedger.setDay(object, budgetDay() + quote.days, budgetDay());
    }
    for (const line of quote.opened) lineFleet(line).ordered = 1;
    // Undoing past this point would take the ground from under what is paid for.
    clearRouteEditUndoHistory();
    afterBuiltChange();
    startOrderedTrains();
    const cost = formatCost(quote.totalEur), opens = gameDateLabel(budgetDay() + quote.days);
    setStatusMessage(quote.days ? ui(`Work has started for ${cost}. It opens in ${opens.toLowerCase()}.`, `Radovi su počeli, cijena ${cost}. Otvaranje: ${opens}.`)
        : ui(`Built for ${cost}.`, `Izgrađeno za ${cost}.`));
    window.worksProgress.refresh();
    return true;
}

// ─── Whom the built stations reach ──────────────────────────────────────────
// The project's coverage is for everything drawn; while part of it is only planned the game counts the rest by itself.
let builtReach = null;
let builtReachRequest = 0;
async function refreshBuiltReach() {
    const request = ++builtReachRequest;
    if (!hasUnopenedParts()) {
        builtReach = null;
        return;
    }
    const stations = openStations(), minutes = getCurrentWalkMinutes();
    if (builtReach && window.__networkReach.matches(builtReach, stations, minutes)) return;
    const reach = await computeCoverageStats(stations);
    if (request === builtReachRequest) builtReach = reach;
}
const reachedToday = () => {
    const reach = hasUnopenedParts() ? builtReach : lastCoverage;
    return { residents: reach?.uniquePopulation || 0, jobs: reach?.uniqueJobs || 0 };
};
