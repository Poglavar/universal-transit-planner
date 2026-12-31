// The budget game on the planner page: what the lines earn and cost, what stands on the map and was paid for, and the
// UGT plans around them. The rules live in city-finance.js, ugt-plan.js and land-values.js; this file feeds them the
// project and puts their answers on the map. It loads before transit.js and shares the page's globals with it.
'use strict';

const gameParam = key => window.cityFinance?.param(key) ?? window.__gameParams.valueOf(null, key);
const gameFactor = key => gameParam(key) / 100;
const budgetDay = () => window.cityFinance?.getState().simDaysElapsed ?? 0;
function gameDateLabel(day) {
    const year = 1 + Math.floor(day / 365), month = 1 + Math.min(11, Math.floor(window.__cityFinance.monthOf(day) % 12));
    // It breaks only after the comma, where there is no room for one line.
    return ui(`Year\u00a0${year}, month\u00a0${month}`, `${year}.\u00a0godina, ${month}.\u00a0mjesec`);
}
// The day the map shows: the replay's while it is open, else today.
const shownDay = () => window.gameReplay?.day?.() ?? budgetDay();

window.cityFinance = window.__cityFinance
    ? window.__cityFinance.createController(null, { onChange: () => window.refreshPlayPanel?.() })
    : null;

// ─── What the lines earn and cost ───────────────────────────────────────────
// Where a line's trains call: without its depots and without what is not open yet.
const lineStops = line => (line.stationIds || []).filter(id => line.run == null || line._stationSet?.has(id))
    .map(id => _stationById.get(id)).filter(station => station && station.stationType !== 'depot');
const isLineServed = line => (line.trains || []).length > 0 && lineStops(line).length > 1;

// The served lines as the ridership model and the running costs read them: { line, gauge, stops, offsetsM, ...serviceDay }.
function lineServices() {
    return project.lines.filter(isLineServed).map(line => {
        const called = (line.stationStops || []).map(stop => ({ station: _stationById.get(stop.stationId), offsetM: stop.offsetMeters }))
            .filter(({ station }) => station && station.stationType !== 'depot').sort((a, b) => a.offsetM - b.offsetM);
        const gauge = normalizeGauge(line.gauge), offsetsM = called.map(({ offsetM }) => offsetM);
        return { line, gauge, stops: called.map(({ station }) => station), offsetsM, ...window.LineServices.serviceDay(gauge, offsetsM, line.trains.length) };
    }).filter(({ stops, trainKm }) => stops.length > 1 && trainKm > 0);
}

function getNetworkAnnualOperatingCostEur() {
    if (!window.__cityFinance) return 0;
    return Math.round(gameFactor('runningCost') * window.__cityFinance.computeAnnualOperatingCostEur({
        tracks: project.tracks.filter(isBuilt), stations: openStations(),
        lines: lineServices().map(({ gauge, trainHours, trainKm }) => ({ trainHours, placeKm: trainKm * TRAIN_CAPACITY[gauge] })),
    }));
}

// Residents and jobs of the whole city, which the city's ridership model needs: undefined until they are here, null when
// the city has none or they did not load.
let cityDemand;
let cityDemandRequest = null;
function loadCityDemand() {
    const today = CITY_CONFIG.demand?.today;
    if (cityDemand !== undefined || cityDemandRequest) return cityDemandRequest;
    if (!today || !API_BASE_URL) {
        cityDemand = null;
        return null;
    }
    cityDemandRequest = fetch(`${API_BASE_URL}/buildings/estimate-cells`).then(response => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
    }).then(({ cells }) => { cityDemand = window.DemandModels.fitCity(cells, { ...today, fareEur: CITY_CONFIG.budget.fareEur }); }).catch(error => {
        console.warn('[demand] city data:', error.message);
        cityDemand = null;
        setStatusMessage(ui('City data for ridership did not load, so riders are a rougher estimate. Reload the page to try again.',
            'Gradski podaci za putnike nisu učitani pa je broj putnika grublja procjena. Za novi pokušaj ponovno učitajte stranicu.'), true);
    }).finally(() => window.refreshPlayPanel?.());
    return cityDemandRequest;
}

