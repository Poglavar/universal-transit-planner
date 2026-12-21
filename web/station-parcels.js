// One inspector per planner. Parcel data never enters project state, a save,
// the station preview, or the queue for population and routing work.
(function (root) {
    'use strict';

    function createInspector({ request, update, delay = 160 }) {
        const cache = new WeakMap();
        let current = null;

        function select(polygon) {
            if (current?.polygon === polygon) return;
            if (current) {
                clearTimeout(current.timer);
                current.controller.abort();
                current = null;
            }
            if (!polygon || cache.has(polygon)) return;

            // Skip stations passed over quickly and discard late responses,
            // even if the request has already finished when selection changes.
            const controller = new AbortController();
            current = { polygon, controller };
            current.timer = setTimeout(async () => {
                try {
                    const data = await request(polygon, controller.signal);
                    if (controller.signal.aborted) return;
                    cache.set(polygon, data);
                    current = null;
                } catch {
                    if (controller.signal.aborted) return;
                    current.failed = true;
                }
                update();
            }, delay);
        }

        function read(polygon) {
            if (!polygon || (current?.polygon === polygon && current.failed)) return null;
            return cache.get(polygon); // undefined while loading, null if unavailable
        }
        return { select, read };
    }

    function markup(data, mode, ui, format) {
        const heading = ui('Parcels', 'Parcele');
        if (data === null) return '<div class="sel-parcel-note">' +
            ui('Parcel data unavailable', 'Podaci o parcelama nisu dostupni') + '</div>';

        const area = mode === 'area';
        const rows = [
            ['all', ui('All parcels', 'Ukupno parcela')],
            ['upToFive', ui('Up to 5 owners', 'Do 5 suvlasnika')],
            ['upToThree', ui('Up to 3 owners', 'Do 3 suvlasnika')],
            ['sole', ui('One owner', 'Jedan vlasnik')],
            ['individuals', ui('Individuals', 'Fizičke osobe')],
            ['companies', ui('Companies', 'Tvrtke')],
            ['public', ui('Public ownership', 'Javno vlasništvo')],
        ];
        function row(label, value) {
            return '<div class="sel-row"><span class="sel-label">' + label +
                '</span><span class="sel-value">' + value + '</span></div>';
        }
        const owners = data === undefined ? '…' : data.distinctOwners == null ? '—'
            : (data.estimated ? '≈ ' : '') + format(data.distinctOwners);
        const toggle = (id, label) => '<button type="button" data-parcel-mode="' + id +
            '" aria-pressed="' + (mode === id) + '">' + label + '</button>';
        const measures = rows.map(([key, label]) => {
            if (!data) return row(label, '…');
            if (key !== 'all' && !data.covered) return row(label, '—');
            const total = data[key];
            return row(label, area ? format(total.areaM2) + ' m²' : format(total.count));
        }).join('');
        const note = data ? ui('Ownership recorded for ', 'Poznato vlasništvo za ') +
            format(data.covered) + ' / ' + format(data.all.count) + ui(' parcels.', ' parcela.') +
            (data.estimated ? ui(' ≈ Names used where IDs are missing.', ' ≈ Bez OIB-a vlasnike razlikujemo po imenu.') : '')
            : ui('Loading parcel data…', 'Učitavanje podataka o parcelama…');

        return row(ui('Distinct owners', 'Suvlasnika'), owners) +
            '<div class="sel-parcel-header"><strong>' + heading + '</strong>' +
            '<div role="group" aria-label="' + heading + '">' + toggle('count', ui('Count', 'Broj')) +
            toggle('area', ui('Area', 'Površina')) + '</div></div>' + measures +
            '<div class="sel-parcel-note">' + note + '</div>' +
            '<details class="sel-parcel-note"><summary>' + ui('How parcels are counted', 'Kako se računaju parcele') + '</summary>' +
            ui('Each parcel counts once, even if only part is in walking range. Only the area inside counts. Owner types exclude mixed ownership. Source: cadastre and land register.',
                'Broji se svaka parcela koja je barem dijelom u dosegu hodanja. Površina obuhvaća samo dio u dosegu. Mješovito vlasništvo ne ulazi u zadnje tri skupine. Izvori su katastar i zemljišne knjige.') +
            '</details>';
    }

    root.__stationParcels = { createInspector, markup };
}(globalThis));
