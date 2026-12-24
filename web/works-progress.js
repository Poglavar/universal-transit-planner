// Work under way in the game: sections being built and expropriations. It lists them for the Play panel, shows how far
// each has got on the map and in the sheet of what is clicked, and says when one is done. What is being built and until
// when is planned-network.js's business; the expropriations are the budget's (city-finance.js).
(function (root) {
    'use strict';
    // Parcels are too small to label on a map of the whole city.
    const PARCEL_ZOOM = 14;
    const SECTION_ZOOM = 11;
    const PAUSE_KEY = 'utp-pause-on-opening';
    const dialog = document.getElementById('openingDialog');
    const field = name => dialog.querySelector(`[data-opening="${name}"]`);
    const badges = new Map(); // key → { marker, item }
    let justOpened = [];

    const text = (element, value) => { if (element && element.textContent !== value) element.textContent = value; };
    const kilometres = lengthM => `${I18N.formatDecimal(lengthM / 1000, 1)} km`;
    const stationCount = count => (count === 1 ? ui('1 station', '1 stanica') : ui(`${count} stations`, `stanica: ${count}`));

    // ─── What is under way ──────────────────────────────────────────────────
    // Everything ordered in one go is one section: it has the same first and last day.
    function sections(objects) {
        const groups = new Map();
        for (const object of objects) {
            const from = buildLedger.startOf(object), until = buildLedger.dayOf(object), key = `section|${from}|${until}`;
            if (!groups.has(key)) groups.set(key, { key, kind: 'section', from, until, objects: [] });
            groups.get(key).objects.push(object);
        }
        return [...groups.values()].map(group => {
            const tracks = group.objects.filter(object => project.tracks.includes(object));
            const line = project.lines.find(({ stationIds }) => group.objects.some(object => stationIds?.includes(object.id)));
            const place = station => { const at = line?.stationIds.indexOf(station.id) ?? -1; return at < 0 ? Infinity : at; };
            const stations = group.objects.filter(object => project.stations.includes(object)).sort((a, b) => place(a) - place(b));
            const lengthM = tracks.reduce((sum, track) => sum + track.lengthKm * 1000, 0);
            const names = stations.map(getStationDisplayName);
            const title = names.length > 1 ? `${names[0]} – ${names.at(-1)}` : names[0] || (tracks.length ? `${ui('Track', 'Trasa')} ${tracks[0].id}` : ui('Transfer', 'Presjedanje'));
            const about = [lengthM ? kilometres(lengthM) : '', stations.length ? stationCount(stations.length) : ''].filter(Boolean).join(' · ');
            const longest = [...tracks].sort((a, b) => b.lengthKm - a.lengthKm)[0];
            const at = longest ? latLngAtChainage(longest, longest.lengthKm * 500) : stations[0]?.latlng || null;
            return { ...group, tracks, stations, title, about, at };
        });
    }

    const parcelTitle = item => ui(`Parcel ${item.parcelNumber || item.parcelId}`, `Čestica ${item.parcelNumber || item.parcelId}`);
    function expropriation(item) {
        const centre = item.geometry ? L.geoJSON(item.geometry).getBounds().getCenter() : null;
        return { key: `parcel|${item.parcelId}`, kind: 'parcel', from: item.startedDay, until: item.startedDay + item.durationDays, title: parcelTitle(item),
            about: [ui('Expropriation', 'Izvlaštenje'), item.district || ''].filter(Boolean).join(' · '), at: centre && [centre.lat, centre.lng] };
    }

    // What was being worked on that day, what ends first on top.
    function underWay(day = shownDay()) {
        if (!root.cityFinance || !buildLedger) return [];
        const during = item => item.from <= day && item.until > day;
        return [...sections(networkObjects().filter(object => buildLedger.startOf(object) <= day && buildLedger.dayOf(object) > day)),
            ...root.cityFinance.getState().expropriations.map(expropriation).filter(during)].sort((a, b) => a.until - b.until);
    }

    // How far a thing has got, 0 to 100, and in words.
    const percent = ({ from, until }, day = shownDay()) => Math.min(99, Math.max(0, Math.floor((day - from) / (until - from) * 100)));
    const ends = item => (item.kind === 'parcel' ? ui('ends', 'završava') : ui('opens', 'otvara se'));
    const status = item => `${percent(item)} % · ${ends(item)}: ${gameDateLabel(item.until)}`;

    // ─── Where it shows ─────────────────────────────────────────────────────
    // One bar for the panel, the map and the sheets; `refresh` keeps all of them up to date.
    const bar = item => `<progress class="works-bar" max="100" value="${percent(item)}" data-works="${escapeHtml(item.key)}" aria-label="${escapeHtml(item.title)}"></progress>`;

    // For the sheet of a track, a station or a parcel; empty when it is neither planned nor in works.
    function sheetRow(item) {
        return item ? `<div class="sel-row"><span class="sel-label">${item.kind === 'parcel' ? ui('Expropriation', 'Izvlaštenje') : ui('Building', 'Gradnja')}:</span>`
            + `<span class="sel-value" data-works-status="${escapeHtml(item.key)}">${status(item)}</span></div>${bar(item)}` : '';
    }
    function objectRow(object) {
        if (!buildLedger || isBuilt(object)) return '';
        if (!isOrdered(object)) return `<div class="sel-row"><span class="sel-label">${ui('Building', 'Gradnja')}:</span><span class="sel-value">${ui('Only planned', 'Tek u planu')}</span></div>`;
        return sheetRow(underWay().find(item => item.objects?.includes(object)));
    }
    // For a row of the track list.
    function listNote(object) {
        const item = isOrdered(object) && underWay().find(other => other.objects?.includes(object));
        return item ? `${ui('being built', 'u gradnji')} <span data-works-percent="${escapeHtml(item.key)}">${percent(item)} %</span>` : ui('planned', 'u planu');
    }
    const parcelRow = parcelId => sheetRow(underWay().find(item => item.key === `parcel|${parcelId}`));

    function showOnMap(key) {
        const item = badges.get(key)?.item || underWay().find(other => other.key === key);
        if (item) show(item);
    }
    function show(item) {
        closeSidebarOnMobile();
        if (item.tracks?.length) map.fitBounds(L.latLngBounds(item.tracks.flatMap(track => track.latlngs)), { padding: [60, 60], maxZoom: 16 });
        else if (item.at) map.setView(item.at, Math.max(map.getZoom(), item.kind === 'parcel' ? 17 : 15));
    }

    function drawBadges(items) {
        const zoom = map.getZoom(), wanted = new Map(items.filter(({ at, kind }) => at && zoom >= (kind === 'parcel' ? PARCEL_ZOOM : SECTION_ZOOM)).map(item => [item.key, item]));
        for (const [key, { marker }] of badges) {
            if (wanted.has(key)) continue;
            marker.remove();
            badges.delete(key);
        }
        for (const [key, item] of wanted) {
            if (badges.has(key)) continue;
            const icon = L.divIcon({ className: 'works-badge', iconSize: null, html: `<span data-works-percent="${escapeHtml(key)}"></span>${bar(item)}` });
            const marker = L.marker(item.at, { icon, keyboard: false, zIndexOffset: 1000, title: `${item.title} · ${item.about}` }).addTo(map);
            marker.on('click', () => {
                if (root.sectionPicker.active()) return;
                if (item.tracks?.length) selectObject('track', item.tracks[0].id, item.tracks[0], L.latLng(item.at));
                else show(item);
            });
            badges.set(key, { marker, item });
        }
    }

    function refresh() {
        const items = underWay();
        drawBadges(items);
        for (const item of items) {
            const key = CSS.escape(item.key), value = percent(item);
            for (const element of document.querySelectorAll(`progress[data-works="${key}"]`)) if (element.value !== value) element.value = value;
            for (const element of document.querySelectorAll(`[data-works-status="${key}"]`)) text(element, status(item));
            for (const element of document.querySelectorAll(`[data-works-percent="${key}"]`)) text(element, `${value} %`);
        }
        return items;
    }

    // ─── Saying that it is done ─────────────────────────────────────────────
    const pausesOnOpening = () => { try { return localStorage.getItem(PAUSE_KEY) !== 'no'; } catch (_) { return true; } };
    function setPausesOnOpening(on) {
        try { localStorage.setItem(PAUSE_KEY, on ? 'yes' : 'no'); } catch (_) { /* no storage: asked again next time */ }
        root.refreshPlayPanel?.();
    }

    // planned-network.js opened these; they are announced together once the calendar has moved.
    const opened = objects => { justOpened.push(...sections(objects)); };
    function announce(expropriations) {
        const done = justOpened;
        justOpened = [];
        refresh();
        if (selectedObject && done.some(({ objects }) => objects.includes(selectedObject.ref))) refreshSelectedObjectDetails();
        for (const item of done) {
            setStatusMessage(ui(`Open: ${item.title}`, `Otvoreno: ${item.title}`), false, { label: ui('Show', 'Prikaži'), onClick: () => show(item) });
        }
        if (expropriations.length === 1) {
            const item = expropriation(expropriations[0]);
            setStatusMessage(ui(`${item.title} is now the city's.`, `${item.title} sada je gradska.`), false, { label: ui('Show', 'Prikaži'), onClick: () => show(item) });
        } else if (expropriations.length) {
            setStatusMessage(ui(`${expropriations.length} expropriated parcels are now the city's.`, `Izvlaštene čestice koje su sada gradske: ${expropriations.length}.`));
        }
        if (done.length && pausesOnOpening() && !isStation3DMapSuspended()) celebrate(done);
    }

    let resumeAfter = false;
    let celebrated = [];
    function celebrate(done) {
        celebrated = dialog.open ? [...celebrated, ...done] : done;
        text(field('title'), celebrated.length === 1 ? ui('A section is open', 'Dionica je otvorena') : ui('Sections are open', 'Dionice su otvorene'));
        field('list').innerHTML = celebrated.map(item => {
            const months = Math.round((item.until - item.from) / root.__cityFinance.DAYS_PER_MONTH);
            return `<li><strong>${escapeHtml(item.title)}</strong><span>${escapeHtml(item.about)} · ${ui(`built in ${durationLabel(months)}`, `gradnja: ${durationLabel(months)}`)}</span></li>`;
        }).join('');
        const riders = formatNumber(Math.round(getNetworkRidersPerDay({ exact: true }) / 100) * 100);
        text(field('riders'), ui(`The lines now carry about ${riders} riders a day.`, `Linije sada prevoze oko ${riders} putnika na dan.`));
        if (dialog.open) return;
        resumeAfter = !root.simClock.isPaused();
        root.simClock.setPaused(true);
        field('pause').checked = true;
        dialog.showModal();
    }
    dialog.addEventListener('close', () => {
        setPausesOnOpening(field('pause').checked);
        if (resumeAfter) root.simClock.setPaused(false);
        resumeAfter = false;
    });
    text(field('pauseLabel'), ui('Pause the game when a section opens', 'Zaustavi igru kad se dionica otvori'));
    text(field('show'), ui('Show on map', 'Prikaži na karti'));
    text(field('close'), ui('Continue', 'Nastavi'));
    field('show').addEventListener('click', () => { show(celebrated.at(-1)); dialog.close(); });
    field('close').addEventListener('click', () => dialog.close());

    // "2 yr 3 mo"
    function durationLabel(months) {
        const years = Math.floor(months / 12), rest = months % 12;
        return [years ? ui(`${years} yr`, `${years} god.`) : '', rest || !years ? ui(`${rest} mo`, `${rest} mj.`) : ''].filter(Boolean).join(' ');
    }

    map.on('zoomend', refresh);
    root.worksProgress = Object.freeze({ underWay, status, bar, objectRow, listNote, parcelRow, showOnMap, refresh, opened, announce, pausesOnOpening, setPausesOnOpening, durationLabel });
})(window);