// Over a whole day, both ways, trains run far from full.
const AVERAGE_TRAIN_LOAD = 0.25;
// Working the riders out takes a moment, so what is on screen may lag behind an edit by this much. The game never does.
const RIDERS_LAG_MS = 700;
let solvedRiders = { key: null, at: 0, perDay: 0 };
let ridersCatchUp = null;
// The riders the lines draw in a day, as far as each line's trains can carry them: the city's ridership model
// (demand-models.js) answers for the lines, their trains, the fare and what plans have added by `day`.
function getNetworkRidersPerDay({ day = budgetDay(), exact = false } = {}) {
    const served = lineServices();
    if (!served.length) return 0;
    loadCityDemand();
    const stations = [...new Set(served.flatMap(({ stops }) => stops))], at = new Map(stations.map((station, index) => [station, index]));
    const round = value => Math.round(value / 50) * 50; // a plan grows a little every month
    const input = {
        added: ugtPlans.filter(plan => plan.timeline).map(plan => {
            plan.centre ||= turf.centroid(turf.featureCollection(plan.effects.plots.map(({ geometry }) => turf.feature(geometry)))).geometry.coordinates;
            const { people, jobs } = window.UgtPlan.change(plan.timeline, planMonth(plan, day));
            return { lat: plan.centre[1], lng: plan.centre[0], people: round(people), jobs: round(jobs) };
        }),
        stations: stations.map(station => ({ lat: station.latlng[0], lng: station.latlng[1], people: PassengerDemand.residentsOf(station), jobs: PassengerDemand.jobsOf(station),
            departures: PassengerDemand.dailyDepartures(station) })),
        links: project.transferLinks.filter(isBuilt).map(linkEnds).filter(ends => ends.every(station => at.has(station))).map(ends => ends.map(station => at.get(station))),
        lines: served.map(({ gauge, stops, offsetsM, headwayMin }) => ({ stops: stops.map(station => at.get(station)), km: offsetsM.map(offsetM => offsetM / 1000),
            minutes: window.LineServices.minutesAlong(gauge, offsetsM), headwayMin })),
        fareEur: gameParam('fareEur'),
    };
    const key = JSON.stringify([Boolean(cityDemand), input]);
    if (key === solvedRiders.key) return solvedRiders.perDay;
    if (!exact && solvedRiders.key && performance.now() - solvedRiders.at < RIDERS_LAG_MS) {
        ridersCatchUp ||= setTimeout(() => { ridersCatchUp = null; window.refreshPlayPanel?.(); }, RIDERS_LAG_MS);
        return solvedRiders.perDay;
    }
    const result = window.DemandModels.solve(CITY_CONFIG.demand?.model, { ...input, city: cityDemand || null });
    const fit = served.map(({ gauge, trainKm }, index) => Math.min(1, trainKm * TRAIN_CAPACITY[gauge] * AVERAGE_TRAIN_LOAD / (result.lines[index].rideKm || 1)));
    // The passengers on the map come in the same numbers.
    for (const station of project.stations) station.rideShare = undefined;
    stations.forEach((station, index) => { station.rideShare = input.stations[index].departures > 0 ? result.stations[index] / input.stations[index].departures : 0; });
    solvedRiders = { key, at: performance.now(), perDay: result.lines.reduce((sum, { boardings }, index) => sum + boardings * fit[index], 0) };
    return solvedRiders.perDay;
}
const getNetworkAnnualFareEur = () => Math.round(getNetworkRidersPerDay() * 365 * gameParam('fareEur'));

// The [lat, lng] of every station a train stops at: the ones that make land near them dearer.
const servedStations = () => [...new Set(project.lines.filter(isLineServed).flatMap(lineStops))].map(station => station.latlng);

// One month of the budget calendar, as the network and the plans stand at its end.
function networkMonth(day) {
    openFinishedWorks();
    updatePlannedDemand(day);
    const plans = ugtPlans.filter(plan => plan.timeline);
    const planned = plans.map(plan => plannedReach(plan, day));
    const sum = field => planned.reduce((total, item) => total + item[field], 0);
    const ridersPerDay = getNetworkRidersPerDay({ day, exact: true });
    return {
        annualFareEur: ridersPerDay * 365 * gameParam('fareEur'), annualOperatingCostEur: getNetworkAnnualOperatingCostEur(), ridersPerDay,
        residents: reachedToday().residents + sum('people'), jobs: reachedToday().jobs + sum('jobs'),
        bills: plans.flatMap(plan => window.UgtPlan.bills(plan.timeline, plan.cid, planMonth(plan, day))),
    };
}

// Moves the game on: months are settled, sections open, plans rise and expropriations end. It waits for the city's data,
// so that a game never depends on how fast they came.
function advanceGame(days) {
    loadCityDemand();
    if (cityDemand === undefined) return;
    const result = window.cityFinance.advance(days, networkMonth);
    openFinishedWorks();
    syncUgtPlans();
    if (result.completedExpropriations.length) {
        syncFinanceParcelOverlays();
        if (selectedObject?.type === 'parcelValuation') {
            highlightFundParcelGeometry(selectedObject.ref);
            renderSelectionSheet();
        }
    }
    window.worksProgress.announce(result.completedExpropriations);
    // Time that has passed can be saved.
    if (saveBtn.disabled && Date.now() >= saveDisabledUntil && saveModal.classList.contains('hidden')
        && !modalConfirm.disabled && hasUnsavedWork()) saveBtn.disabled = false;
}

// ─── Parcels sold and bought ────────────────────────────────────────────────
let financeParcelOverlaysLayer = null;
let fundSelectedParcelLayer = null;

