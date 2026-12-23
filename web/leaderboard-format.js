// Timestamp formatting and comparison for the leaderboard tables. Extracted from
// leaderboard.js so it can be unit-tested in node: the display format drops the
// year, which makes the sort comparison and the rendered text two different
// things that must not be confused for one another.

(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.__leaderboardFormat = api;
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const DEFAULT_WALK_MINUTES = 10;
    const PARCEL_COLUMNS = Object.freeze([
        { key: 'parcels_all', field: 'all' },
        { key: 'parcels_owners', field: 'distinctOwners' },
        { key: 'parcels_up_to_five', field: 'upToFive' },
        { key: 'parcels_up_to_three', field: 'upToThree' },
        { key: 'parcels_sole', field: 'sole' },
        { key: 'parcels_individuals', field: 'individuals' },
        { key: 'parcels_companies', field: 'companies' },
        { key: 'parcels_public', field: 'public' },
    ]);
    const PARCEL_FIELD_BY_KEY = Object.freeze(Object.fromEntries(
        PARCEL_COLUMNS.map(({ key, field }) => [key, field]),
    ));
    const SHORT_MONTHS_HR = [
        'sij', 'velj', 'ožu', 'tra', 'svi', 'lip', 'srp', 'kol', 'ruj', 'lis', 'stu', 'pro',
    ];
    const SHORT_MONTHS_EN = [
        'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
    ];
    const LEADERBOARD_TAB_QUERY = {
        ranked: 'ranked',
        funded: 'funded',
        unranked: 'unranked',
        existing: 'existing',
    };

    // dd.mon.hh:mm in the reader's own timezone (26.srp.15:09). Deliberately
    // narrow: the column exists to sort by recency and to tell two imports of the
    // same line apart, not to be read as a full date.
    function formatCreatedAt(value, locale = 'en') {
        if (value === null || value === undefined || value === '') return '';
        const at = new Date(value);
        if (Number.isNaN(at.getTime())) return '';
        const pad = number => String(number).padStart(2, '0');
        const months = String(locale).toLowerCase().startsWith('hr') ? SHORT_MONTHS_HR : SHORT_MONTHS_EN;
        return `${pad(at.getDate())}.${months[at.getMonth()]}.`
            + `${pad(at.getHours())}:${pad(at.getMinutes())}`;
    }

    // Sorting compares the INSTANT, never the rendered text — the format has no
    // year, so "31.pro.23:59" sorts after "01.sij.00:01" as a string while being
    // a year earlier. Unparseable stays null so the existing null-last ordering
    // handles a project with no timestamp.
    function timestampValue(value) {
        const at = Date.parse(value);
        return Number.isFinite(at) ? at : null;
    }

    function findProjectById(projectId, ...collections) {
        const wantedId = Number(projectId);
        if (!Number.isFinite(wantedId)) return null;
        for (const projects of collections) {
            if (!Array.isArray(projects)) continue;
            const project = projects.find(candidate => Number(candidate?.id) === wantedId);
            if (project) return project;
        }
        return null;
    }

    function normalizeLeaderboardTab(value) {
        const normalized = String(value || '').trim().toLowerCase();
        if (['unranked', 'nerangirani'].includes(normalized)) return 'unranked';
        if (['existing', 'funded'].includes(normalized)) return normalized;
        return 'ranked';
    }

    function leaderboardTabQueryValue(tab) {
        return LEADERBOARD_TAB_QUERY[normalizeLeaderboardTab(tab)];
    }

    // Reference-project imports used to append an implementation detail to the
    // public name. The Postojeće tab already supplies that context; keep stored
    // data untouched but present a clean railway name everywhere in the list
    // and in portable-export metadata/filenames.
    function displayProjectName(value) {
        const original = String(value ?? '').trim();
        if (!original) return '';
        const cleaned = original.replace(
            /\s*(?:[·•|–—-]\s*)?rekonstrukcija visinskog profila\s*$/iu,
            '',
        ).trim();
        return cleaned || original;
    }

    function formatWalkEstimate(seconds, locale = 'en') {
        const isCroatian = String(locale).toLowerCase().startsWith('hr');
        const value = Number(seconds);
        if (!Number.isFinite(value) || value <= 0) return isCroatian ? 'odmah' : 'instant';
        if (value < 60) return `~${Math.ceil(value)} s`;
        return `~${Math.max(1, Math.round(value / 60))} min`;
    }

    function walkProgressPercent(status) {
        if (!status || typeof status !== 'object') return 0;
        const totalStations = Math.max(0, Number(status.total_missing_stations) || 0);
        const totalProjects = Math.max(0, Number(status.total_projects) || 0);
        const totalUnits = totalStations + totalProjects;
        if (totalUnits <= 0) return 0;
        const doneStations = Math.min(totalStations, Math.max(0, Number(status.completed_stations) || 0));
        const doneProjects = Math.min(totalProjects, Math.max(0, Number(status.completed_projects) || 0));
        return Math.max(0, Math.min(100, Math.round(((doneStations + doneProjects) / totalUnits) * 100)));
    }

    function applyWalkOverrides(projects, walkRows) {
        if (!Array.isArray(projects)) return [];
        if (!Array.isArray(walkRows)) return projects.map(project => ({ ...project }));
        const byId = new Map(walkRows.map(row => [Number(row.id), row]));
        // Refuse partial snapshots so the table never mixes two different
        // walking catchments in the same ranking.
        if (projects.some(project => !byId.has(Number(project.id)))) {
            throw new Error('Incomplete walk-time snapshot');
        }
        return projects.map(project => {
            const override = byId.get(Number(project.id));
            const totalPopulation = Number(override.total_population) || 0;
            const totalJobs = Number(override.total_jobs) || 0;
            return {
                ...project,
                total_population: totalPopulation,
                total_jobs: totalJobs,
                cost_per_person: totalPopulation > 0 && override.cost_per_person != null
                    ? Number(override.cost_per_person) : null,
                cost_per_job: totalJobs > 0 && override.cost_per_job != null
                    ? Number(override.cost_per_job) : null,
                ...(override.parcels !== undefined ? { parcels: override.parcels } : {}),
            };
        });
    }

    function parcelMetricValue(parcels, keyOrField, mode = 'count') {
        if (!parcels || typeof parcels !== 'object') return null;
        const field = PARCEL_FIELD_BY_KEY[keyOrField] || keyOrField;
        if (field === 'distinctOwners') {
            const owners = Number(parcels.distinctOwners);
            return parcels.distinctOwners != null && Number.isFinite(owners) ? owners : null;
        }
        if (field !== 'all' && !parcels.covered) return null;
        const bucket = parcels[field];
        if (!bucket || typeof bucket !== 'object') return null;
        const raw = mode === 'area' ? bucket.areaM2 : bucket.count;
        const num = Number(raw);
        return raw != null && Number.isFinite(num) ? num : null;
    }

    function formatParcelArea(areaM2, locale = 'en') {
        const value = Number(areaM2);
        if (!Number.isFinite(value)) return '—';
        const ha = value / 10000;
        const formatted = ha.toLocaleString(locale, {
            minimumFractionDigits: 1,
            maximumFractionDigits: 1,
        });
        return `${formatted} ha`;
    }

    return {
        DEFAULT_WALK_MINUTES,
        LEADERBOARD_TAB_QUERY,
        PARCEL_COLUMNS,
        PARCEL_FIELD_BY_KEY,
        SHORT_MONTHS_EN,
        SHORT_MONTHS_HR,
        applyWalkOverrides,
        displayProjectName,
        formatParcelArea,
        formatWalkEstimate,
        leaderboardTabQueryValue,
        formatCreatedAt,
        normalizeLeaderboardTab,
        parcelMetricValue,
        timestampValue,
        findProjectById,
        walkProgressPercent,
    };
}));
