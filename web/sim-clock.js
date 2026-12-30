// The one clock of the page: the time of day all vehicles keep to (the project's lines and the existing trams and
// trains), and the calendar of the game. One play button and one row of speeds run both. The first speeds are for
// watching trains through a day, and the calendar stands still. At the others years pass; at the two fastest no
// vehicle could be followed, so they leave the map, and with them the work of moving them and their passengers.
// Fares do not depend on them. The icon that opens its controls is #simPanel; the Play tab names the speeds too.

(function () {
    'use strict';

    const SPEEDS = Object.freeze([
        ...[1, 4, 16, 64, 360].map(trains => ({ trains, secondsPerYear: null, vehicles: true })),
        { trains: 16, secondsPerYear: 180, vehicles: true }, { trains: 16, secondsPerYear: 60, vehicles: true },
        { trains: 16, secondsPerYear: 20, vehicles: false }, { trains: 16, secondsPerYear: 5, vehicles: false },
    ].map(Object.freeze));
    const WATCH = 1; // 4x
    const FIRST_YEARS = SPEEDS.findIndex(speed => speed.secondsPerYear);

    const listeners = new Set();
    let speedIndex = WATCH;
    // It runs from the start, so trains are seen moving; for someone who asked for less motion it waits for play.
    // The replay holds it while it is open.
    let paused = window.__reducedMotion === true;
    let held = false;
    let vehiclesWanted = true;
    const speed = () => SPEEDS[speedIndex];
    const isRunning = () => !paused && !held;

    // Applies a change of speed or state, from the present moment on.
    function change(apply) {
        reanchor();
        apply();
        updatePanel();
        for (const listener of listeners) listener();
    }

    // Anchor-based time: sim time = anchorSimSec + (wallNow - anchorWallSec) * speed.
    // The hot path uses performance.now(); formatting in the manifest timezone
    // is only needed once to choose the initial time of day.
    let anchorWallSec = null;
    let anchorSimSec = null;

    function getWallElapsedSec() {
        return (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
    }

    function getLocalSecSinceMidnight() {
        const now = new Date();
        const timeZone = window.__TRANSIT_RUNTIME_CONFIG__?.city?.timezone || 'UTC';
        const localTime = now.toLocaleString('en-US', { timeZone, hour12: false });
        const parts = localTime.split(', ')[1].split(':');
        const h = parseInt(parts[0]) % 24;
        const m = parseInt(parts[1]);
        const s = parseInt(parts[2]);
        return h * 3600 + m * 60 + s + now.getMilliseconds() / 1000;
    }

    function initAnchor() {
        anchorWallSec = getWallElapsedSec();
        anchorSimSec = getLocalSecSinceMidnight();
    }

    function getSimTimeSec() {
        if (anchorWallSec === null) initAnchor();
        if (!isRunning()) return anchorSimSec;
        const elapsed = getWallElapsedSec() - anchorWallSec;
        return anchorSimSec + elapsed * speed().trains;
    }

    function getSimHour() {
        const sec = getSimTimeSec();
        return ((sec % 86400) + 86400) % 86400 / 3600;
    }

    function getSpeedMultiplier() {
        return isRunning() ? speed().trains : 0;
    }

    function reanchor() {
        if (anchorWallSec !== null) {
            anchorSimSec = getSimTimeSec();
            anchorWallSec = getWallElapsedSec();
        }
    }

    const setSpeed = index => change(() => { speedIndex = Math.max(0, Math.min(SPEEDS.length - 1, index)); });
    const setPaused = value => change(() => { paused = Boolean(value); });

    // Jumps the simulated clock to the given hour-of-day (0-24, fractional OK).
    // Wall-clock anchor is reset to now so time continues forward from the
    // jump point at the current speed multiplier.
    function setSimHour(hour) {
        if (!isFinite(hour)) return;
        const h = ((hour % 24) + 24) % 24;
        if (anchorWallSec === null) initAnchor();
        anchorSimSec = h * 3600;
        anchorWallSec = getWallElapsedSec();
        for (const listener of listeners) listener();
    }

    function formatHourMinute(hour) {
        const h = Math.floor(hour) % 24;
        const m = Math.floor((hour % 1) * 60);
        return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
    }

    // Accepts "HH:MM", "HH:MM:SS", "HH" (integer hour), or decimal "HH.H".
    // Returns a number in [0, 24) or null when unparseable.
    function parseHourInput(text) {
        const s = String(text || '').trim();
        if (!s) return null;
        const colon = s.match(/^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/);
        if (colon) {
            const h = parseInt(colon[1], 10);
            const m = parseInt(colon[2], 10);
            const sec = colon[3] ? parseInt(colon[3], 10) : 0;
            if (h >= 0 && h < 24 && m >= 0 && m < 60 && sec >= 0 && sec < 60) {
                return h + m / 60 + sec / 3600;
            }
            return null;
        }
        const num = parseFloat(s);
        if (isFinite(num) && num >= 0 && num < 24) return num;
        return null;
    }

    function bindTimeDisplay() {
        const display = document.getElementById('timeClockDisplay');
        if (!display) return;
        display.title = inWords('Click to type a time (HH:MM)', 'Klikni za promjenu vremena (HH:MM)');
        display.addEventListener('click', () => {
            // dataset.editing is also read by transit.js's per-frame clock
            // refresh to avoid clobbering the input while it's focused.
            // The panel shows a date while years pass.
            if (display.dataset.editing === 'true' || speed().secondsPerYear) return;
            display.dataset.editing = 'true';

            const current = display.textContent || formatHourMinute(getSimHour());
            const input = document.createElement('input');
            input.type = 'text';
            input.value = current;
            input.maxLength = 8;
            input.setAttribute('aria-label', 'Simulirano vrijeme');
            input.className = 'time-clock-input';
            display.textContent = '';
            display.appendChild(input);
            input.focus();
            input.select();

            const finish = (commit) => {
                if (display.dataset.editing !== 'true') return;
                if (commit) {
                    const parsed = parseHourInput(input.value);
                    if (parsed != null) setSimHour(parsed);
                }
                delete display.dataset.editing;
                display.textContent = formatHourMinute(getSimHour());
            };
            input.addEventListener('keydown', (e) => {
                if (e.key === 'Enter')  { e.preventDefault(); finish(true); }
                else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
            });
            input.addEventListener('blur', () => finish(true));
        });
    }

    // ─── UI Binding ────────────────────────────────────────────────────────

    const ICONS = { play: 'M8 5v14l11-7z', pause: 'M7 5h4v14H7zm6 0h4v14h-4z' };
    const inWords = (en, hr) => (document.documentElement.lang === 'hr' ? hr : en);
    // "4×", or how long a year takes; where it is narrow it breaks after the slash.
    function speedLabel(index = speedIndex) {
        const { trains, secondsPerYear } = SPEEDS[index];
        if (!secondsPerYear) return `${trains}×`;
        return `${secondsPerYear < 60 ? `${secondsPerYear}\u00a0s` : `${secondsPerYear / 60}\u00a0min`}/\u200b${inWords('yr', 'god.')}`;
    }

    const control = name => document.getElementById(name);
    function updatePanel() {
        const play = control('toggleSimPlayPause');
        if (!play) return;
        control('simSpeedLabel').textContent = speedLabel();
        control('simSpeedDown').disabled = speedIndex === 0;
        control('simSpeedUp').disabled = speedIndex === SPEEDS.length - 1;
        play.querySelector('path').setAttribute('d', paused ? ICONS.play : ICONS.pause);
        const label = paused ? inWords('Play', 'Pokreni') : inWords('Pause', 'Pauziraj');
        play.setAttribute('aria-label', label);
        play.title = `${label} (P)`;
        play.setAttribute('aria-pressed', String(!paused));
        control('simPanel').classList.toggle('is-paused', paused);
        // While years pass the clock shows a date, and there is no hour to choose.
        control('simTimeRange').hidden = Boolean(speed().secondsPerYear);
    }

    function setOpen(open) {
        control('simPanelSheet').hidden = !open;
        control('simPanelToggle').setAttribute('aria-expanded', String(open));
    }

    function bindUI() {
        const toggle = control('simPanelToggle');
        const close = control('closeSimPanel');
        // The icon takes the focus back from what is closed.
        const closePanel = () => { setOpen(false); toggle.focus(); };
        const range = control('simTimeRange');
        toggle.title = inWords('Time and speed', 'Vrijeme i brzina');
        toggle.setAttribute('aria-label', toggle.title);
        range.setAttribute('aria-label', inWords('Time of day', 'Doba dana'));
        toggle.addEventListener('click', () => setOpen(control('simPanelSheet').hidden));
        close.title = inWords('Close', 'Zatvori');
        close.setAttribute('aria-label', close.title);
        close.addEventListener('click', closePanel);
        // Escape while an hour is typed only leaves the field.
        control('simPanel').addEventListener('keydown', event => {
            if (event.key !== 'Escape' || event.defaultPrevented || control('simPanelSheet').hidden) return;
            event.preventDefault();
            closePanel();
        });
        range.addEventListener('input', () => setSimHour(Number(range.value) / 60));
        control('simSpeedDown').addEventListener('click', () => setSpeed(speedIndex - 1));
        control('simSpeedUp').addEventListener('click', () => setSpeed(speedIndex + 1));
        control('toggleSimPlayPause').addEventListener('click', () => setPaused(!paused));
        bindTimeDisplay();
        updatePanel();
    }

    if (control('simPanel')) bindUI();
    else document.addEventListener('DOMContentLoaded', () => { if (control('simPanel')) bindUI(); });

    window.simClock = {
        SPEEDS,
        getSimTimeSec,
        getSimHour,
        getSpeedMultiplier,
        setSimHour,
        speed: () => speedIndex,
        setSpeed,
        speedLabel,
        // From watching trains to years, at the slowest of those speeds.
        playYears: () => { if (!speed().secondsPerYear) setSpeed(FIRST_YEARS); },
        isPaused: () => paused,
        setPaused,
        hold: value => change(() => { held = Boolean(value); }),
        showsDate: () => Boolean(speed().secondsPerYear),
        // Days of the calendar that pass in this many seconds.
        days: seconds => (isRunning() && speed().secondsPerYear ? seconds * 365 / speed().secondsPerYear : 0),
        vehiclesFit: () => speed().vehicles,
        setVehiclesWanted: value => change(() => { vehiclesWanted = Boolean(value); }),
        vehiclesShown: () => !held && vehiclesWanted && (paused || speed().vehicles),
        onChange: listener => listeners.add(listener),
        setSimActive: () => {},
    };
})();