function syncFinanceParcelOverlays() {
    financeParcelOverlaysLayer?.remove();
    financeParcelOverlaysLayer = null;
    const st = window.cityFinance?.getState();
    if (!st) return;
    const day = shownDay();
    const shape = (parcel, state) => L.geoJSON(parcel.geometry, { interactive: false, style: { className: `fund-parcel is-${state}` } });
    const layers = [
        ...st.soldParcels.filter(sale => sale.geometry && sale.soldAtDay <= day).map(sale => shape(sale, 'sold')),
        ...st.expropriations.filter(item => item.geometry && item.startedDay <= day)
            .map(item => shape(item, day >= item.startedDay + item.durationDays ? 'acquired' : 'pending')),
    ];
    if (layers.length) financeParcelOverlaysLayer = L.layerGroup(layers).addTo(map);
}

function clearFundParcelSelection() {
    if (fundSelectedParcelLayer) {
        map.removeLayer(fundSelectedParcelLayer);
        fundSelectedParcelLayer = null;
    }
    if (selectedObject?.type === 'parcelValuation' || selectedObject?.type === 'ugtPlot') {
        deselectObject();
    }
}
window.clearFundParcelSelection = clearFundParcelSelection;

function highlightFundParcelGeometry(parcel) {
    if (fundSelectedParcelLayer) {
        map.removeLayer(fundSelectedParcelLayer);
        fundSelectedParcelLayer = null;
    }
    if (!parcel?.geometry) return;
    const sold = window.cityFinance?.isParcelSold(parcel.parcel_id);
    const exprop = window.cityFinance?.getParcelExpropriation(parcel.parcel_id);
    const color = sold
        ? '#e11d48'
        : exprop?.status === 'completed'
            ? '#16a34a'
            : exprop
                ? '#d97706'
                : parcel.is_sellable
                    ? '#16a34a'
                    : parcel.is_public
                        ? '#475569'
                        : '#d97706';
    const fillColor = sold ? '#fb7185' : color;
    const fillOpacity = sold ? 0.72 : 0.38;
    fundSelectedParcelLayer = L.geoJSON(parcel.geometry, {
        style: {
            color,
            weight: 3.5,
            fillColor,
            fillOpacity,
        },
        interactive: false,
    }).addTo(map);
}

// A cadastral parcel's prices at the game's settings, with the stations as they are now.
const fundParcelPrices = parcel => window.LandValues.parcelPrices(parcel, gameParam, servedStations(), turf);

// Where a land price is not the assessed one, it says so.
const landBasisLabel = basis => (basis === 'nearby' ? ui('from nearby land', 'prema okolnom zemljištu') : basis === 'estimate' ? ui('estimate', 'procjena') : '');

// ─── What stands on the map and was paid for ────────────────────────────────
// The trains of a line, bought and sold as one priced object. Each remembers the day it was bought. Those `ordered` with
// a section are paid for and start when it opens.
const lineFleets = new WeakMap();
const trainPriceEur = line => Math.round((window.__cityFinance?.COSTS.trainEur[normalizeGauge(line.gauge)] ?? 0) * gameFactor('trainCost'));
function lineFleet(line) {
    if (!lineFleets.has(line)) {
        lineFleets.set(line, { isFleet: true, trainDays: [], ordered: 0, get cost() { return ((line.trains || []).length + this.ordered) * trainPriceEur(line); } });
    }
    return lineFleets.get(line);
}

const buildLedger = window.__cityFinance?.createBuildLedger({
    today: budgetDay,
    // In a game with a budget, drawing makes a plan. Trains are bought, and a transfer between built stations is built at once.
    bornPlanned: object => isBudgetGame() && !object.isFleet && !(object.linkType && linkEnds(object).every(station => station && isBuilt(station))),
    priceOf: object => (object.isFleet ? object.cost : (object.cost || 0) * gameFactor('trackCost')),
}) ?? null;

function getBudgetObjects() {
    return [...project.tracks, ...project.stations, ...project.transferLinks, ...project.lines.map(lineFleet)];
}

function syncTrainDays() {
    for (const line of project.lines) {
        const { trainDays } = lineFleet(line), count = (line.trains || []).length;
        while (trainDays.length < count) trainDays.push(budgetDay());
        trainDays.length = count;
    }
}

const openPlay = () => ({ label: ui('Open Play →', 'Otvori Igru →'), onClick: () => window.setSidebarMode?.('play') });

