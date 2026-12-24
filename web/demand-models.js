// How many people ride the drawn lines. Every model answers the same question in the same form, so one can be tuned or
// swapped for another without touching the game or the map (docs/ridership-model.md).
//
//   solve({ city, added, stations, links, lines, fareEur }) → { lines: [{ boardings, rideKm }], stations: [boardings] }, a day
//
//   city      what fitCity() made of the whole city's residents and jobs, or null
//   added     [{ lat, lng, people, jobs }]: what neighbourhood plans have added by now
//   stations  [{ lat, lng, people, jobs, departures }]: those in service, with their walking area's figures
//   links     [[a, b], …]: transfers on foot between stations, as indices
//   lines     [{ stops: [station index, …], km: […], minutes: […], headwayMin }]: km and minutes from the first stop
//
// Pure UMD module.
(function initDemandModels(root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.DemandModels = api;
})(typeof window !== 'undefined' ? window : globalThis, function demandModelsFactory() {
    'use strict';

    const metresBetween = (a, b) => Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos(a.lat * Math.PI / 180)) * 111320;

    // ─── The four-step model ────────────────────────────────────────────────
    // Trips are made (1), find a destination (2), choose between car, transit, bicycle and walking (3), and take the
    // quickest way over the lines (4). Times are in minutes, money in euros. The parameters are a set published in
    // NCHRP Report 716 (Transportation Research Board, 2012); docs/ridership-model.md gives the table of each.
    const PURPOSES = Object.freeze([
        // Table 4.4 for what attracts trips, 4.5 (Medium MPO 1, a city of Zagreb's size) for how trips thin out with
        // time, 4.8 and 4.11 (Model E) for what time and money weigh.
        Object.freeze({ share: 0.14, perResident: 0, perJob: 1.2, b: -0.81203, c: -0.03715, inVehicle: -0.025, outOfVehicle: -0.050, perEuro: -0.25 }),
        Object.freeze({ share: 0.86, perResident: 0.5, perJob: 2.0, b: -1.95417, c: -0.03135, inVehicle: -0.020, outOfVehicle: -0.060, perEuro: -0.30 }),
    ]);
    const TRAVEL = Object.freeze({
        detour: 1.3, // streets against a straight line
        walkKmh: 4.8, bikeKmh: 14,
        carKmh: 25, carWalkMin: 4, carEuroPerKm: 0.15, // with parking the car and walking from it
        // Today's trams and buses: ZET's mean speed in 2024, a walk to and from the stop, and the wait.
        transitKmh: 16, stopWalkMin: 6, waitMin: 5,
        transferWalkMin: 3, longestWaitMin: 10, longestWalkKm: 1.6, // a mile
        leastTripM: 250, // within one cell
    });
    // How alike the new line and today's transit are to a passenger: 1 not at all, 0 the same thing.
    const TRANSIT_NEST = 0.5;
    // A cell looks at this many of the nearest stations.
    const NEAREST_STATIONS = 6;
    const MODES = Object.freeze(['car', 'transit', 'bike', 'walk']);

    const utility = (purpose, inVehicle, outOfVehicle, euros) => purpose.inVehicle * inVehicle + purpose.outOfVehicle * outOfVehicle + purpose.perEuro * euros;
    // What each way of making a trip of this length is worth without the new lines, before the city's own constants.
    function modeUtilities(purpose, km, fareEur) {
        return {
            car: utility(purpose, km / TRAVEL.carKmh * 60, TRAVEL.carWalkMin, km * TRAVEL.carEuroPerKm),
            transit: utility(purpose, km / TRAVEL.transitKmh * 60, TRAVEL.stopWalkMin + TRAVEL.waitMin, fareEur),
            bike: utility(purpose, 0, km / TRAVEL.bikeKmh * 60, 0),
            walk: utility(purpose, 0, km / TRAVEL.walkKmh * 60, 0),
        };
    }

    // Trips between all cells, by purpose: steps 1 and 2. `trips(purpose, from, row)` fills one row. What a trip depends on
    // besides its ends is its length, so everything about lengths is worked out once for each 50 m.
    const BIN_KM = 0.05;
    const binKm = bin => Math.max(TRAVEL.leastTripM / 1000, (bin + 0.5) * BIN_KM);
    function tripTable(cells, tripsPerResident) {
        const count = cells.length, bins = new Uint16Array(count * count);
        let longest = 0;
        for (let from = 0; from < count; from += 1) {
            for (let to = from; to < count; to += 1) {
                const bin = Math.min(65_535, Math.floor(metresBetween(cells[from], cells[to]) * TRAVEL.detour / 1000 / BIN_KM));
                bins[from * count + to] = bins[to * count + from] = bin;
                longest = Math.max(longest, bin);
            }
        }
        const friction = PURPOSES.map(purpose => Float64Array.from({ length: longest + 1 }, (_, bin) => {
            const minutes = binKm(bin) / TRAVEL.carKmh * 60 + TRAVEL.carWalkMin;
            return Math.exp(purpose.b * Math.log(minutes) + purpose.c * minutes);
        }));
        const people = new Float64Array(count), draws = PURPOSES.map(() => new Float64Array(count));
        // Reads the cells' residents and jobs again.
        function refresh() {
            cells.forEach((cell, at) => {
                people[at] = Math.max(0, cell.people);
                PURPOSES.forEach((purpose, index) => { draws[index][at] = Math.max(0, cell.people * purpose.perResident + cell.jobs * purpose.perJob); });
            });
        }
        function trips(index, from, row) {
            const offset = from * count, draw = draws[index], thinning = friction[index];
            let total = 0;
            for (let to = 0; to < count; to += 1) total += row[to] = draw[to] * thinning[bins[offset + to]];
            const scale = total > 0 ? people[from] * tripsPerResident * PURPOSES[index].share / total : 0;
            for (let to = 0; to < count; to += 1) row[to] *= scale;
        }
        refresh();
        return { count, bins, longest, people, trips, refresh };
    }

    const cellOf = ([lat, lng, people, jobs]) => ({ lat, lng, people, jobs });

    // Fits the model to how a city travels today, with nothing new built: its trips to the passengers its transit
    // carries, and a constant for each mode to the surveyed split between them.
    //   cells  [[lat, lng, residents, jobs], …] of the whole city
    //   today  { shares: { car, transit, bike, walk }, boardingsPerYear, boardingsPerTrip, fareEur }
    function fitCity(cells, today) {
        const residents = cells.reduce((sum, cell) => sum + cell[2], 0);
        const tripsPerResident = today.boardingsPerYear / 365 / today.boardingsPerTrip / today.shares.transit / residents;
        return { cells, tripsPerResident, ...modeConstants(cells, tripsPerResident, today) };
    }

    function modeConstants(cells, tripsPerResident, { shares, fareEur }) {
        const table = tripTable(cells.map(cellOf), tripsPerResident), row = new Float64Array(table.count);
        const constants = { car: 0, transit: 0, bike: 0, walk: 0 };
        const byLength = PURPOSES.map(() => new Float64Array(table.longest + 1));
        PURPOSES.forEach((_, index) => {
            for (let from = 0; from < table.count; from += 1) {
                table.trips(index, from, row);
                for (let to = 0; to < table.count; to += 1) byLength[index][table.bins[from * table.count + to]] += row[to];
            }
        });
        const lengths = PURPOSES.map((purpose, index) => [...byLength[index]].flatMap((made, bin) => {
            if (!made) return [];
            const worth = modeUtilities(purpose, binKm(bin), fareEur);
            return [{ made, worth: MODES.map(mode => Math.exp(worth[mode])) }];
        })).flat();
        let got, off = 1;
        for (let round = 0; round < 200 && off > 1e-6; round += 1) {
            got = { car: 0, transit: 0, bike: 0, walk: 0 };
            const pull = MODES.map(mode => Math.exp(constants[mode]));
            for (const { made, worth } of lengths) {
                const total = worth.reduce((sum, value, at) => sum + value * pull[at], 0);
                MODES.forEach((mode, at) => { got[mode] += made * worth[at] * pull[at] / total; });
            }
            const all = MODES.reduce((sum, mode) => sum + got[mode], 0);
            off = 0;
            for (const mode of MODES) {
                got[mode] /= all;
                off = Math.max(off, Math.abs(got[mode] - shares[mode]));
                constants[mode] += Math.log(shares[mode] / got[mode]);
            }
            const zero = constants.car;
            for (const mode of MODES) constants[mode] -= zero;
        }
        return { constants, shares: got };
    }

    // The quickest way between every two stations over the lines: step 4. A minute out of the train weighs `ratio` minutes
    // in it. `rides(a, b)` lists the trains taken as { line, km }.
    function linePaths(count, lines, links, ratio) {
        const cost = new Float64Array(count * count).fill(Infinity), via = new Int32Array(count * count).fill(-1), ride = new Array(count * count);
        const offer = (a, b, minutes, taken) => {
            if (a === b || minutes >= cost[a * count + b]) return;
            cost[a * count + b] = minutes;
            ride[a * count + b] = taken;
        };
        lines.forEach(({ stops, km, minutes, headwayMin }, line) => {
            const wait = Math.min(TRAVEL.longestWaitMin, headwayMin / 2) * ratio;
            for (let i = 0; i < stops.length; i += 1) {
                for (let j = i + 1; j < stops.length; j += 1) {
                    const taken = { line, km: km[j] - km[i] };
                    offer(stops[i], stops[j], wait + minutes[j] - minutes[i], taken);
                    offer(stops[j], stops[i], wait + minutes[j] - minutes[i], taken);
                }
            }
        });
        for (const [a, b] of links) {
            offer(a, b, TRAVEL.transferWalkMin * ratio, null);
            offer(b, a, TRAVEL.transferWalkMin * ratio, null);
        }
        for (let k = 0; k < count; k += 1) {
            for (let a = 0; a < count; a += 1) {
                const first = cost[a * count + k];
                if (first === Infinity) continue;
                for (let b = 0; b < count; b += 1) {
                    if (a === b || first + cost[k * count + b] >= cost[a * count + b]) continue;
                    cost[a * count + b] = first + cost[k * count + b];
                    via[a * count + b] = k;
                }
            }
        }
        const rides = (a, b) => {
            const middle = via[a * count + b];
            if (middle >= 0) return [...rides(a, middle), ...rides(middle, b)];
            return ride[a * count + b] ? [ride[a * count + b]] : [];
        };
        return { cost, rides };
    }

    // The table of trips is the same until a plan is added, moved or removed; what the plans hold changes monthly.
    let kept = null;
    function tableFor(city, added) {
        const key = added.map(({ lat, lng }) => `${lat},${lng}`).join(';');
        if (kept?.city !== city || kept.key !== key) {
            const cells = [...city.cells.map(cellOf), ...added.map(({ lat, lng }) => ({ lat, lng, people: 0, jobs: 0 }))];
            kept = { city, key, cells, ...tripTable(cells, city.tripsPerResident) };
        }
        added.forEach(({ people, jobs }, index) => Object.assign(kept.cells[city.cells.length + index], { people, jobs }));
        if (added.length) kept.refresh();
        return kept;
    }

    function fourStep({ city, added, stations, links, lines, fareEur }) {
        const { cells, count, bins, longest, people, trips } = tableFor(city, added), { constants } = city;
        const places = stations.length, close = Math.min(NEAREST_STATIONS, places);
        const result = { lines: lines.map(() => ({ boardings: 0, rideKm: 0 })), stations: stations.map(() => 0) };
        // The nearest stations of every cell, and how far they are.
        const near = new Int32Array(count * close), nearKm = new Float64Array(count * close);
        cells.forEach((cell, at) => stations.map((station, index) => [index, metresBetween(cell, station) * TRAVEL.detour / 1000])
            .sort((a, b) => a[1] - b[1]).slice(0, close).forEach(([index, km], n) => {
                near[at * close + n] = index;
                nearKm[at * close + n] = km;
            }));
        const row = new Float64Array(count);
        const walked = { minutes: new Float64Array(places), from: new Int32Array(places) }, fed = { minutes: new Float64Array(places), from: new Int32Array(places) };

        PURPOSES.forEach((purpose, index) => {
            const ratio = purpose.outOfVehicle / purpose.inVehicle;
            const { cost, rides } = linePaths(places, lines, links, ratio);
            // To a station on foot, or by one of today's trams or buses and a change.
            const onFoot = nearKm.map(km => (km > TRAVEL.longestWalkKm ? Infinity : km / TRAVEL.walkKmh * 60 * ratio));
            const byTransit = nearKm.map(km => km / TRAVEL.transitKmh * 60 + (TRAVEL.stopWalkMin / 2 + TRAVEL.waitMin + TRAVEL.transferWalkMin) * ratio);
            // By length: how long today's transit takes, and what it and the other modes are worth.
            const today = new Float64Array(longest + 1), old = new Float64Array(longest + 1), others = new Float64Array(longest + 1);
            for (let bin = 0; bin <= longest; bin += 1) {
                const worth = modeUtilities(purpose, binKm(bin), fareEur);
                today[bin] = binKm(bin) / TRAVEL.transitKmh * 60 + (TRAVEL.stopWalkMin + TRAVEL.waitMin) * ratio;
                old[bin] = Math.exp(worth.transit / TRANSIT_NEST);
                others[bin] = (Math.exp(worth.car + constants.car) + Math.exp(worth.bike + constants.bike) + Math.exp(worth.walk + constants.walk)) / Math.exp(constants.transit);
            }
            const flow = new Float64Array(places * places);
            // The least minutes to be at each station having ridden there, starting from one cell.
            const arrive = (reached, access, cell) => {
                reached.minutes.fill(Infinity);
                for (let n = cell * close; n < (cell + 1) * close; n += 1) {
                    const a = near[n];
                    for (let b = 0; b < places; b += 1) {
                        const minutes = access[n] + cost[a * places + b];
                        if (minutes >= reached.minutes[b]) continue;
                        reached.minutes[b] = minutes;
                        reached.from[b] = a;
                    }
                }
            };
            for (let i = 0; i < count; i += 1) {
                if (!people[i]) continue;
                trips(index, i, row);
                arrive(walked, onFoot, i);
                arrive(fed, byTransit, i);
                for (let j = 0; j < count; j += 1) {
                    if (!row[j]) continue;
                    let direct = Infinity, directTo = -1, changing = Infinity, changingFrom = -1, changingTo = -1;
                    for (let n = j * close; n < (j + 1) * close; n += 1) {
                        const to = near[n];
                        if (walked.minutes[to] + onFoot[n] < direct) { direct = walked.minutes[to] + onFoot[n]; directTo = to; }
                        if (walked.minutes[to] + byTransit[n] < changing) { changing = walked.minutes[to] + byTransit[n]; changingFrom = walked.from[to]; changingTo = to; }
                        if (fed.minutes[to] + onFoot[n] < changing) { changing = fed.minutes[to] + onFoot[n]; changingFrom = fed.from[to]; changingTo = to; }
                    }
                    const bin = bins[i * count + j];
                    // Nobody changes to the new line only to arrive later than today.
                    const changes = changing < direct && changing < today[bin];
                    const minutes = changes ? changing : direct;
                    if (minutes === Infinity) continue;
                    const a = changes ? changingFrom : walked.from[directTo], b = changes ? changingTo : directTo;
                    const line = Math.exp((purpose.inVehicle * minutes + purpose.perEuro * fareEur) / TRANSIT_NEST), both = line + old[bin];
                    const transit = both ** TRANSIT_NEST;
                    flow[a * places + b] += row[j] * transit / (transit + others[bin]) * line / both;
                }
            }
            for (let a = 0; a < places; a += 1) {
                for (let b = 0; b < places; b += 1) {
                    const riders = flow[a * places + b];
                    if (!riders) continue;
                    // Half of the day's trips go out and half come back.
                    result.stations[a] += riders / 2;
                    result.stations[b] += riders / 2;
                    for (const { line, km } of rides(a, b)) {
                        result.lines[line].boardings += riders;
                        result.lines[line].rideKm += riders * km;
                    }
                }
            }
        });
        return result;
    }

    // ─── The reach model ────────────────────────────────────────────────────
    // For a city whose residents and jobs are known only around the stations. A station's departures ride by how many
    // residents and jobs its lines join it to: half do once that is HALF_RIDE. A stop close by counts little, since most
    // would walk there.
    const HALF_RIDE = 15_000;
    const WALK_OR_RIDE_M = 1500;
    function reach({ stations, links, lines }) {
        const group = stations.map((_, index) => index);
        const root = index => (group[index] === index ? index : root(group[index]));
        for (const { stops } of lines) for (const stop of stops) group[root(stop)] = root(stops[0]);
        const served = new Set(lines.flatMap(line => line.stops));
        for (const [a, b] of links) if (served.has(a) && served.has(b)) group[root(a)] = root(b);
        const boardings = stations.map((station, index) => {
            if (!served.has(index)) return 0;
            const reached = stations.reduce((sum, other, at) => (at === index || !served.has(at) || root(at) !== root(index) ? sum
                : sum + (other.people + other.jobs) * (1 - Math.exp(-((metresBetween(station, other) / WALK_OR_RIDE_M) ** 2)))), 0);
            return station.departures * reached / (reached + HALF_RIDE);
        });
        const callers = stations.map((_, index) => lines.filter(line => line.stops.includes(index)).length);
        return { stations: boardings, lines: lines.map(({ stops, km }) => {
            const own = stops.reduce((sum, stop) => sum + boardings[stop] / callers[stop], 0);
            return { boardings: own, rideKm: own * (km[km.length - 1] - km[0]) / 3 };
        }) };
    }

    const MODELS = Object.freeze({
        'four-step': Object.freeze({ solve: fourStep, needsCity: true }),
        reach: Object.freeze({ solve: reach, needsCity: false }),
    });

    // The named model, or the one that needs no city data where there is none.
    function solve(name, input) {
        const model = MODELS[name] && (!MODELS[name].needsCity || input.city) ? MODELS[name] : MODELS.reach;
        if (!input.lines.length) return { lines: [], stations: input.stations.map(() => 0) };
        return model.solve(input);
    }

    return Object.freeze({ MODELS, PURPOSES, TRAVEL, solve, fitCity });
});
