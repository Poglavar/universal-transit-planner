// The chainage table: one row per inter-station section, with what we computed
// from the reconstruction beside what HŽ Infrastruktura publishes.
//
// Rendering only. Everything numeric comes from planner-grade/line-chainage.js,
// which is unit-tested; this file must not compute a figure of its own, or the
// table and the model could disagree.

(function (root) {
    'use strict';

    const NUM = (value, digits = 0) => Number.isFinite(value)
        ? value.toFixed(digits).replace('.', ui('.', ',')) : '–';
    const KM = metres => NUM(metres / 1000, 2);
    const MIN = seconds => NUM(seconds / 60, 1);

    // Escapes quotes as well as angle brackets so the output is safe inside
    // title="..." attributes, not only in text nodes.
    function escapeHtml(value) {
        return String(value == null ? '' : value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    // An official figure inherited from an enclosing section is marked, and its
    // source named in the title, so the table never implies the annex names this
    // stretch when it does not.
    function officialCell(value, inherited, sourceName, suffix = '') {
        if (value == null) return '<td class="lcd-official lcd-missing">–</td>';
        const mark = inherited ? '<span class="lcd-inherited" aria-hidden="true">*</span>' : '';
        const title = inherited
            ? ` title="Iz nadređene službene dionice: ${escapeHtml(sourceName || '')}"`
            : '';
        return `<td class="lcd-official"${title}>${escapeHtml(value)}${escapeHtml(suffix)}${mark}</td>`;
    }

    function structureSummary(structures) {
        const parts = [];
        if (structures.tunnels) {
            parts.push(`${structures.tunnels} ${ui(structures.tunnels === 1 ? 'tunnel' : 'tunnels', structures.tunnels === 1 ? 'tunel' : 'tunela')}`
                + ` (${Math.round(structures.tunnelLengthM)} m)`);
        }
        if (structures.bridges) {
            const viaduct = structures.viaducts === structures.bridges;
            const label = viaduct
                ? ui(structures.bridges === 1 ? 'viaduct' : 'viaducts', structures.bridges === 1 ? 'vijadukt' : 'vijadukata')
                : ui(structures.bridges === 1 ? 'bridge' : 'bridges', structures.bridges === 1 ? 'most' : 'mostova');
            parts.push(`${structures.bridges} ${label}`
                + ` (${Math.round(structures.bridgeLengthM)} m)`);
        }
        if (Number.isFinite(structures.deepestCutM) && structures.deepestCutM < -1) {
            parts.push(`${ui('cut', 'usjek')} ${NUM(Math.abs(structures.deepestCutM), 1)} m`);
        }
        if (Number.isFinite(structures.highestFillM) && structures.highestFillM > 1) {
            parts.push(`${ui('fill', 'nasip')} ${NUM(structures.highestFillM, 1)} m`);
        }
        return parts.length ? parts.join(' · ') : ui('At grade', 'Na terenu');
    }

    function crossingSummary(levelCrossings) {
        if (!levelCrossings?.total) return '';
        const detail = Object.entries(levelCrossings.byProtection || {})
            .map(([kind, count]) => `${count} ${kind}`)
            .join(', ');
        return `${ui('level crossings', 'prijelazi')}: ${levelCrossings.total}${detail ? ` (${detail})` : ''}`;
    }

    function electricalValue(value, unit) {
        if (!Number.isFinite(value)) return null;
        if (unit === 'V' && Math.abs(value) >= 1000) {
            return NUM(value / 1000, value % 1000 ? 1 : 0) + ' kV';
        }
        return NUM(value, value % 1 ? 1 : 0) + ' ' + unit;
    }

    function electrificationSummary(electrification) {
        if (!electrification || electrification.status === 'unknown') return '–';
        if (electrification.status === 'none') return ui('No', 'Ne');
        const systems = [];
        for (const voltage of electrification.voltages || []) {
            systems.push(electricalValue(voltage, 'V'));
        }
        for (const frequency of electrification.frequencies || []) {
            systems.push(electricalValue(frequency, 'Hz'));
        }
        const system = systems.filter(Boolean).join(' · ');
        if (electrification.status === 'partial') {
            return KM(electrification.electrifiedLengthM) + ' / '
                + KM(electrification.lengthM) + ' km' + (system ? ' · ' + system : '');
        }
        return system || ui('Yes', 'Da');
    }

    function electrificationHeader(electrification) {
        if (!electrification || electrification.status === 'unknown') {
            return 'elektrifikacija nepoznata';
        }
        if (electrification.status === 'none') return 'nije elektrificirana';
        return KM(electrification.electrifiedLengthM) + ' km elektrificirano';
    }

    function electrificationTitle(electrification) {
        return (electrification?.runs || [])
            .filter(run => ['contact_line', 'rail'].includes(run.electrified))
            .map(run => {
                const values = [
                    electricalValue(run.voltage, 'V'),
                    electricalValue(run.frequency, 'Hz'),
                ].filter(Boolean).join(' · ');
                return 'km ' + KM(run.fromM) + '–' + KM(run.toM)
                    + (values ? ' (' + values + ')' : '');
            }).join('; ');
    }

    // The section's name with everything about it that is words, so the columns
    // beside it are figures only and fit a side panel.
    function sectionCell(section) {
        const electrified = electrificationSummary(section.electrification);
        const facts = [structureSummary(section.structures || {}),
            electrified === '–' ? '' : `${ui('electrified', 'elektrificirano')}: ${electrified}`,
            crossingSummary(section.levelCrossings)];
        return `<td class="lcd-section">${escapeHtml(section.from)} – ${escapeHtml(section.to)}
                    <small class="lcd-num">${interval(section)}</small>
                    <small>${escapeHtml(facts.filter(Boolean).join(' · '))}</small></td>`;
    }

    function electrificationRunsHtml(line) {
        const title = electrificationTitle(line.electrification);
        if (!title) return '';
        return '<div class="lcd-electrification-runs"><span aria-hidden="true"></span>'
            + 'Elektrificirano: ' + escapeHtml(title) + '</div>';
    }

    function officialSpeedLabel(official) {
        const low = Number(official?.restrictedSpeedKph);
        const high = Number(official?.permittedSpeedKph);
        const hasLow = Number.isFinite(low) && low > 0;
        const hasHigh = Number.isFinite(high) && high > 0;
        if (hasLow && hasHigh && low !== high) return `${Math.min(low, high)}–${Math.max(low, high)}`;
        if (hasHigh) return String(high);
        if (hasLow) return String(low);
        return null;
    }

    function rowHtml(section, index) {
        const official = section.official || {};
        const speed = section.speed || {};
        return `
        <tr class="lcd-row civil-objects-row is-locatable" data-locate data-entry="0" data-object="${index}" tabindex="0">
            ${sectionCell(section)}
            <td class="lcd-num">${KM(section.lengthM)}</td>
            <td class="lcd-num">${NUM(section.averageGradePermille, 1)}</td>
            <td class="lcd-num">${NUM(section.maxGradePermille, 1)}</td>
            ${officialCell(official.rulingGradePermille, official.rulingGradeInherited,
        official.rulingGradeSection, '‰')}
            ${officialCell(officialSpeedLabel(official), official.speedInherited,
        official.speedSection)}
            <td class="lcd-num">${NUM(speed.maxPossibleSpeedKph)}</td>
            <td class="lcd-num">${NUM(speed.averageSpeedKph)}</td>
            <td class="lcd-num">${MIN(speed.seconds || 0)}</td>
        </tr>`;
    }

    const ui = (en, hr) => root.__transitI18n?.currentLanguage === 'en' ? en : hr;
    const chainage = dM => root.__profileInspector.formatChainage(dM);
    const interval = row => chainage(row.fromM) + ' – ' + chainage(row.toM);

    // Proposed alignments have no published railway speed limits or crossings.
    // The railway timing model is for conventional trains, not proposed trams.
    function proposalHtml(line) {
        const name = line.segments[0].name;
        const decimal = value => NUM(value, 1);
        const rows = line.sections.map((section, index) => `
            <tr class="lcd-row civil-objects-row is-locatable" data-locate data-entry="0" data-object="${index}" tabindex="0">
                ${sectionCell(section)}
                <td class="lcd-num">${Math.round(section.lengthM)}</td>
                <td class="lcd-num">${decimal(section.averageGradePermille)}</td>
                <td class="lcd-num">${decimal(section.maxGradePermille)}</td>
            </tr>`).join('');
        return `<div class="lcd-title">
            <strong>${escapeHtml(name)}</strong>
            <span>${ui('Track length', 'Duljina trase')} · ${Math.round(line.lengthM)} m</span>
        </div>
        <div class="lcd-scroll"><table class="lcd-table">
            <thead>
                <tr>
                    <th rowspan="2" class="lcd-section">${ui('Section', 'Dionica')}</th>
                    <th rowspan="2">${ui('Length', 'Duljina')}<br>m</th>
                    <th colspan="2">${ui('Grade', 'Nagib')} ‰</th>
                </tr>
                <tr><th>${ui('mean', 'sred.')}</th><th>${ui('max.', 'maks.')}</th></tr>
            </thead>
            <tbody>${rows}</tbody>
        </table></div>
        <p class="lcd-note">${ui('Chainage starts at 0+000. A position of 1+250 is 1,250 m from the start of the track.',
            'Stacionaža počinje na 0+000. Oznaka 1+250 znači 1 250 m od početka trase.')}</p>`;
    }

    function tableHtml(line, options = {}) {
        if (options.proposal) return proposalHtml(line);
        const seamNote = (line.seams || []).some(seam => seam.seamM > 5)
            ? `<p class="lcd-note lcd-warn">Spoj segmenata nije točan: `
                + `${line.seams.filter(s => s.seamM > 5).map(s => `${s.seamM.toFixed(0)} m`).join(', ')}</p>`
            : '';
        // Not a warning: a reconstruction that meets this one only at a terminus is
        // a DIFFERENT line (Zagreb Gk – Hrvatski Leskovac shares the station, not
        // the route), and joining it would double the line back on itself. Saying
        // so plainly beats an alarming "failed to join".
        const unjoinedNote = (line.unjoined || []).length
            ? `<p class="lcd-note">Nije uključeno kao nastavak — druga pruga na istom kolodvoru:
                ${escapeHtml(line.unjoined.join(', '))}</p>`
            : '';
        const timingBasis = line.totals.officialSpeedLengthM > 0
            ? 'uz službena ograničenja'
            : 'prema rekonstruiranoj geometriji';
        return `
        <div class="lcd-head">
            <div class="lcd-title">
                <strong>${escapeHtml((line.refs || []).join(' + ') || ui('Railway', 'Pruga'))}</strong>
                <span>${KM(line.lengthM)} km · ${MIN(line.totals.seconds)} min u prolazu (${timingBasis})
                    · ${line.sections.length} dionica
                    · ${electrificationHeader(line.electrification)}
                    · ${line.totals.levelCrossings} prijelaza
                    · ${line.totals.tunnels} tunela / ${line.totals.bridges} mostova</span>
            </div>
            <div class="lcd-from">${escapeHtml((line.segments || []).map(s => s.name).join('  +  '))}</div>
            ${electrificationRunsHtml(line)}
            ${seamNote}${unjoinedNote}
        </div>
        <div class="lcd-scroll">
        <table class="lcd-table">
            <thead>
                <tr>
                    <th rowspan="2" class="lcd-section">Dionica</th>
                    <th rowspan="2">Duljina<br>km</th>
                    <th colspan="2">Nagib ‰</th>
                    <th colspan="2" class="lcd-official-group">Službeno</th>
                    <th colspan="2">Vožnja km/h</th>
                    <!-- Its own column, not a third "Moguće" one: minutes under a
                         speed group read as a 4 km/h minimum speed. -->
                    <th rowspan="2">Vrijeme<br>min</th>
                </tr>
                <tr>
                    <th>sred.</th><th>maks.</th>
                    <th class="lcd-official-group">mjerodavni</th>
                    <th class="lcd-official-group">brzina</th>
                    <th>teh. maks.</th><th>prosjek</th>
                </tr>
            </thead>
            <tbody>${line.sections.map(rowHtml).join('')}</tbody>
        </table>
        </div>
        <p class="lcd-note">
            <span class="lcd-inherited">*</span> preuzeto iz nadređene službene dionice —
            službeni prilozi dijele prugu samo na kolodvore, a ova tablica i na stajališta.
            Stupci „Službeno“ su iz Izvješća o mreži (prilog 2.18 mjerodavni nagib, 2.13 dopuštena brzina);
            raspon poput 80–90 znači da prilog unutar te dionice objavljuje više ograničenja.
            „Teh. maks.“ je iz rekonstruirane geometrije (zavoji i nagibi), bez signalizacije i stanja
            pruge. „Prosjek“ i vrijeme poštuju službenu brzinu gdje je objavljena; dok službene
            kilometarske poddionice ne registriramo na stacionažu rekonstruirane pruge, za cijeli prikazani
            red konzervativno se primjenjuje niža vrijednost objavljenog raspona.
        </p>`;
    }

    root.__lineChainageTable = {
        tableHtml,
        structureSummary,
        electrificationSummary,
        electrificationHeader,
        electrificationTitle,
        officialSpeedLabel,
    };
}(typeof self !== 'undefined' ? self : this));
