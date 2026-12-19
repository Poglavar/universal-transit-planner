// Shared road and rail interchange. The map is ordinary OSM JSON, accompanied by
// one corridor/v1 engineering record. Keep this file dependency-free for browser,
// server and migration use. Changes belong in universal-transit-planner/web.
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.__corridorFormat = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
    'use strict';
    const SCHEMA = 'corridor/v1';
    const assert = (ok, message) => { if (!ok) throw new Error('Corridor: ' + message); };
    const list = value => Array.isArray(value) ? value : [];
    const finite = Number.isFinite;
    const valid = (lat, lon) => finite(lat) && finite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
    const level = node => {
        const raw = node.tags?.['cb:level'];
        if (raw === undefined) return null;
        const value = typeof raw === 'string' && raw.trim() ? Number(raw) : raw;
        assert(finite(value), 'invalid level');
        return value;
    };
    const idOf = way => String(way.tags?.['cb:segment'] || 'w' + way.id);
    function paths(osm) {
        assert(osm?.version === 0.6 && Array.isArray(osm.elements), 'expected OSM 0.6 elements');
        const nodes = new Map(), ids = new Set(), wayIds = new Set();
        for (const n of osm.elements) {
            if (n?.type !== 'node') continue;
            assert(Number.isSafeInteger(n.id) && !nodes.has(n.id) && valid(n.lat, n.lon), 'invalid or duplicate node');
            nodes.set(n.id, n);
        }
        const result = [];
        for (const way of osm.elements) {
            if (way?.type !== 'way') continue;
            const id = idOf(way);
            assert(Number.isSafeInteger(way.id) && !ids.has(id) && !wayIds.has(way.id), 'duplicate or invalid alignment ' + id);
            ids.add(id);
            wayIds.add(way.id);
            assert(list(way.nodes).length >= 2 && way.nodes.every(key => nodes.has(key)), 'missing nodes on ' + id);
            const points = way.nodes.map(key => nodes.get(key));
            result.push({ id, way, points, levels: points.map(level) });
        }
        assert(result.length, 'no ways');
        return result;
    }

    // Only the editable view carries this guard. It prevents moving a solved
    // profile, a calibrated position or an exact curve onto different controls.
    function baseline(osm) {
        return paths(osm).map(({ id, points, levels, way }) => ({
            ...(way.tags?.railway === 'monorail' ? { monorail: true } : {}),
            id, controls: JSON.stringify(points.map((p, i) => [p.lat, p.lon, levels[i], p.tags?.ele ?? null])),
        }));
    }
    function railOf(tags = {}) {
        const lanes = String(tags['cb:lanes'] || '').split('|');
        const rails = lanes.filter(lane => lane.startsWith('rail:'));
        if (!rails.length && !tags.railway) return null;
        const count = rails.length || Number(tags.tracks ?? 1);
        const gauges = new Set(rails.map(lane => lane.match(/:gauge=(\d+)/)?.[1] || tags.gauge || '1435'));
        const gauge = tags.railway === 'monorail' ? 'monorail' : 'g' + ([...gauges][0] || tags.gauge || '1435');
        return { gauge, count, mixed: gauges.size > 1, shared: lanes.some(l => /^(driving|bus):/.test(l)) };
    }
    function engineeringFor(osm, previous, before, options = {}) {
        if (previous != null) assert(previous.schema === SCHEMA && Array.isArray(previous.alignments), 'unsupported engineering schema');
        const old = new Map(list(previous?.alignments).map(a => [a.id, a]));
        const currentPaths = paths(osm);
        if (previous && !before) assert(old.size === currentPaths.length && currentPaths.every(p => old.has(p.id)), 'unbound alignment');
        assert(old.size === list(previous?.alignments).length, 'duplicate alignment');
        const current = before ? baseline(osm) : [];
        const originals = new Map(list(before).map(row => [row.id, row.controls]));
        const alignments = currentPaths.map(({ id, way, levels }, index) => {
            const prior = old.get(id);
            old.delete(id);
            const changed = before && originals.get(id) !== current[index].controls;
            const rail = railOf(way.tags);
            const item = { ...prior, id };
            if (changed && (prior?.verticalProfile || prior?.horizontal || prior?.attachments || prior?.rail?.electrificationSegments?.length || previous?.network)) {
                throw new Error('Corridor: editing ' + id + ' would invalidate its engineering data');
            }
            if (prior?.verticalProfile) {
                assert(!prior.relativeProfile, 'ambiguous height profile');
                const profile = prior.verticalProfile;
                assert(list(profile.elevAslM).length > 0 && profile.elevAslM.every(finite), 'invalid height profile');
                assert(profile.terrainAslM == null || (Array.isArray(profile.terrainAslM) && profile.terrainAslM.length === profile.elevAslM.length
                    && profile.terrainAslM.every(v => v === null || finite(v))), 'invalid terrain profile');
                return item;
            }
            if (!changed && prior?.relativeProfile) {
                assert(prior.relativeProfile.reference === 'terrain', 'unsupported relative height reference');
                const offsets = prior.relativeProfile.offsetsM;
                assert(Array.isArray(offsets) && offsets.length === levels.length && offsets.every(v => v === null || finite(v)), 'invalid terrain offsets');
                return item;
            }
            if (!options.migrate && (!prior || changed || prior.context) && levels.some(v => v !== null)) {
                const step = rail && !rail.shared ? 10 : 6;
                item.relativeProfile = { reference: 'terrain', source: 'estimated', offsetsM: levels.map(v => v === null ? null : step * v) };
                item.levelSource = 'authored';
            } else if (changed) delete item.relativeProfile;
            return item;
        });
        for (const prior of old.values()) {
            assert(!prior.verticalProfile && !prior.horizontal && !prior.attachments && !prior.rail && !previous?.network, 'cannot detach engineering data from ' + prior.id);
        }
        return { ...previous, schema: SCHEMA, alignments };
    }

    function encodeTrack(track, index) {
        const { gauge, trackCount, latlngs, levels, verticalProfile, corridorContext, ...rail } = track;
        assert(['g1000', 'g1435', 'monorail'].includes(gauge), 'unsupported gauge');
        assert(trackCount == null || trackCount === 1 || trackCount === 2, 'invalid track count');
        assert(Array.isArray(latlngs) && latlngs.length >= 2 && Array.isArray(levels)
            && levels.length === latlngs.length && levels.every(finite), 'invalid track levels');
        const id = corridorContext?.id || 'track-' + (index + 1);
        const tags = { railway: gauge === 'monorail' ? 'monorail' : 'rail', 'cb:segment': id,
            tracks: String(trackCount ?? 2), width: String((trackCount ?? 2) * (gauge === 'g1000' ? 2.75 : 3.5)) };
        if (gauge !== 'monorail') tags.gauge = gauge.slice(1);
        const nodes = latlngs.map((pair, i) => {
            assert(Array.isArray(pair) && pair.length === 2 && valid(...pair), 'invalid track point');
            return { type: 'node', id: -i - 1, lat: pair[0], lon: pair[1], tags: { 'cb:level': String(levels[i]) } };
        });
        // Imported point heights remain separate from solved profile samples.
        const elevations = corridorContext?.elevations;
        if (Array.isArray(elevations) && elevations.length === nodes.length && corridorContext.controls
            && JSON.stringify(latlngs) === corridorContext.controls) {
            nodes.forEach((node, i) => { if (elevations[i] != null) node.tags.ele = elevations[i]; });
        }
        const way = { type: 'way', id: -1, nodes: nodes.map(n => n.id), tags };
        const osm = { version: 0.6, generator: 'universal-transit-planner', elements: [...nodes, way] };
        const alignment = { id, rail, levelSource: verticalProfile ? 'derived' : 'authored' };
        if (trackCount === undefined) alignment.implicitTrackCount = true;
        if (verticalProfile !== undefined) alignment.verticalProfile = verticalProfile;
        if (corridorContext) alignment.context = corridorContext;
        if (corridorContext?.relativeProfile && !verticalProfile && corridorContext.levels?.length === levels.length
            && levels.every((v, i) => v === corridorContext.levels[i])) alignment.relativeProfile = corridorContext.relativeProfile;
        const engineering = engineeringFor(osm, { schema: SCHEMA, alignments: [alignment] }, null, { migrate: !corridorContext });
        return { osm, engineering };
    }
    function encodeProject(data) {
        assert(data?.version === 15 && list(data.tracks).length, 'expected planner view v15');
        return { ...data, version: 16, tracks: data.tracks.map(encodeTrack) };
    }
    function readTracks(definition, external = true) {
        const { osm, engineering } = definition;
        const entries = paths(osm);
        const verified = engineeringFor(osm, engineering, null, { migrate: true });
        if (engineering) assert(verified.alignments.length === engineering.alignments.length
            && entries.every(({ id }) => engineering.alignments.some(a => a.id === id)), 'unbound alignment');
        return entries.flatMap(({ id, way, points, levels }, index) => {
            const rail = railOf(way.tags);
            if (!rail) return [];
            assert(!rail.mixed && ['g1000', 'g1435', 'monorail'].includes(rail.gauge) && [1, 2].includes(rail.count),
                'unsupported gauge or track count on ' + id);
            const a = verified.alignments[index];
            const track = { ...a.rail, gauge: rail.gauge, latlngs: points.map(n => [n.lat, n.lon]), levels: levels.map(v => v ?? 0) };
            if (!a.implicitTrackCount || external) track.trackCount = rail.count;
            if (a.verticalProfile !== undefined) track.verticalProfile = a.verticalProfile;
            if (a.context) track.corridorContext = a.context;
            if (external) {
                track.corridorContext = { ...a.context, id, ...(a.relativeProfile ? { relativeProfile: a.relativeProfile, levels } : {}) };
                const measured = points.map(n => n.tags?.ele);
                if (measured.some(v => v != null)) {
                    track.corridorContext.elevations = measured.map(value => value ?? null);
                    track.corridorContext.controls = JSON.stringify(track.latlngs);
                }
            }
            return [track];
        });
    }
    function decodeProject(stored) {
        assert(stored?.version === 16 && list(stored.tracks).length, 'expected a stored v16 project');
        const tracks = stored.tracks.map(record => {
            assert(record?.engineering?.schema === SCHEMA, 'missing engineering data');
            const tracks = readTracks(record, false);
            assert(tracks.length === 1 && record.engineering.alignments.length === 1, 'expected one track per corridor');
            return tracks[0];
        });
        return { ...stored, version: 15, tracks };
    }
    // File exchange retains the project envelope once, on its first alignment.
    // Other plan members stay in UGT, identified by their immutable revision ids.
    function fromProject(doc) {
        const { tracks, ...network } = doc.project_data || doc;
        decodeProject({ tracks, ...network });
        return tracks.map(({ osm, engineering }, i) => ({
            osm, engineering: { ...engineering,
                ...(i ? {} : { network: { ...network, alignmentIds: tracks.map(t => t.engineering.alignments[0].id) } }),
                ...(doc.id != null ? { projectId: doc.id } : {}) },
        }));
    }
    function importProject(doc) {
        if ((doc?.project_data || doc)?.version === 16) return decodeProject(doc.project_data || doc);
        const members = Array.isArray(doc?.designs) ? doc.designs : [doc];
        const tracks = [], stations = [], memberIds = [], networks = [];
        for (const member of members) {
            const content = member?.content || member;
            if (member?.cid) memberIds.push(member.cid);
            const definition = content?.roadProposal?.definition || (content?.elements
                ? { osm: content, engineering: content['cb:definition']?.engineering } : content);
            if (!definition?.osm) continue;
            if (definition.engineering?.network) networks.push(definition.engineering.network);
            for (const track of readTracks(definition)) {
                if (member?.cid) track.corridorContext.designCid = member.cid;
                if (content.roadProposal?.id) track.corridorContext.proposalId = content.roadProposal.id;
                tracks.push(track);
            }
        }
        assert(tracks.length, 'no rail alignment');
        const projectId = members.map(m => (m.content || m)?.roadProposal?.definition?.engineering?.projectId
            ?? m?.['cb:definition']?.engineering?.projectId).find(id => id != null);
        const corridorSource = { ...(projectId != null && networks.length === 1 ? { projectId } : {}), designCids: memberIds, ...(doc.plan ? { plan: doc.plan } : {}), ...(doc.cid || doc.planCid ? { planCid: doc.cid || doc.planCid } : {}) };
        if (networks.length === 1) {
            const { alignmentIds, ...network } = networks[0];
            const ordered = list(alignmentIds).map(id => tracks.find(t => t.corridorContext.id === id));
            if (ordered.length === tracks.length && ordered.every(Boolean) && new Set(ordered).size === tracks.length) {
                return { ...network, version: 15, purpose: 'proposal', access: 'editable', tracks: ordered,
                    corridorSource: { ...network.corridorSource, ...corridorSource } };
            }
        }
        for (const member of members) {
            const content = member.content || member;
            const s = content.structureProposal, a = s?.attachment;
            if (s?.kind !== 'station' || a?.kind !== 'rail' || !Array.isArray(s.center) || !valid(s.center[1], s.center[0])) continue;
            const matches = tracks.filter(t => t.corridorContext.id === a.segmentId);
            const exact = matches.filter(t => a.proposalId && (t.corridorContext.designCid === a.proposalId || t.corridorContext.proposalId === a.proposalId));
            const track = exact.length === 1 ? exact[0] : matches.length === 1 && !a.proposalId ? matches[0] : null;
            if (track) stations.push({ trackIndex: tracks.indexOf(track), latlng: [s.center[1], s.center[0]], name: content.title || '', stationType: 'normal' });
        }
        return { version: 15, purpose: 'proposal', access: 'editable', tracks, stations,
            transferLinks: [], lines: [], corridorSource };
    }
    return Object.freeze({ SCHEMA, paths, baseline, engineeringFor, encodeProject, decodeProject, readTracks, fromProject, importProject });
});
