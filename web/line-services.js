// What a line of a proposal runs over: which track ends meet in a junction, the chain of tracks
// between two stations, and for every saved line the stretches of track it covers in order, the
// stations it calls at, its top speed, its wait at a stop and its number of trains. One file so
// that the planner's map and a 3D viewer that copies this file give the same answer; the junction
// search stood inside web/transit.js, tied to the page's live objects.
//
// UMD so it stays a classic script in the page and can still be loaded by the node tests and as
// a module by another site. Pure — no DOM, no map library; positions are [lat, lng] pairs. Saved
// lines are read by saved-lines.js, which is loaded before this file (a page's script tag, a
// test, an import) or required where there is a require.
(function (root, factory) {
    const savedLines = (root && root.SavedLines) || (typeof require === 'function' ? require('./saved-lines.js') : null);
    const api = factory(savedLines);
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.LineServices = api;
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function (SavedLines) {
    'use strict';

    const DEG_TO_RAD = Math.PI / 180;
    const EARTH_RADIUS_M = 6371000;
    const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

    // A train's top speed on a line of each gauge, and how long it stands at a stop.
    const SPEED_KMH = Object.freeze({ monorail: 50, g1000: 50, g1435: 70 });
    const DWELL_SECONDS = Object.freeze({ monorail: 10, g1000: 10, g1435: 10 });
    // A track that names no gauge, or one the planner does not know, is metre gauge.
    const DEFAULT_GAUGE = 'g1000';
    // Two track ends closer than this are one junction.
    const JOIN_REACH_M = 1;
    // A track end is under the ground, on it or over it.
    const LEVEL_MIN = -1;
    const LEVEL_MAX = 1;

    function normalizeGauge(gauge) {
        return has(SPEED_KMH, gauge) ? gauge : DEFAULT_GAUGE;
    }

    function distanceM(a, b) {
        const dLat = (b[0] - a[0]) * DEG_TO_RAD;
        const dLng = (b[1] - a[1]) * DEG_TO_RAD;
        const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * DEG_TO_RAD) * Math.cos(b[0] * DEG_TO_RAD) * Math.sin(dLng / 2) ** 2;
        return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
    }

    const endPoint = (track, end) => (end === 'start' ? track.latlngs[0] : track.latlngs[track.latlngs.length - 1]);

    // The whole level one end of a track is drawn at; 0 where the track says nothing usable.
    function endLevel(track, end) {
        if (!track?.latlngs?.length) return 0;
        const value = Number(end === 'start' ? track.levels?.[0] : track.levels?.[track.latlngs.length - 1]);
        if (!Number.isInteger(value)) return 0;
        return Math.max(LEVEL_MIN, Math.min(LEVEL_MAX, value));
    }

    // Whether a train can pass from one track's end to another's: same gauge, same level.
    function endsCompatible(track, end, other, otherEnd) {
        return normalizeGauge(track?.gauge) === normalizeGauge(other?.gauge)
            && endLevel(track, end) === endLevel(other, otherEnd);
    }

    // The track ends that meet one end of a track in a junction, as { trackIndex, fromEnd } each:
    // fromEnd is the end of the other track that lies at the junction. In the order of tracks.
    function connectedEnds(tracks, track, end) {
        const at = endPoint(track, end);
        const joined = [];
        tracks.forEach((other, trackIndex) => {
            if (other === track || (track.id != null && other.id === track.id)) return;
            for (const fromEnd of ['start', 'end']) {
                if (endsCompatible(track, end, other, fromEnd) && distanceM(at, endPoint(other, fromEnd)) < JOIN_REACH_M) {
                    joined.push({ trackIndex, fromEnd });
                }
            }
        });
        return joined;
    }

    // The tracks a train passes after leaving one track to reach another, through the fewest
    // junctions: { trackIndex, enteredFrom, exitEnd } each, the last being the track it reaches.
    // enteredFrom is the end of that track the train comes in by, exitEnd the end of the track
    // before it that it left by. null when no junctions lead there.
    function trackChain(tracks, fromIndex, toIndex) {
        const queue = [];
        for (const exitEnd of ['start', 'end']) {
            for (const joined of connectedEnds(tracks, tracks[fromIndex], exitEnd)) {
                queue.push({ trackIndex: joined.trackIndex, enteredFrom: joined.fromEnd, exitEnd, parent: null });
            }
        }
        const seen = new Set([fromIndex]);
        let found = null;
        for (let at = 0; at < queue.length && !found; at += 1) {
            const entry = queue[at];
            if (seen.has(entry.trackIndex)) continue;
            seen.add(entry.trackIndex);
            if (entry.trackIndex === toIndex) { found = entry; break; }
            const exitEnd = entry.enteredFrom === 'start' ? 'end' : 'start';
            for (const joined of connectedEnds(tracks, tracks[entry.trackIndex], exitEnd)) {
                if (seen.has(joined.trackIndex)) continue;
                queue.push({ trackIndex: joined.trackIndex, enteredFrom: joined.fromEnd, exitEnd, parent: entry });
            }
        }
        if (!found) return null;
        const chain = [];
        for (let entry = found; entry; entry = entry.parent) {
            chain.unshift({ trackIndex: entry.trackIndex, enteredFrom: entry.enteredFrom, exitEnd: entry.exitEnd });
        }
        return chain;
    }

    // The stretches of track between two stations of a saved proposal, in the order a train
    // covers them: { trackIndex, from, to } each, where from and to are a station of the proposal
    // ({ station: its index }) or an end of the track ({ end: 'start' | 'end' }). null when a
    // station names no track or no junctions lead from one station's track to the other's.
    function legSections(tracks, stations, fromStation, toStation) {
        const fromTrack = stations[fromStation]?.trackIndex;
        const toTrack = stations[toStation]?.trackIndex;
        if (!tracks[fromTrack]?.latlngs?.length || !tracks[toTrack]?.latlngs?.length) return null;
        if (fromTrack === toTrack) return [{ trackIndex: fromTrack, from: { station: fromStation }, to: { station: toStation } }];
        const chain = trackChain(tracks, fromTrack, toTrack);
        if (!chain) return null;
        const sections = [{ trackIndex: fromTrack, from: { station: fromStation }, to: { end: chain[0].exitEnd } }];
        for (const link of chain.slice(0, -1)) {
            sections.push({
                trackIndex: link.trackIndex,
                from: { end: link.enteredFrom },
                to: { end: link.enteredFrom === 'start' ? 'end' : 'start' },
            });
        }
        const last = chain[chain.length - 1];
        sections.push({ trackIndex: toTrack, from: { end: last.enteredFrom }, to: { station: toStation } });
        return sections;
    }

    // Every line of a saved proposal that names a service, as
    //   { lineIndex, gauge, speedKmh, dwellSeconds, trainCount, connected, sections, stationIndices }.
    // sections: the stretches of track the line covers, in order (see legSections); a line saved
    // as one whole track covers that track from its start to its end. connected is false when two
    // stations in a row have no junctions between them: the stretch between them is left out and
    // the planner's map draws it as a straight line. stationIndices: the stations the line calls
    // at, the ones that define its route first, then those placed on it afterwards. Where along a
    // stretch a station stands is for the reader to work out on the curve it draws.
    function resolveServices(data) {
        const tracks = Array.isArray(data?.tracks) ? data.tracks : [];
        const stations = Array.isArray(data?.stations) ? data.stations : [];
        const services = [];
        (Array.isArray(data?.lines) ? data.lines : []).forEach((saved, lineIndex) => {
            const line = SavedLines.readSavedLine(saved, tracks.length);
            if (!line) return;
            const sections = [];
            let connected = true;
            const route = (line.stationIndices || []).filter(index => stations[index]);
            if (line.stationIndices) {
                for (let at = 0; at + 1 < route.length; at += 1) {
                    const leg = legSections(tracks, stations, route[at], route[at + 1]);
                    if (leg) sections.push(...leg);
                    else connected = false;
                }
            } else if (tracks[line.trackIndex]?.latlngs?.length >= 2) {
                sections.push({ trackIndex: line.trackIndex, from: { end: 'start' }, to: { end: 'end' } });
            }
            if (!sections.length) return;
            const placedLater = stations
                .map((station, index) => (station?.lineIndex === lineIndex && !route.includes(index) ? index : -1))
                .filter(index => index >= 0);
            const gauge = normalizeGauge(tracks[sections[0].trackIndex].gauge);
            services.push({
                lineIndex,
                gauge,
                speedKmh: SPEED_KMH[gauge],
                dwellSeconds: DWELL_SECONDS[gauge],
                trainCount: SavedLines.trainsToStart(null, line.trainCount),
                connected,
                sections,
                stationIndices: [...route, ...placedLater],
            });
        });
        return services;
    }

    // Trains run this long each day, and a round trip takes this much longer than the ride itself, for turning and delays.
    const SERVICE_HOURS = 18;
    const ROUND_TRIP_SLACK = 1.1;

    // Minutes from the first stop to each one, at the line's top speed. Every stop costs its wait and, at 1 m/s², the
    // time lost to braking and getting back up to speed.
    function minutesAlong(gauge, offsetsM) {
        const speedMps = SPEED_KMH[gauge] / 3.6, stopSeconds = DWELL_SECONDS[gauge] + speedMps;
        return offsetsM.map((offsetM, index) => ((offsetM - offsetsM[0]) / speedMps + index * stopSeconds) / 60);
    }

    // What this many trains, going back and forth between the first and the last stop, do in a day.
    function serviceDay(gauge, offsetsM, trains) {
        const lengthKm = (offsetsM[offsetsM.length - 1] - offsetsM[0]) / 1000;
        const roundTripMin = 2 * minutesAlong(gauge, offsetsM)[offsetsM.length - 1] * ROUND_TRIP_SLACK;
        if (!(trains > 0 && roundTripMin > 0)) return { headwayMin: Infinity, trainHours: 0, trainKm: 0 };
        return { headwayMin: roundTripMin / trains, trainHours: trains * SERVICE_HOURS, trainKm: trains * SERVICE_HOURS * 60 / roundTripMin * 2 * lengthKm };
    }

    return {
        DEFAULT_GAUGE,
        DWELL_SECONDS,
        JOIN_REACH_M,
        SPEED_KMH,
        connectedEnds,
        endLevel,
        endsCompatible,
        legSections,
        minutesAlong,
        normalizeGauge,
        resolveServices,
        serviceDay,
        trackChain,
    };
}));