// Brings the budget in line with what stands on the map. Runs with every project
// summary, so building, undo, removal and a dearer alignment all count the same.
let pendingBudgetCheck = null;
let paidRouteEdit = null; // the newest editing step the budget has accepted
function settleBuildBudget() {
    if (!buildLedger || !window.cityFinance) return;
    syncTrainDays();
    syncPlannedLook();
    const before = window.cityFinance.getState();
    const spentEur = window.cityFinance.setBuildSpend(
        buildLedger.settle(getBudgetObjects(), { charge: before.budgetConstrained }),
    );
    if (pendingBudgetCheck) {
        pendingBudgetCheck.spentEur += spentEur;
        return;
    }
    // An edit records its undo step before or after it is priced, but always in
    // one go, so the check waits until the edit is complete.
    pendingBudgetCheck = { cashEur: before.cashEur, spentEur };
    queueMicrotask(checkBuildBudget);
}

// An edit the budget cannot pay for is taken back. What gets dearer later, when
// the terrain under a route arrives, has already been built and is owed.
function checkBuildBudget() {
    const { cashEur: cashBeforeEur, spentEur } = pendingBudgetCheck;
    pendingBudgetCheck = null;
    const { cashEur } = window.cityFinance.getState();
    const unpaid = spentEur > 0 && cashEur < -1;
    const edit = routeEditUndoHistory.peek();
    if (unpaid && edit && edit !== paidRouteEdit && undoLastRouteEdit(edit, { quiet: true })) {
        setStatusMessage(ui(
            `Not enough budget: the change costs ${formatCost(spentEur)}, available ${formatCost(Math.max(0, cashBeforeEur))}. It was undone.`,
            `Nedovoljno sredstava: izmjena stoji ${formatCost(spentEur)}, raspoloživo ${formatCost(Math.max(0, cashBeforeEur))}. Izmjena je poništena.`,
        ), true, openPlay());
        return;
    }
    paidRouteEdit = edit;
    if (unpaid && cashBeforeEur >= 0) {
        setStatusMessage(ui(
            'The budget is overdrawn. Nothing new can be built until it is positive again.',
            'Proračun je u minusu. Nova gradnja nije moguća dok ponovno ne bude u plusu.',
        ), true, openPlay());
    }
}

// The price of these objects changed without anything being built: other unit
// prices, or a project whose terrain arrived after it was opened.
function keepPaidBuildCosts(objects) {
    if (buildLedger) for (const object of objects) buildLedger.setPaid(object);
}

// Starts a game: its first day, its opening budget, and everything drawn is a plan to be built as money allows.
async function startBudget() {
    const { started, infiniteMoney } = window.cityFinance.getState();
    const opening = formatCost(gameParam('openingEur'));
    if (started && !infiniteMoney && !await askConfirm(ui(
        `The balance returns to ${opening} in year 1, and everything drawn becomes a plan again. Loans, land sales, expropriations and all earnings are erased.`,
        `Stanje se vraća na ${opening} u 1. godini, a sve nacrtano ponovno postaje plan. Brišu se krediti, prodaje zemljišta, izvlaštenja i sva zarada.`,
    ), { title: ui('Start over?', 'Početi ispočetka?'), confirmLabel: ui('Start over', 'Počni ispočetka'), cancelLabel: ui('Cancel', 'Odustani') })) return false;
    window.cityFinance.start();
    for (const object of [...project.tracks, ...project.stations, ...project.transferLinks]) buildLedger.plan(object);
    for (const line of project.lines) {
        stopLineTrain(line);
        Object.assign(lineFleet(line), { trainDays: [], ordered: 0 });
        buildLedger.setPaid(lineFleet(line), 0);
    }
    for (const plan of ugtPlans) plan.startDay = 0;
    savedBudgetDay = 0;
    clearRouteEditUndoHistory();
    window.simClock.playYears();
    afterBuiltChange();
    syncFinanceParcelOverlays();
    markProjectDirty();
    setStatusMessage(ui(`You have ${opening}. Choose a first section to build.`, `Imate ${opening}. Odaberite prvu dionicu za gradnju.`));
    return true;
}

// Back to money without limit: everything drawn stands, and the game is no longer ranked.
async function stopBudget() {
    if (!await askConfirm(ui(
        'Everything drawn counts as built and money is no longer counted. This game leaves the ranking for good.',
        'Sve nacrtano smatra se izgrađenim, a novac se više ne broji. Ova igra trajno izlazi s ljestvice.',
    ), { title: ui('Play without a budget?', 'Igrati bez proračuna?'), confirmLabel: ui('Continue without it', 'Nastavi bez njega'), cancelLabel: ui('Cancel', 'Odustani') })) return false;
    const idle = project.lines.filter(line => line.run === false);
    for (const line of idle) lineFleet(line).ordered = 0;
    window.cityFinance.stop();
    for (const object of [...project.tracks, ...project.stations, ...project.transferLinks]) {
        if (!isBuilt(object)) buildLedger.setDay(object, budgetDay(), Math.min(budgetDay(), buildLedger.startOf(object)));
    }
    afterBuiltChange();
    for (const line of idle) if (!line.trains.length) addTrainToLine(line, line.stationStops[0]?.offsetMeters || 0);
    updateProjectSummary();
    return true;
}

