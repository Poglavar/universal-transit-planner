// Choosing a section of the network on the map: click its stations in order, or a whole track. The card says how long
// it is, how many stations it has and what it costs; in a game with a budget it also builds it. What a section covers
// and costs is planned-network.js's business.
(function (root) {
    'use strict';
    const card = document.getElementById('sectionCard');
    const field = name => card.querySelector(`[data-section="${name}"]`);
    let picked = null; // { stations: [], tracks: [] } while a section is being chosen
    let section = null, quote = null, highlight = null;

    const active = () => picked !== null;
    const text = (element, value) => { if (element.textContent !== value) element.textContent = value; };

    function draw() {
        highlight?.remove();
        highlight = null;
        for (const station of project.stations) {
            station.markerLayer?.getElement()?.classList.toggle('is-section-station', Boolean(picked?.stations.includes(station)));
        }
        if (!section) return;
        const lines = [...section.stretches].flatMap(([track, spans]) => spans.map(([from, to]) => (
            extractTrackSlice(track, latLngAtChainage(track, from), latLngAtChainage(track, to)))));
        highlight = L.layerGroup(lines.flatMap(line => ['section-highlight-edge', 'section-highlight'].map(className => (
            L.polyline(line, { pane: TRACK_LEVEL_PANE, interactive: false, className }))))).addTo(map);
    }

    function figures() {
        const rows = [[ui('Length', 'Duljina'), quote.lengthM ? `${I18N.formatDecimal(quote.lengthM / 1000, 2)} km` : null],
            [ui('Track', 'Pruga'), quote.trackEur ? formatCost(quote.trackEur) : null],
            [quote.stations === 1 ? ui('1 station', '1 stanica') : ui(`${quote.stations} stations`, `Stanica: ${quote.stations}`), quote.stations ? formatCost(quote.stationsEur) : null],
            [ui('Transfers', 'Presjedanja'), quote.linksEur ? formatCost(quote.linksEur) : null],
            [quote.opened.length === 1 ? ui('First train', 'Prvi vlak') : ui('First trains', 'Prvi vlakovi'), quote.trainsEur ? formatCost(quote.trainsEur) : null],
            [ui('Building time', 'Trajanje gradnje'), quote.days ? root.worksProgress.durationLabel(Math.max(1, Math.round(quote.days / root.__cityFinance.DAYS_PER_MONTH))) : null],
            [ui('Cost', 'Cijena'), formatCost(quote.totalEur), true]];
        return rows.filter(([, value]) => value).map(([name, value, total]) => `<div${total ? ' class="is-total"' : ''}><dt>${name}</dt><dd>${value}</dd></div>`).join('');
    }

    function hint() {
        const count = picked.stations.length;
        if (!count && !picked.tracks.length) return ui('Click the stations of a section one after another, or a whole track.', 'Klikajte stanice dionice jednu za drugom ili cijelu trasu.');
        if (!quote) return '';
        if (quote.nothingLeft) return ui('This is already built or being built. Add another station.', 'To je već izgrađeno ili u gradnji. Dodajte još jednu stanicu.');
        if (!quote.grounded) return ui('Click the next station to add the track between them.', 'Kliknite sljedeću stanicu da dodate prugu između njih.');
        if (!isBudgetGame()) return count === 1 ? ui('Click the next station to add the track between them.', 'Kliknite sljedeću stanicu da dodate prugu između njih.') : '';
        const { cashEur } = root.cityFinance.getState();
        return cashEur + 1 >= quote.totalEur ? ui(`You have ${formatCost(cashEur)}.`, `Imate ${formatCost(cashEur)}.`)
            : ui(`You have ${formatCost(cashEur)}, ${formatCost(quote.totalEur - cashEur)} short. Sell land, borrow or choose fewer stations.`,
                `Imate ${formatCost(cashEur)}, nedostaje ${formatCost(quote.totalEur - cashEur)}. Prodajte zemljište, posudite ili odaberite manje stanica.`);
    }

    // The money moves while the card is open, so its text is brought up to date with the panel.
    function refresh() {
        if (!active()) return;
        text(field('hint'), hint());
        const build = field('build');
        build.hidden = !isBudgetGame();
        build.disabled = !quote || quote.nothingLeft || !quote.grounded || !root.cityFinance.canAfford(quote.totalEur).ok;
        text(build, quote && !quote.nothingLeft && quote.grounded ? ui(`Build for ${formatCost(quote.totalEur)}`, `Izgradi za ${formatCost(quote.totalEur)}`) : ui('Build', 'Izgradi'));
    }

    function render() {
        // What was picked may have been removed or split since.
        picked.stations = picked.stations.filter(station => project.stations.includes(station));
        picked.tracks = picked.tracks.filter(track => project.tracks.includes(track));
        const any = picked.stations.length || picked.tracks.length;
        section = any ? sectionOf(picked.stations, picked.tracks) : null;
        quote = section ? sectionQuote(section) : null;
        const list = field('figures');
        list.hidden = !quote || quote.nothingLeft;
        list.innerHTML = list.hidden ? '' : figures();
        field('clear').disabled = !any;
        refresh();
        draw();
    }

    // The next station of the section; the one at its end takes the last step back.
    function click(type, object) {
        if (!active()) return false;
        const track = type === 'track' ? object : null, station = type === 'station' ? object : null;
        if (track) {
            picked.tracks = picked.tracks.includes(track) ? picked.tracks.filter(other => other !== track) : [...picked.tracks, track];
        } else if (station) {
            const { stations } = picked;
            if (stations.at(-1) === station) stations.pop();
            else if (!sectionOf([...stations.slice(-1), station])) {
                setStatusMessage(ui('No drawn track joins these stations.', 'Nacrtane trase ne spajaju te stanice.'), true);
                return true;
            } else if (!stations.includes(station)) stations.push(station);
        }
        render();
        return true;
    }

    function open(station = null) {
        if (!project.tracks.length) return;
        if (hasDraftLine()) {
            setStatusMessage(ui('Finish the track you are drawing first.', 'Najprije završite trasu koju crtate.'), true);
            return;
        }
        root.gameReplay?.close();
        root.view3d?.showMap();
        setMode('explore');
        if (selectedObject) deselectObject();
        closeSidebarOnMobile();
        picked = { stations: station ? [station] : [], tracks: [] };
        card.hidden = false;
        document.body.classList.add('is-choosing-section');
        render();
    }

    function close() {
        if (!active()) return;
        picked = section = quote = null;
        card.hidden = true;
        document.body.classList.remove('is-choosing-section');
        draw();
    }

    text(field('title'), ui('Section', 'Dionica'));
    card.setAttribute('aria-label', ui('Section', 'Dionica'));
    text(field('clear'), ui('Clear', 'Očisti'));
    text(field('close'), ui('Close', 'Zatvori'));
    field('close').onclick = close;
    field('clear').onclick = () => { picked = { stations: [], tracks: [] }; render(); };
    field('build').onclick = () => {
        if (!section || !buildSection(section)) return refresh();
        // The next section goes on from where this one ended.
        picked = { stations: picked.stations.slice(-1), tracks: [] };
        render();
    };
    document.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || !active() || event.defaultPrevented) return;
        event.preventDefault();
        close();
    }, true);

    root.sectionPicker = Object.freeze({ active, open, close, click, refresh, render: () => { if (active()) render(); } });
})(window);
