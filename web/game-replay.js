// The game played back: a timeline from the first day to today, with everything on the map as it stood then. It shows
// the result over time; what was drawn and undone is not in it. Nothing can be edited while it is open, and closing it
// returns to today. It reads the running game, so an opened shared game plays back the same way.
(function (root) {
    'use strict';
    const PLAY_SECONDS = 20;
    const bar = document.getElementById('gameReplay');
    const range = bar.querySelector('input');
    const field = name => bar.querySelector(`[data-replay="${name}"]`);
    let shown = null, playing = null, wasUnlocked = false;

    const day = () => shown;
    const text = (element, value) => { if (element.textContent !== value) element.textContent = value; };

    function drawNetwork() {
        for (const [object, layers] of networkLayers()) {
            const absent = shown !== null && buildLedger.dayOf(object) > shown;
            for (const layer of layers) eachLayerElement(layer, element => element.classList.toggle('is-not-built', absent));
        }
    }

    function told(entry) {
        if (entry.type === 'parcel') return ui(`Parcel ${entry.parcelNumber || ''} sold, +${formatCost(entry.eur)}`, `Prodana čestica ${entry.parcelNumber || ''}, +${formatCost(entry.eur)}`);
        if (entry.type === 'plot') return ui(`Plots sold, +${formatCost(entry.eur)}`, `Prodane parcele, +${formatCost(entry.eur)}`);
        if (entry.type === 'expropriation') return ui(`Expropriation started, −${formatCost(-entry.eur)}`, `Pokrenuto izvlaštenje, −${formatCost(-entry.eur)}`);
        if (entry.type === 'loan') return ui(`Loan taken, +${formatCost(entry.eur)}`, `Podignut kredit, +${formatCost(entry.eur)}`);
        const param = root.__gameParams.LIST.find(item => item.key === entry.key);
        return ui(`Setting changed: ${param.en}`, `Promijenjena postavka: ${param.hr}`);
    }

    function show(next) {
        const state = root.cityFinance.getState();
        shown = Math.min(state.simDaysElapsed, Math.max(0, next));
        range.value = String(shown);
        const date = gameDateLabel(shown);
        range.setAttribute('aria-valuetext', date);
        text(field('date'), date);
        const { cashEur, residents, jobs } = root.__gameSave.figuresAt(state, shown);
        text(field('cash'), formatCost(cashEur));
        const trains = project.lines.reduce((sum, line) => sum + lineFleet(line).trainDays.filter(bought => bought <= shown).length, 0);
        const tracks = project.tracks.filter(track => buildLedger.dayOf(track) <= shown);
        text(field('built'), ui(`${I18N.formatDecimal(tracks.reduce((sum, track) => sum + track.lengthKm, 0), 1)} km · ${formatNumber(trains)} trains`,
            `${I18N.formatDecimal(tracks.reduce((sum, track) => sum + track.lengthKm, 0), 1)} km · vlakova: ${formatNumber(trains)}`));
        text(field('reach'), ui(`${formatNumber(residents)} residents · ${formatNumber(jobs)} jobs`, `${formatNumber(residents)} stan. · ${formatNumber(jobs)} r. mj.`));
        // Several plots sold together are one event.
        const latest = root.__gameSave.events(state).filter(entry => entry.day <= shown).at(-1);
        const together = latest?.type === 'plot' ? state.entries.filter(entry => entry.type === 'plot' && entry.plan === latest.plan && entry.day === latest.day) : [];
        text(field('event'), latest ? told(together.length ? { ...latest, eur: together.reduce((sum, { eur }) => sum + eur, 0) } : latest) : '');
        drawNetwork();
        drawUgtPlansAt(shown);
        syncFinanceParcelOverlays();
    }

    function setPlaying(on) {
        cancelAnimationFrame(playing);
        playing = null;
        const button = field('play');
        button.classList.toggle('is-playing', on);
        button.setAttribute('aria-label', on ? ui('Pause', 'Pauziraj') : ui('Play', 'Reproduciraj'));
        if (!on) return;
        const end = Number(range.max);
        if (shown >= end) show(0);
        let last = null, position = shown;
        const step = now => {
            position += last === null ? 0 : Math.min(0.25, (now - last) / 1000) * end / PLAY_SECONDS;
            last = now;
            show(position);
            if (position < end) playing = requestAnimationFrame(step);
            else setPlaying(false);
        };
        playing = requestAnimationFrame(step);
    }

    function open() {
        if (shown !== null || !(budgetDay() > 0)) return;
        wasUnlocked = isEditingUnlocked();
        root.sectionPicker.close();
        if (selectedObject) deselectObject();
        setEditUnlocked(false);
        closeSidebarOnMobile();
        root.simClock.hold(true);
        range.max = String(budgetDay());
        bar.hidden = false;
        document.body.classList.add('is-replaying');
        document.getElementById('controls').inert = true;
        show(0);
        setPlaying(true);
        field('play').focus({ preventScroll: true });
    }

    function close() {
        if (shown === null) return;
        setPlaying(false);
        shown = null;
        bar.hidden = true;
        document.body.classList.remove('is-replaying');
        document.getElementById('controls').inert = false;
        drawNetwork();
        drawUgtPlansAt(budgetDay());
        syncFinanceParcelOverlays();
        root.simClock.hold(false);
        setEditUnlocked(wasUnlocked);
        root.refreshPlayPanel?.();
    }

    bar.setAttribute('aria-label', ui('Replay', 'Reprodukcija'));
    text(field('title'), ui('Replay', 'Reprodukcija'));
    field('close').textContent = ui('Back to today', 'Natrag na danas');
    range.setAttribute('aria-label', ui('Date', 'Datum'));
    range.addEventListener('input', () => { setPlaying(false); show(Number(range.value)); });
    field('play').addEventListener('click', () => setPlaying(playing === null));
    field('close').addEventListener('click', close);
    document.addEventListener('keydown', event => {
        if (shown === null) return;
        // The planner's own shortcuts would act on what is not on the map.
        event.stopImmediatePropagation();
        if (event.key === 'Escape') close();
    }, true);
    // Markings drawn again after a zoom come back without their state.
    map.on('zoomend', () => { if (shown !== null) requestAnimationFrame(drawNetwork); });

    root.gameReplay = Object.freeze({ day, open, close });
})(window);