function setGameParam(key, value) {
    if (!window.cityFinance.setParam(key, value)) return;
    // A new price is for what is built from now on.
    if (key === 'trackCost' || key === 'trainCost') keepPaidBuildCosts(getBudgetObjects());
    syncUgtPlans();
    markProjectDirty();
    refreshSelectedObjectDetails();
}

function buyTrain(line, offset) {
    if (line.run === false) {
        setStatusMessage(ui('Build a section of this line first.', 'Najprije izgradite dionicu ove linije.'), true);
        return false;
    }
    if (!canAffordTrain(line) || !addTrainToLine(line, offset)) return false;
    settleBuildBudget();
    // The author's own change of the fleet is a change of the proposal: Save must open.
    markProjectDirty();
    if (window.cityFinance?.getState().budgetConstrained) {
        setStatusMessage(ui(`Train bought for ${formatCost(trainPriceEur(line))}.`, `Vlak kupljen za ${formatCost(trainPriceEur(line))}.`));
    }
    return true;
}

function canAfford(costEur) {
    if (!window.cityFinance) return true;
    const res = window.cityFinance.canAfford(costEur);
    if (res.ok) return true;
    setStatusMessage(
        ui(
            `Not enough budget (needs ${formatCost(res.requiredEur)}, available ${formatCost(res.availableEur)}). Sell city land or borrow.`,
            `Nedovoljno sredstava u proračunu (treba ${formatCost(res.requiredEur)}, raspoloživo ${formatCost(res.availableEur)}). Prodajte gradsko zemljište ili podignite kredit.`,
        ),
        true,
        openPlay(),
    );
    return false;
}
const canAffordTrain = line => canAfford(trainPriceEur(line));
// Tracks and stations, at the planner's own price for them.
const canAffordBuild = costEur => canAfford(costEur * gameFactor('trackCost'));

// Years of budget that passed since the project was opened or saved are unsaved
// work, though nothing on the map changed. A few seconds of simulation are not.
const UNSAVED_BUDGET_DAYS = 30;
let savedBudgetDay = 0;
function hasUnsavedWork() {
    if (projectDirty) return true;
    const state = window.cityFinance?.getState();
    return Boolean(state && !state.infiniteMoney && project.tracks.length > 0 && projectLifecyclePolicy().canEdit
        && state.simDaysElapsed - savedBudgetDay >= UNSAVED_BUDGET_DAYS);
}

// ─── Neighbourhood plans (UGT) ──────────────────────────────────────────────
// Published plans, each on its own land. A plan's months count on the budget calendar from the day it was added.
const ugtApiUrl = () => CITY_CONFIG.providers?.ugtApiUrl || null;
let ugtPlans = []; // { cid, startDay, land, effects, priced, cityPlots, timeline, layers, plotLayers, buildingLayers }
let ugtPlanFromUrl = window.UgtPlan.cidOf(new URLSearchParams(window.location.search).get('ugtPlan'));
const planMonth = (plan, day) => (day - plan.startDay) / window.UgtPlan.DAYS_PER_MONTH;

function removeUgtPlan(plan) {
    if (selectedObject?.type === 'ugtPlot') deselectObject();
    plan.layers?.remove();
    ugtPlans = ugtPlans.filter(other => other !== plan);
    syncUgtPlans();
}

function clearUgtPlans() {
    for (const plan of [...ugtPlans]) removeUgtPlan(plan);
}

function drawUgtPlan(plan) {
    const { plots, publicLand, buildings } = plan.effects;
    const shape = (item, className) => L.geoJSON(item.geometry, { pane: UGT_PLAN_PANE, interactive: false, style: { className } });
    plan.layers = L.layerGroup(publicLand.map(item => shape(item, `ugt-plan-land is-${item.kind}`))).addTo(map);
    plan.plotLayers = new Map(plots.map(plot => [plot.key, shape(plot, 'ugt-plan-plot').addTo(plan.layers)]));
    plan.buildingLayers = buildings.map(building => ({ layer: shape(building, 'ugt-plan-building').addTo(plan.layers), phase: null }));
}

// The clicked plot's borders, above the plan's buildings.
function highlightUgtPlot(plot) {
    fundSelectedParcelLayer = L.geoJSON(plot.geometry, {
        pane: UGT_PLAN_PANE, interactive: false, style: { className: 'ugt-plan-selected' },
    }).addTo(map);
}

function showUgtPlanOnMap(plan) {
    const bounds = L.featureGroup([...plan.buildingLayers.map(({ layer }) => layer), ...plan.plotLayers.values()]).getBounds();
    if (bounds.isValid()) map.fitBounds(bounds, { maxZoom: 16, paddingBottomRight: [sidebarOpen && !mobileSidebarMedia.matches ? 395 : 50, 50] });
}

