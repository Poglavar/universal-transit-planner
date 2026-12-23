// The speed of the budget calendar. It is its own control: trains keep to the simulation clock (sim-clock.js), where
// a year would take weeks. At speeds that no train could follow the vehicles leave the map, and with them the work of
// moving them and their passengers; fares do not depend on them.
(function (root) {
    'use strict';
    const SPEEDS = Object.freeze([
        { secondsPerYear: 180, vehicles: true }, { secondsPerYear: 60, vehicles: true },
        { secondsPerYear: 20, vehicles: false }, { secondsPerYear: 5, vehicles: false },
    ].map(Object.freeze));
    const listeners = new Set();
    let speed = 0, paused = false, wanted = true, held = false;

    function change(apply) {
        apply();
        for (const listener of listeners) listener();
    }

    root.gameCalendar = Object.freeze({
        SPEEDS,
        speed: () => speed,
        setSpeed: index => change(() => { if (SPEEDS[index]) { speed = index; paused = false; } }),
        paused: () => paused,
        setPaused: value => change(() => { paused = Boolean(value); }),
        // The replay stops the game while it is open.
        hold: value => change(() => { held = Boolean(value); }),
        vehiclesWanted: () => wanted,
        setVehiclesWanted: value => change(() => { wanted = Boolean(value); }),
        vehiclesFit: () => SPEEDS[speed].vehicles,
        vehiclesShown: () => !held && wanted && (paused || SPEEDS[speed].vehicles),
        // Budget days that pass in this many seconds.
        days: seconds => (paused || held ? 0 : seconds * 365 / SPEEDS[speed].secondsPerYear),
        onChange: listener => listeners.add(listener),
    });
})(globalThis);