// Who owns the plan's land and what land costs there. Any service that keeps the contract can answer for prices.
const landServices = () => ({
    pricesUrl: CITY_CONFIG.providers?.landPricesUrl || (API_BASE_URL ? `${API_BASE_URL}/land/prices` : null),
    holdingsUrl: API_BASE_URL ? `${API_BASE_URL}/land/holdings` : null,
});

// `land` comes with a saved game, so it is played on at the prices it was played at.
async function openUgtPlan({ cid, startDay, land }) {
    if (!ugtApiUrl()) return null;
    // Known from the start, so a project saved before the answer arrives keeps its plan.
    const plan = { cid, startDay, land: window.LandValues.read(land), effects: null, buildingLayers: [], plotLayers: new Map(), layers: null };
    ugtPlans.push(plan);
    window.refreshPlayPanel?.();
    try {
        const { effects, error } = await window.UgtPlan.load(ugtApiUrl(), cid);
        if (error) throw new Error(error);
        plan.land ||= await window.LandValues.load(landServices(), effects);
        if (!ugtPlans.includes(plan)) return null;
        if (ugtPlans.some(other => other !== plan && other.effects && window.UgtPlan.overlap(effects, other.effects, turf))) throw new Error('overlap');
        plan.effects = effects;
    } catch (error) {
        if (!ugtPlans.includes(plan)) return null;
        plan.error = error.message;
        window.refreshPlayPanel?.();
        setStatusMessage(error.message === 'missing'
            ? ui('That UGT plan was not found. Publish it in UGT first.', 'Taj UGT plan nije pronađen. Prvo ga objavite u UGT-u.')
            : error.message === 'overlap'
                ? ui('That plan stands on the same land as a plan already added.', 'Taj plan zauzima isto zemljište kao plan koji je već dodan.')
                : ui('The UGT plan could not be loaded. Try again.', 'UGT plan nije učitan. Pokušajte ponovno.'), true);
        return null;
    }
    drawUgtPlan(plan);
    syncUgtPlans();
    return plan;
}

// The city's plots, their prices and the building months, brought up to date when land is sold, a station
// opens or a setting changes.
function priceUgtPlan(plan) {
    const { soldPlots, soldParcels, expropriations, params } = window.cityFinance.getState();
    const sold = soldPlots.filter(plot => plot.planCid === plan.cid);
    const stations = servedStations();
    const key = JSON.stringify([plan.startDay, sold.length, soldParcels.length, expropriations.length, params, stations]);
    if (key === plan.pricedKey) return;
    plan.pricedKey = key;
    plan.priced = window.LandValues.value(plan.effects, plan.land, gameParam, stations, turf);
    const soldAt = new Map(sold.map(plot => [plot.key, plot]));
    // Land sold with the plan stays the plan's, whatever parcels were sold beside it.
    plan.cityPlots = window.UgtPlan.cityPlots(plan.priced, soldParcels, turf).map(plot => ({ ...plot, sale: soldAt.get(plot.key) || null }));
    plan.timeline = window.UgtPlan.timeline(window.UgtPlan.withPurchases(plan.priced, soldParcels, expropriations, turf), plan.cityPlots,
        new Map(sold.map(plot => [plot.key, planMonth(plan, plot.soldAtDay)])));
}

// The residents and jobs of the plans' finished buildings, in the walking areas of the stations.
function updatePlannedDemand(day) {
    const plans = ugtPlans.filter(plan => plan.timeline);
    let changed = false;
    for (const station of project.stations) {
        let people = 0, jobs = 0;
        for (const plan of plans) {
            const change = window.UgtPlan.change(window.UgtPlan.reach(plan.timeline, station.catchmentPolygon, turf), planMonth(plan, day));
            people += change.people;
            jobs += change.jobs;
        }
        if ((station.plannedPopulation || 0) === people && (station.plannedJobs || 0) === jobs) continue;
        station.plannedPopulation = people;
        station.plannedJobs = jobs;
        changed = true;
    }
    if (changed && typeof PassengerDemand !== 'undefined') PassengerDemand.invalidateGravityCache();
    return changed;
}

// The plan's finished residents and jobs that the project's stations reach, each building once.
function plannedReach(plan, day) {
    if (!plan.timeline) return { people: 0, jobs: 0 };
    return window.UgtPlan.reachedByAny(plan.timeline, openStations().map(station => station.catchmentPolygon).filter(Boolean), planMonth(plan, day), turf);
}

const setPathClass = (layer, name, on) => layer.eachLayer(path => path.getElement()?.classList.toggle(name, on));

// The plans as they stand on the day shown: before it is added a plan is not on the map.
function drawUgtPlansAt(day) {
    for (const plan of ugtPlans.filter(item => item.timeline)) {
        const month = planMonth(plan, day), present = day >= plan.startDay;
        const soldBy = new Map(plan.cityPlots.map(plot => [plot.key, plot.sale ? plot.sale.soldAtDay <= day : false]));
        plan.layers.eachLayer(layer => setPathClass(layer, 'is-not-built', !present));
        for (const [key, layer] of plan.plotLayers) setPathClass(layer, 'is-for-sale', soldBy.get(key) === false);
        for (const [index, entry] of plan.buildingLayers.entries()) {
            const phase = window.UgtPlan.phase(plan.timeline.buildings[index], month);
            if (phase === entry.phase) continue;
            if (entry.phase) setPathClass(entry.layer, `is-${entry.phase}`, false);
            setPathClass(entry.layer, `is-${phase}`, true);
            entry.phase = phase;
        }
    }
}

// Bring the stations, the map and the panel to the plans' present day.
function syncUgtPlans() {
    for (const plan of ugtPlans) if (plan.effects) priceUgtPlan(plan);
    if (updatePlannedDemand(budgetDay()) && selectedObject?.type === 'station') refreshSelectedObjectDetails();
    drawUgtPlansAt(shownDay());
    window.refreshPlayPanel?.();
}

function sellUgtPlots(plan, plots) {
    const { ok, count, totalEur } = window.cityFinance.sellPlanPlots(plan.cid, plots);
    if (!ok) return;
    syncUgtPlans();
    markProjectDirty();
    setStatusMessage(count === 1
        ? ui(`Plot sold for ${formatCost(totalEur)}. Building can start.`, `Parcela prodana za ${formatCost(totalEur)}. Gradnja može početi.`)
        : ui(`${count} plots sold for ${formatCost(totalEur)}. Building can start.`, `Prodano parcela: ${count}, za ${formatCost(totalEur)}. Gradnja može početi.`));
}

function ugtPlotAt(latlng) {
    const point = turf.point([latlng.lng, latlng.lat]);
    for (const { cid, timeline } of ugtPlans) {
        const plot = timeline?.plots.find(item => turf.booleanPointInPolygon(point, item.geometry));
        if (plot) return { id: `${cid}/${plot.key}`, cid, key: plot.key, geometry: plot.geometry };
    }
    return null;
}

// A plot as it is now: its plan, its prices, and the city's part of it if there is one.
function ugtPlotNow({ cid, key }) {
    const plan = ugtPlans.find(item => item.cid === cid);
    return { plan, plot: plan?.timeline?.plots.find(item => item.key === key), cityPlot: plan?.cityPlots?.find(item => item.key === key) };
}

const isUgtPlanLand = geometry => ugtPlans.some(plan => plan.timeline?.plots.some(plot => window.UgtPlan.overlapM2(plot.geometry, geometry, turf) > 1));

function ugtPlanSummary(plan) {
    const { cid, effects, error, timeline, cityPlots } = plan;
    const href = CITY_CONFIG.providers?.ugtUrl ? new URL(`plans/${cid}`, CITY_CONFIG.providers.ugtUrl).href : null;
    if (!timeline) return { cid, href, error, loading: !error };
    const sum = (plots, field) => plots.reduce((total, plot) => total + plot[field], 0);
    const sold = cityPlots.filter(plot => plot.sale), unsold = cityPlots.filter(plot => !plot.sale);
    const land = cityPlots.length ? { plots: cityPlots.length, areaM2: sum(cityPlots, 'areaM2'), todayEur: sum(cityPlots, 'todayEur'), planEur: sum(cityPlots, 'priceEur'),
        sold: sold.length, soldEur: sold.reduce((total, plot) => total + plot.sale.priceEur, 0), unsold: unsold.length, unsoldEur: sum(unsold, 'priceEur') } : null;
    const paid = window.cityFinance.getState().planCharges.find(item => item.planCid === cid);
    // What was paid, and with it what is still to come at today's prices.
    const bill = (type, field, paidEur = 0) => {
        const totalEur = paidEur + timeline.publicLand.reduce((total, item) => total + (paid?.settled[type].has(item.key) ? 0 : item[field] || 0), 0);
        return totalEur ? { totalEur, paidEur } : null;
    };
    return { cid, href, title: effects.title, totals: effects.totals, land,
        progress: window.UgtPlan.progress(timeline, Math.max(0, budgetDay() - plan.startDay)), reached: plannedReach(plan, budgetDay()),
        estimated: effects.plots.some(({ key }) => ['nearby', 'estimate'].includes(plan.land.plots[key]?.basis)),
        works: bill('works', 'costEur', paid?.worksEur), purchase: bill('purchase', 'purchaseEur', paid?.purchaseEur) };
}

// The plans published in UGT for this city, asked for once, when the panel first shows them. Their sizes follow.
let publishedUgtPlans = null;
function publishedPlans() {
    if (!publishedUgtPlans) {
        publishedUgtPlans = { plans: null, sizes: new Map(), failed: false };
        window.UgtPlan.published(ugtApiUrl(), CITY_CONFIG.id).then(plans => {
            publishedUgtPlans.plans = plans;
            void window.UgtPlan.sizes(ugtApiUrl(), plans).then(sizes => {
                publishedUgtPlans.sizes = sizes;
                window.refreshPlayPanel?.();
            });
        }, error => {
            console.warn('[ugt] published plans:', error.message);
            publishedUgtPlans.failed = true;
        }).finally(() => window.refreshPlayPanel?.());
    }
    return publishedUgtPlans;
}

const ugtPlanOf = cid => ugtPlans.find(plan => plan.cid === cid);
window.ugtPlanView = {
    available: () => Boolean(ugtApiUrl()),
    published: publishedPlans,
    async add(cid) {
        const refusal = ugtPlanOf(cid) ? ui('That plan is already in the project.', 'Taj je plan već u projektu.')
                : ugtPlans.length >= window.__gameSave.MAX_PLANS ? ui('This project has as many plans as it can hold.', 'Projekt već ima najveći broj planova.') : null;
        if (refusal) {
            setStatusMessage(refusal, true);
            return false;
        }
        const plan = await openUgtPlan({ cid, startDay: budgetDay() });
        if (plan) {
            showUgtPlanOnMap(plan);
            markProjectDirty();
            return true;
        }
        const failed = ugtPlanOf(cid);
        if (failed?.error) removeUgtPlan(failed);
        return false;
    },
    show: cid => showUgtPlanOnMap(ugtPlanOf(cid)),
    sellAll: cid => sellUgtPlots(ugtPlanOf(cid), ugtPlanOf(cid).cityPlots),
    remove(cid) {
        removeUgtPlan(ugtPlanOf(cid));
        markProjectDirty();
    },
    list: () => ugtPlans.map(ugtPlanSummary),
};

// ─── The game in a saved project (game-save.js) ─────────────────────────────
function saveGame(stations) {
    if (!window.cityFinance || !(window.cityFinance.hasSavedActivity() || ugtPlans.length)) return null;
    const kept = window.__cityFinance.keptDay;
    const built = object => (isOrdered(object) ? { from: kept(buildLedger.startOf(object)), day: kept(buildLedger.dayOf(object)), paidEur: Math.round(buildLedger.paidFor(object)) } : null);
    syncTrainDays();
    return {
        ...window.cityFinance.serialize(),
        built: {
            tracks: project.tracks.map(built), stations: stations.map(built), transferLinks: project.transferLinks.map(built),
            trains: project.lines.map(lineFleet).map(fleet => ({ days: fleet.trainDays.map(Math.floor), paidEur: Math.round(buildLedger.paidFor(fleet)), ...(fleet.ordered && { ordered: fleet.ordered }) })),
        },
        // With what the stations reach of each plan today, for the leaderboard.
        plans: ugtPlans.map(plan => ({ cid: plan.cid, startDay: window.__cityFinance.keptDay(plan.startDay), land: plan.land, ...plannedReach(plan, budgetDay()) })),
    };
}

// `tracks` are the project's in the saved order; a track that failed to open leaves a gap.
function loadGame(game, tracks) {
    if (!window.cityFinance) return;
    window.gameReplay?.close?.();
    const restore = (objects, saved) => objects.forEach((object, index) => {
        if (!object) return;
        if (saved?.[index] === null) return buildLedger.plan(object);
        buildLedger.setDay(object, saved?.[index]?.day ?? 0, saved?.[index]?.from);
        buildLedger.setPaid(object, saved?.[index]?.paidEur ?? 0);
    });
    restore(tracks, game?.built.tracks);
    restore(project.stations, game?.built.stations);
    restore(project.transferLinks, game?.built.transferLinks);
    project.lines.forEach((line, index) => { lineFleet(line).ordered = game?.built.trains[index]?.ordered || 0; });
    restore(project.lines.map(lineFleet), game?.built.trains);
    project.lines.forEach((line, index) => {
        lineFleet(line).trainDays = (line.trains || []).map((_, train) => game?.built.trains[index]?.days[train] ?? 0);
    });
    // The saved cash already has the building taken off. Counting it from the objects keeps a budget
    // saved without their payments (planner 1.9.0 and before) from getting that money back.
    const buildSpendEur = buildLedger.settle(getBudgetObjects(), { charge: false });
    window.cityFinance.loadSnapshot(game && { ...game, ...(game.version === 3 ? {} : { buildSpendEur }) });
    savedBudgetDay = budgetDay();
    if (game) afterBuiltChange();
    syncFinanceParcelOverlays();
    clearUgtPlans();
    for (const plan of game?.plans || []) void openUgtPlan(plan);
    // A plan a link brought along with the project.
    if (ugtPlanFromUrl) void window.ugtPlanView.add(ugtPlanFromUrl);
    ugtPlanFromUrl = null;
}
