(function () {
    const contentDiv = document.getElementById('content');
    const feedbackDiv = document.getElementById('feedback');
    const openPricesBtn = document.getElementById('openPrices');
    const backToPlannerLink = document.getElementById('backToPlannerLink');
    const pricesModal = document.getElementById('pricesModal');
    const pricesGrid = document.getElementById('pricesGrid');
    const resetPricesBtn = document.getElementById('resetPrices');
    const cancelPricesBtn = document.getElementById('cancelPrices');
    const savePricesBtn = document.getElementById('savePrices');

    const pricingApi = window.TransitPricing || null;
    const projectExportApi = window.__transitProjectExport || null;
    // Timestamp formatting/comparison lives in leaderboard-format.js so it is
    // unit-testable without a browser (see leaderboard-format.test.mjs).
    const {
        DEFAULT_WALK_MINUTES,
        PARCEL_FIELD_BY_KEY,
        applyWalkOverrides,
        displayProjectName,
        formatParcelArea,
        formatWalkEstimate,
        leaderboardTabQueryValue,
        findProjectById,
        formatCreatedAt,
        normalizeLeaderboardTab,
        parcelMetricValue,
        timestampValue,
        walkProgressPercent,
    } = window.__leaderboardFormat;
    const i18n = window.__transitI18n;
    const UI_LOCALE = i18n?.locale || 'en';
    const isCroatian = i18n?.currentLanguage === 'hr';
    const ui = (english, croatian) => isCroatian ? croatian : english;
    const host = window.frameElement?.leaderboardHost;
    const from = new URLSearchParams(location.search).get('from');
    const defaultPrices = document.getElementById('defaultPrices');
    const myPrices = document.getElementById('myPrices');
    const priceMode = document.getElementById('priceMode');
    const calculatedAt = document.getElementById('boardCalculatedAt');
    const walkTimeBar = document.getElementById('walkTimeBar');
    const walkTimeLabel = document.getElementById('walkTimeLabel');
    const walkTimeSlider = document.getElementById('walkTimeSlider');
    const walkTimeValue = document.getElementById('walkTimeValue');
    const recalcWalkBtn = document.getElementById('recalcWalkBtn');
    const resetWalkBtn = document.getElementById('resetWalkBtn');
    const walkProgressWrap = document.getElementById('walkProgressWrap');
    const walkProgress = document.getElementById('walkProgress');
    const walkProgressText = document.getElementById('walkProgressText');
    const parcelModeGroup = document.getElementById('parcelModeGroup');
    const parcelModeLabel = document.getElementById('parcelModeLabel');
    const parcelModeSwitch = document.getElementById('parcelModeSwitch');
    const parcelModeCountBtn = document.getElementById('parcelModeCount');
    const parcelModeAreaBtn = document.getElementById('parcelModeArea');
    function showCalculationTime(value) {
        const at = timestampValue(value);
        calculatedAt.hidden = at === null;
        if (at === null) return;
        const date = new Date(at);
        calculatedAt.dateTime = date.toISOString();
        calculatedAt.textContent = ui('Last calculated', 'Zadnji izračun') + ' · '
            + date.toLocaleString(UI_LOCALE, { dateStyle: 'medium', timeStyle: 'short' });
    }
    document.body.classList.toggle('board-embedded', Boolean(host));
    document.querySelector('.board-help').open = !host;
    document.getElementById('boardHelpTitle').textContent = ui('How rankings work', 'Kako se računa poredak');
    priceMode.setAttribute('aria-label', ui('Construction prices', 'Cijene gradnje'));
    defaultPrices.textContent = ui('Default prices', 'Zadane cijene');
    myPrices.textContent = ui('My prices', 'Moje cijene');
    const APP_CONFIG = window.__TRANSIT_RUNTIME_CONFIG__ || {};
    const TEST_CONFIG = window.__TRANSIT_TEST_CONFIG ?? window.__TRANSIT_TEST_CONFIG__ ?? {};
    const API_BASE_URL = APP_CONFIG.apiBaseUrl;
    if (!APP_CONFIG.capabilities?.persistence || !API_BASE_URL) {
        contentDiv.innerHTML = `<div class="empty">${ui(
            'This city does not provide shared project storage or a leaderboard.',
            'Ovaj grad nema spremanje dijeljenih projekata ni ljestvicu.',
        )}</div>`;
        document.querySelector('.leaderboard-tabs')?.setAttribute('hidden', '');
        openPricesBtn?.setAttribute('hidden', '');
        priceMode.hidden = true;
        return;
    }
    const leaderboardDataApi = window.__leaderboardApi.createClient({ apiBaseUrl: API_BASE_URL });
    const account = window.__plannerAccount.create({ provider: APP_CONFIG.city?.providers?.account, language: isCroatian ? 'hr' : 'en' });
    const pendingVotes = new Set();
    const pendingExports = new Set();
    const projectDetailCache = new Map();
    const previewQueue = window.__leaderboardApi.createLazyPreviewQueue({
        concurrency: 2,
        load: fetchProjectDetail,
        isCurrent: (cell, projectId) => Boolean(cell?.isConnected && contentDiv.contains(cell)
            && cell.dataset.projectId === String(projectId)),
        onLoad: (cell, _projectId, detail) => {
            const preview = generateNetworkThumbnail(detail?.project_data);
            cell.innerHTML = preview || emptyPreview();
        },
        onError: cell => {
            const retry = ui('Retry network preview', 'Ponovno učitaj prikaz mreže');
            cell.innerHTML = `<button type="button" class="network-preview-retry" aria-label="${retry}" title="${retry}">↻</button>`;
        },
    });
    const RANK_MEDALS = ['🥇', '🥈', '🥉'];
    const VOTE_STORAGE_KEY = 'transit-leaderboard-votes-v1';
    const DEFAULT_PRICING = pricingApi.DEFAULT_PRICING;

    const SORTABLE_COLUMNS = [
        { key: 'author_name', label: ui('Author', 'Autor'), defaultDir: 'asc', type: 'string' },
        { key: 'total_length_km', label: ui('Length', 'Duljina'), defaultDir: 'asc' },
        { key: 'total_cost_eur', label: ui('Cost', 'Cijena'), defaultDir: 'asc' },
        { key: 'station_count', label: ui('Stations', 'Stanica'), defaultDir: 'desc' },
        { key: 'total_population', label: ui('Pop.', 'Stan.'), defaultDir: 'desc' },
        { key: 'total_jobs', label: ui('Jobs', 'Radna mj.'), defaultDir: 'desc' },
        { key: 'cost_per_person', label: ui('EUR/person', 'EUR/stan.'), defaultDir: 'asc' },
        { key: 'cost_per_job', label: ui('EUR/job', 'EUR/r.mj.'), defaultDir: 'asc' },
        { key: 'parcels_all', label: ui('Parcels', 'Parcele'), defaultDir: 'desc' },
        { key: 'parcels_owners', label: ui('Owners', 'Suvlasnika'), defaultDir: 'desc' },
        { key: 'parcels_up_to_five', label: ui('≤5 owners', '≤5 suvl.'), defaultDir: 'desc' },
        { key: 'parcels_up_to_three', label: ui('≤3 owners', '≤3 suvl.'), defaultDir: 'desc' },
        { key: 'parcels_sole', label: ui('1 owner', '1 vlasnik'), defaultDir: 'desc' },
        { key: 'parcels_individuals', label: ui('Individuals', 'Fizičke'), defaultDir: 'desc' },
        { key: 'parcels_companies', label: ui('Companies', 'Tvrtke'), defaultDir: 'desc' },
        { key: 'parcels_public', label: ui('Public', 'Javno'), defaultDir: 'desc' },
        { key: 'vote_score', label: ui('Popularity', 'Popularnost'), defaultDir: 'desc' },
        { key: 'created_at', label: ui('Added', 'Dodano'), defaultDir: 'desc', type: 'date' },
    ];
    const SORTABLE_KEYS = new Set(SORTABLE_COLUMNS.map(c => c.key));
    const parcelsEnabled = APP_CONFIG.capabilities?.stationParcels === true;
    let parcelMode = 'count';

    let currentSortKey = 'cost_per_person';
    let currentSortDir = 'asc';
    let mine = pricingApi.usesMyPrices();
    let activePricing = pricingApi.activeRates();
    let priceRevision = 0;
    let listRevision = 0;
    let serverProjects = [];
    let currentProjects = [];

    // Canonical leaderboard walk time is 10 min. Moving the slider queries a
    // fast server estimate; recalculation only runs when the user clicks the
    // Recalculate button.
    const walkTimeEnabled = APP_CONFIG.capabilities?.routing !== false
        && Boolean(walkTimeBar && walkTimeSlider && walkTimeValue && recalcWalkBtn);
    let appliedWalkMinutes = DEFAULT_WALK_MINUTES;
    let selectedWalkMinutes = DEFAULT_WALK_MINUTES;
    let activeWalkRows = null;
    let activeWalkCalculatedAt = null;
    let walkEstimateToken = 0;
    let walkEstimateTimer = null;
    let walkPollTimer = null;
    let walkRecalcInFlight = false;

    if (walkTimeEnabled) {
        walkTimeLabel.textContent = ui('Walk time:', 'Vrijeme hodanja:');
        resetWalkBtn.textContent = ui(`Reset to ${DEFAULT_WALK_MINUTES} min`, `Vrati na ${DEFAULT_WALK_MINUTES} min`);
    }
    if (parcelsEnabled && parcelModeGroup) {
        parcelModeLabel.textContent = ui('Parcels:', 'Parcele:');
        parcelModeSwitch.setAttribute('aria-label', ui('Parcel units', 'Prikaz parcela'));
        parcelModeCountBtn.textContent = ui('Count', 'Broj');
        parcelModeAreaBtn.textContent = ui('Area', 'Površina');
    }

    function setParcelMode(nextMode) {
        const normalized = nextMode === 'area' ? 'area' : 'count';
        if (parcelMode === normalized) return;
        parcelMode = normalized;
        parcelModeCountBtn?.setAttribute('aria-pressed', String(parcelMode === 'count'));
        parcelModeAreaBtn?.setAttribute('aria-pressed', String(parcelMode === 'area'));
        if (activeTab === 'ranked' && currentProjects.length) renderLeaderboard();
    }

    parcelModeCountBtn?.addEventListener('click', () => setParcelMode('count'));
    parcelModeAreaBtn?.addEventListener('click', () => setParcelMode('area'));

    function cancelWalkTimers() {
        if (walkEstimateTimer) {
            clearTimeout(walkEstimateTimer);
            walkEstimateTimer = null;
        }
        if (walkPollTimer) {
            clearTimeout(walkPollTimer);
            walkPollTimer = null;
        }
    }

    function syncWalkControls() {
        const showBar = activeTab === 'ranked' && (walkTimeEnabled || parcelsEnabled);
        if (walkTimeBar) walkTimeBar.hidden = !showBar;
        if (!showBar) return;
        if (parcelModeGroup) parcelModeGroup.hidden = !parcelsEnabled;
        if (!walkTimeEnabled) return;
        walkTimeSlider.value = String(selectedWalkMinutes);
        walkTimeValue.textContent = `${selectedWalkMinutes} min`;
        walkTimeSlider.disabled = walkRecalcInFlight;
        resetWalkBtn.hidden = walkRecalcInFlight || appliedWalkMinutes === DEFAULT_WALK_MINUTES;
        resetWalkBtn.disabled = walkRecalcInFlight;
        if (walkRecalcInFlight) {
            recalcWalkBtn.hidden = true;
            walkProgressWrap.hidden = false;
        } else {
            walkProgressWrap.hidden = true;
            if (selectedWalkMinutes === appliedWalkMinutes) {
                recalcWalkBtn.hidden = true;
            }
        }
    }

    function updateWalkProgress(status) {
        if (!walkTimeEnabled) return;
        const pct = walkProgressPercent(status);
        walkProgress.value = pct;
        const eta = formatWalkEstimate(status.remaining_seconds, UI_LOCALE);
        walkProgressText.textContent = ui(
            `Recalculating ${status.walk_minutes} min… ${pct}% (${eta})`,
            `Preračunavam ${status.walk_minutes} min… ${pct}% (${eta})`,
        );
    }

    function requestWalkEstimate(minutes) {
        if (!walkTimeEnabled || walkRecalcInFlight || activeTab !== 'ranked') return;
        const token = ++walkEstimateToken;
        if (walkEstimateTimer) clearTimeout(walkEstimateTimer);

        if (minutes === appliedWalkMinutes) {
            recalcWalkBtn.hidden = true;
            return;
        }
        if (minutes === DEFAULT_WALK_MINUTES) {
            const label = formatWalkEstimate(0, UI_LOCALE);
            recalcWalkBtn.textContent = `${ui('Recalculate', 'Preračunaj')} (${label})`;
            recalcWalkBtn.disabled = false;
            recalcWalkBtn.hidden = false;
            return;
        }

        recalcWalkBtn.textContent = `${ui('Recalculate', 'Preračunaj')} (…)`;
        recalcWalkBtn.disabled = true;
        recalcWalkBtn.hidden = false;

        walkEstimateTimer = setTimeout(async () => {
            walkEstimateTimer = null;
            try {
                const status = await leaderboardDataApi.fetchWalkStatus(minutes);
                if (token !== walkEstimateToken || walkRecalcInFlight || activeTab !== 'ranked') return;
                const seconds = status.status === 'ready'
                    ? 0
                    : (status.status === 'running' ? status.remaining_seconds : status.estimated_seconds);
                const eta = formatWalkEstimate(seconds, UI_LOCALE);
                recalcWalkBtn.textContent = `${ui('Recalculate', 'Preračunaj')} (${eta})`;
                recalcWalkBtn.disabled = false;
                recalcWalkBtn.hidden = false;
            } catch {
                if (token !== walkEstimateToken || walkRecalcInFlight || activeTab !== 'ranked') return;
                recalcWalkBtn.textContent = ui('Recalculate', 'Preračunaj');
                recalcWalkBtn.disabled = false;
                recalcWalkBtn.hidden = false;
            }
        }, 150);
    }

    async function applyDefaultWalkTime() {
        cancelWalkTimers();
        ++walkEstimateToken;
        walkRecalcInFlight = false;
        appliedWalkMinutes = DEFAULT_WALK_MINUTES;
        selectedWalkMinutes = DEFAULT_WALK_MINUTES;
        activeWalkRows = null;
        activeWalkCalculatedAt = null;
        syncWalkControls();
        showFeedback('');
        await rebuildCurrentProjects();
    }

    async function finishWalkRecalculation(minutes, data) {
        cancelWalkTimers();
        walkRecalcInFlight = false;
        const rows = minutes === DEFAULT_WALK_MINUTES ? null : (Array.isArray(data?.rows) ? data.rows : null);
        if (minutes !== DEFAULT_WALK_MINUTES) {
            try {
                applyWalkOverrides(serverProjects, rows);
            } catch {
                // Never mix catchments when the ranked list changed mid-run.
                appliedWalkMinutes = DEFAULT_WALK_MINUTES;
                activeWalkRows = null;
                activeWalkCalculatedAt = null;
                syncWalkControls();
                requestWalkEstimate(selectedWalkMinutes);
                showFeedback(ui(
                    'The ranked list changed during recalculation. Showing the 10-minute default — click Recalculate to try again.',
                    'Popis projekata se promijenio tijekom preračuna. Prikazano je zadanih 10 min — kliknite Preračunaj ponovno.',
                ), true);
                await rebuildCurrentProjects();
                return;
            }
        }
        appliedWalkMinutes = minutes;
        selectedWalkMinutes = minutes;
        activeWalkRows = rows;
        activeWalkCalculatedAt = minutes === DEFAULT_WALK_MINUTES ? null : (data?.calculated_at || null);
        syncWalkControls();
        showFeedback(ui(
            `Leaderboard recalculated for a ${minutes}-minute walk.`,
            `Ljestvica je preračunata za ${minutes} min hodanja.`,
        ));
        await rebuildCurrentProjects();
    }

    async function startWalkRecalculation() {
        if (!walkTimeEnabled || walkRecalcInFlight || activeTab !== 'ranked') return;
        const targetWalk = selectedWalkMinutes;
        if (targetWalk === appliedWalkMinutes) return;
        if (targetWalk === DEFAULT_WALK_MINUTES) {
            await applyDefaultWalkTime();
            return;
        }

        cancelWalkTimers();
        ++walkEstimateToken;
        walkRecalcInFlight = true;
        showFeedback('');
        walkProgress.value = 0;
        walkProgressText.textContent = ui(
            `Starting ${targetWalk} min recalculation…`,
            `Pokrećem preračun za ${targetWalk} min…`,
        );
        syncWalkControls();

        try {
            const { data } = await leaderboardDataApi.startWalkRecalculation(targetWalk);
            if (activeTab !== 'ranked') {
                walkRecalcInFlight = false;
                return;
            }
            if (data.status === 'ready') {
                await finishWalkRecalculation(targetWalk, data);
                return;
            }
            updateWalkProgress(data);
            const poll = async () => {
                if (!walkRecalcInFlight || activeTab !== 'ranked') return;
                try {
                    const status = await leaderboardDataApi.fetchWalkStatus(targetWalk);
                    if (!walkRecalcInFlight || activeTab !== 'ranked') return;
                    if (status.status === 'ready') {
                        await finishWalkRecalculation(targetWalk, status);
                        return;
                    }
                    if (status.status === 'failed') {
                        throw new Error(status.error || ui('Recalculation failed.', 'Preračun nije uspio.'));
                    }
                    // Nothing is running any more, for example after a server restart.
                    if (status.status === 'idle') {
                        throw new Error(ui(
                            'The recalculation was interrupted. Click Recalculate to start it again.',
                            'Preračun je prekinut. Kliknite Preračunaj za ponovno pokretanje.',
                        ));
                    }
                    updateWalkProgress(status);
                    walkPollTimer = setTimeout(poll, 1500);
                } catch (error) {
                    cancelWalkTimers();
                    walkRecalcInFlight = false;
                    syncWalkControls();
                    requestWalkEstimate(selectedWalkMinutes);
                    showFeedback(error.message || ui('Recalculation failed.', 'Preračun nije uspio.'), true);
                }
            };
            walkPollTimer = setTimeout(poll, 1500);
        } catch (error) {
            cancelWalkTimers();
            walkRecalcInFlight = false;
            syncWalkControls();
            requestWalkEstimate(selectedWalkMinutes);
            showFeedback(error.message || ui('Recalculation failed.', 'Preračun nije uspio.'), true);
        }
    }

    if (walkTimeEnabled) {
        walkTimeSlider.addEventListener('input', () => {
            selectedWalkMinutes = Number(walkTimeSlider.value) || DEFAULT_WALK_MINUTES;
            walkTimeValue.textContent = `${selectedWalkMinutes} min`;
            requestWalkEstimate(selectedWalkMinutes);
        });
        recalcWalkBtn.addEventListener('click', () => { void startWalkRecalculation(); });
        resetWalkBtn.addEventListener('click', () => { void applyDefaultWalkTime(); });
    }

    // Ranked / Unranked / Postojeće tabs. Membership is not exclusive: a saved
    // reference railway can also be unranked because it has no ridership data.
    const tabRankedBtn = document.getElementById('tabRanked');
    const tabUnrankedBtn = document.getElementById('tabUnranked');
    const tabExistingBtn = document.getElementById('tabExisting');
    const tabFundedBtn = document.getElementById('tabFunded');
    let activeTab = 'ranked';
    let unrankedProjects = [];
    let existingProjects = [];
    let fundedProjects = [];
    const rankingIds = new Set(); // projects with an in-flight rank calculation
    const TAB_LABELS = Object.freeze({
        ranked: ui('Ranked', 'Rangirani'),
        unranked: ui('Unranked', 'Nerangirani'),
        existing: ui('Existing', 'Postojeće'),
        funded: ui('With a budget', 'S proračunom'),
    });
    tabFundedBtn?.prepend(`${TAB_LABELS.funded} `);

    function formatNumber(value) {
        return Math.round(value).toLocaleString(UI_LOCALE);
    }

    function formatCost(eur) {
        if (eur >= 1e9) return `${i18n.formatDecimal(eur / 1e9, 2)} ${ui('B', 'mlrd')}`;
        if (eur >= 1e6) return `${i18n.formatDecimal(eur / 1e6, 1)} ${ui('M', 'mil.')}`;
        return formatNumber(eur);
    }

    function formatMetric(value) {
        return Number.isFinite(Number(value)) ? formatNumber(Number(value)) : '&mdash;';
    }

    function formatCurrencyMetric(value) {
        return value != null && Number.isFinite(Number(value)) ? `${formatNumber(Number(value))} &euro;` : '&mdash;';
    }

    function formatVoteScore(score) {
        const normalized = Number(score) || 0;
        return normalized > 0 ? `+${normalized}` : String(normalized);
    }

    function getRankMarkup(rank) {
        const medal = RANK_MEDALS[rank - 1];
        if (medal) {
            const rankLabel = ui(`Rank ${rank}`, `${rank}. mjesto`);
            return `<span class="rank-badge" title="${rankLabel}" aria-label="${rankLabel}">${medal}</span>`;
        }
        return `<span class="rank-number">${rank}</span>`;
    }

    function generateNetworkThumbnail(projectData) {
        const d = window.NetworkThumbnail.paths(projectData);
        if (!d) return '';
        return `<svg width="60" height="40" viewBox="0 0 60 40" aria-hidden="true">
            <path d="${d.surface}"/><path class="tunnel" d="${d.tunnel}"/><path class="stops" d="${d.stops}"/>
        </svg>`;
    }

    function emptyPreview() {
        return `<span title="${ui('No network geometry is available', 'Nema podataka o geometriji mreže')}">—</span>`;
    }

    function networkThumbnailMarkup(project) {
        const preview = generateNetworkThumbnail(project?.project_data);
        const load = ui('Load network preview', 'Učitaj prikaz mreže');
        return preview || `<button type="button" class="network-preview-load" aria-label="${load}" title="${load}">↻</button>`;
    }

    function observeNetworkThumbnails() {
        contentDiv.querySelectorAll('.network-thumb[data-project-id]').forEach(cell => {
            const projectId = cell.dataset.projectId;
            const project = findProjectById(Number(projectId), currentProjects, serverProjects, fundedProjects, unrankedProjects, existingProjects);
            if (project?.project_data) {
                cell.innerHTML = generateNetworkThumbnail(project.project_data) || emptyPreview();
                return;
            }
            previewQueue.observe(cell, projectId);
        });
    }

    contentDiv.addEventListener('click', event => {
        const button = event.target.closest('.network-preview-load, .network-preview-retry');
        if (!button) return;
        const cell = button.closest('.network-thumb[data-project-id]');
        if (!cell) return;
        event.stopPropagation();
        previewQueue.retry(cell, cell.dataset.projectId);
    });

    function compareNullableNumbers(left, right) {
        const normalizedLeft = Number.isFinite(Number(left)) ? Number(left) : null;
        const normalizedRight = Number.isFinite(Number(right)) ? Number(right) : null;
        if (normalizedLeft === null && normalizedRight === null) return 0;
        if (normalizedLeft === null) return 1;
        if (normalizedRight === null) return -1;
        return normalizedLeft - normalizedRight;
    }

    function sortProjects(projects, key, dir) {
        const multiplier = dir === 'desc' ? -1 : 1;
        const col = SORTABLE_COLUMNS.find(c => c.key === key);
        const isString = col && col.type === 'string';
        const isDate = col && col.type === 'date';
        projects.sort((left, right) => {
            let primary;
            if (isString) {
                const leftValue = key === 'author_name'
                    ? displayProjectName(left[key]) : String(left[key] || '');
                const rightValue = key === 'author_name'
                    ? displayProjectName(right[key]) : String(right[key] || '');
                primary = leftValue.localeCompare(rightValue, 'hr') * multiplier;
            } else if (isDate) {
                primary = compareNullableNumbers(
                    timestampValue(left[key]), timestampValue(right[key]),
                ) * multiplier;
            } else if (PARCEL_FIELD_BY_KEY[key]) {
                const leftVal = parcelMetricValue(left.parcels, key, parcelMode);
                const rightVal = parcelMetricValue(right.parcels, key, parcelMode);
                if (leftVal == null || rightVal == null) return Number(leftVal == null) - Number(rightVal == null);
                primary = compareNullableNumbers(leftVal, rightVal) * multiplier;
            } else {
                if (left[key] == null || right[key] == null) return Number(left[key] == null) - Number(right[key] == null);
                primary = compareNullableNumbers(left[key], right[key]) * multiplier;
            }
            if (primary !== 0) return primary;
            if (key === 'cost_per_person' || key === 'cost_per_job') {
                const secondary = key === 'cost_per_person' ? 'cost_per_job' : 'cost_per_person';
                const tie = compareNullableNumbers(left[secondary] ?? Infinity, right[secondary] ?? Infinity)
                    || compareNullableNumbers(right.vote_score, left.vote_score);
                if (tie) return tie;
            }
            return Number(right.id) - Number(left.id);
        });
        return projects;
    }

    // Quote-safe so the output is also correct in attribute context, matching escapeAttribute.
    function escapeHtml(value) {
        return String(value == null ? '' : value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function escapeAttribute(value) {
        return String(value)
            .replace(/&/g, '&amp;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
    }

    function getStoredVotes() {
        try {
            const raw = window.localStorage.getItem(VOTE_STORAGE_KEY);
            const parsed = raw ? JSON.parse(raw) : {};
            return parsed && typeof parsed === 'object' ? parsed : {};
        } catch (error) {
            return {};
        }
    }

    function getStoredVote(projectId) {
        const votes = getStoredVotes();
        return votes[String(projectId)] || null;
    }

    function storeVote(projectId, direction) {
        const votes = getStoredVotes();
        votes[String(projectId)] = direction;
        try {
            window.localStorage.setItem(VOTE_STORAGE_KEY, JSON.stringify(votes));
        } catch (error) {
        }
    }

    function showFeedback(message, isError = false, link = null) {
        if (!message) {
            feedbackDiv.textContent = '';
            feedbackDiv.className = 'feedback hidden';
            return;
        }
        feedbackDiv.replaceChildren(message, ...(link ? [' ', link] : []));
        feedbackDiv.className = isError ? 'feedback error' : 'feedback';
    }

    function updatePriceButtonLabel() {
        defaultPrices.setAttribute('aria-pressed', String(!mine));
        myPrices.setAttribute('aria-pressed', String(mine));
        openPricesBtn.textContent = ui('Edit prices', 'Uredi cijene');
    }

    function getPageDirectoryPath() {
        const pathname = String(window.location.pathname || '');
        if (pathname.endsWith('/')) {
            return pathname;
        }

        return pathname.replace(/[^/]*$/, '') || '/';
    }

    function isHtmlFilePath(pathname) {
        return /\.[^/]+$/.test(String(pathname || ''));
    }

    function getPlannerBaseHref() {
        const pathname = String(window.location.pathname || '');
        const pageDirectory = getPageDirectoryPath();
        if (pageDirectory !== '/') {
            return `${pageDirectory}transit.html`;
        }

        return isHtmlFilePath(pathname) ? 'transit.html' : 'transit';
    }

    function getPlannerProjectHref(projectId) {
        const separator = getPlannerBaseHref().includes('?') ? '&' : '?';
        return `${getPlannerBaseHref()}${separator}project=${encodeURIComponent(projectId)}&lang=${encodeURIComponent(i18n?.currentLanguage || 'en')}`;
    }

    function getLeaderboardTabHref(tab) {
        const url = new URL(window.location.href);
        url.searchParams.set('tab', leaderboardTabQueryValue(tab));
        return `${url.pathname}${url.search}${url.hash}`;
    }

    function projectNameMarkup(project) {
        const href = escapeAttribute(getPlannerProjectHref(project.id));
        const publisher = project.published_by ? `<span class="project-publisher">${ui('by', 'objava:')} ${escapeHtml(project.published_by)}</span>` : '';
        return `<a class="project-link" href="${href}">${escapeHtml(displayProjectName(project.author_name))}</a>${publisher}`;
    }

    if (TEST_CONFIG.exposeLeaderboardPathHelpers) {
        window.__LEADERBOARD_TEST_HOOKS__ = {
            getLeaderboardTabHref,
            getPlannerBaseHref,
            getPlannerProjectHref,
        };
    }

    function cloneProject(project) {
        return { ...project };
    }

    function cacheProjectDetail(detail) {
        const projectId = Number(detail?.id);
        if (!Number.isInteger(projectId)) return;

        const cachedDetail = {};
        if (detail.project_data) {
            cachedDetail.project_data = detail.project_data;
        }
        if (detail.computed_data) {
            cachedDetail.computed_data = detail.computed_data;
        }
        if (Object.keys(cachedDetail).length > 0) {
            projectDetailCache.set(projectId, cachedDetail);
        }
    }

    function applyCachedProjectDetail(project) {
        const projectId = Number(project?.id);
        if (!Number.isInteger(projectId)) return project;
        const cachedDetail = projectDetailCache.get(projectId);
        if (!cachedDetail) return project;
        return {
            ...project,
            ...cachedDetail,
        };
    }

    async function fetchProjectDetail(projectId) {
        const detail = await leaderboardDataApi.fetchProjectDetail(projectId);
        cacheProjectDetail(detail);
        return detail;
    }

    function exportButtonMarkup(project) {
        const projectId = Number(project?.id);
        const pending = pendingExports.has(projectId);
        const name = displayProjectName(project?.author_name) || `Projekt ${projectId}`;
        return `<button type="button" class="export-btn" data-export-id="${projectId}"
            title="Preuzmi prenosive trase, stanice i linije"
            aria-label="Preuzmi podatke projekta ${escapeAttribute(name)}" ${pending ? 'disabled' : ''}>
            ${pending ? ui('Preparing…', 'Pripremam…') : ui('Download ZIP', 'Preuzmi ZIP')}
        </button>`;
    }

    function setExportButtonPending(projectId, pending) {
        contentDiv.querySelectorAll(`.export-btn[data-export-id="${projectId}"]`).forEach(button => {
            button.disabled = pending;
            button.textContent = pending ? ui('Preparing…', 'Pripremam…') : ui('Download ZIP', 'Preuzmi ZIP');
        });
    }

    function saveArchiveToDisk(archive) {
        const blob = new Blob([archive.bytes], { type: archive.mimeType });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = archive.filename;
        link.hidden = true;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    async function downloadProjectExport(projectId) {
        if (pendingExports.has(projectId)) return;
        if (!projectExportApi) {
            showFeedback('Izvoz podataka nije učitan. Osvježite stranicu i pokušajte ponovno.', true);
            return;
        }
        pendingExports.add(projectId);
        setExportButtonPending(projectId, true);
        try {
            let project = findProjectById(
                projectId,
                currentProjects,
                serverProjects,
                unrankedProjects,
                existingProjects,
            );
            if (!project?.project_data) {
                const detail = await fetchProjectDetail(projectId);
                project = project ? { ...project, ...detail } : detail;
            }
            if (!project?.project_data) throw new Error('Projekt nema spremljenu definiciju mreže.');
            const cleanName = displayProjectName(project.author_name);
            const archive = projectExportApi.createProjectExportArchive(
                { ...project, author_name: cleanName },
                { projectName: cleanName },
            );
            saveArchiveToDisk(archive);
            const missingTracks = archive.summary.tracksWithoutElevation;
            const missingStations = archive.summary.stationsWithoutElevation;
            const elevationNote = missingTracks || missingStations
                ? ` ${missingTracks} trasa i ${missingStations} stanica nema spremljenu apsolutnu visinu pa ostaje 2D.`
                : '';
            showFeedback(
                `Preuzet je ZIP s tracks.geojson, stations.geojson i lines.json.${elevationNote}`,
            );
        } catch (error) {
            showFeedback(`Preuzimanje nije uspjelo: ${error.message}`, true);
        } finally {
            pendingExports.delete(projectId);
            setExportButtonPending(projectId, false);
        }
    }

    function attachExportButtons() {
        contentDiv.querySelectorAll('.export-btn').forEach(button => {
            button.addEventListener('click', event => {
                event.stopPropagation();
                const projectId = Number(button.dataset.exportId);
                if (Number.isInteger(projectId)) downloadProjectExport(projectId);
            });
        });
    }

    // ─── Bill of civil objects (📋 per row) ─────────────────────────────────
    // The same table the planner shows, for a project you have not opened: what
    // this proposal is actually made of, structure by structure. Detection runs
    // off the saved project_data — a solved vertical profile gives all five
    // object kinds, an older save falls back to its three level states.

    const objectsModal = document.getElementById('objectsModal');
    const objectsContent = document.getElementById('objectsContent');
    const objectsTitle = document.getElementById('objectsModalTitle');
    const closeObjectsBtn = document.getElementById('closeObjects');
    let objectsProjectId = null;
    let objectsProject = null;

    const GAUGE_LABELS = {
        monorail: ui('🚝 Monorail', '🚝 Jednotračna željeznica'),
        g1000: '🚊 1000 mm',
        g1435: '🚇 1435 mm',
    };

    // Sits next to the cost, because it is what the cost is made of.
    function objectsButtonMarkup(projectId) {
        return `<button type="button" class="objects-btn" data-objects-id="${projectId}"
            title="Popis objekata: vijadukti, usjeci, tuneli, nasipi i stanice"
            aria-label="Popis objekata">📋</button>`;
    }

    function projectObjectEntries(project) {
        const civil = window.__civilObjects;
        if (!civil || !pricingApi || !project?.project_data) return [];
        const scope = pricingApi.objectCostScope(project.id);
        const overrides = mine ? pricingApi.getObjectCosts(scope) : {};
        const normalized = pricingApi.normalizeProjectData(project.project_data);
        const entries = normalized.tracks.map((track, index) => ({
            label: `Trasa ${track.id != null ? track.id : index + 1}`,
            gaugeLabel: GAUGE_LABELS[track.gauge] || track.gauge,
            lengthM: pricingApi.computePolylineLengthKm(track.latlngs) * 1000,
            rates: pricingApi.getObjectRates(track.gauge, activePricing),
            overrides,
            coarse: !track.verticalProfile,
            objects: pricingApi.detectTrackObjects({ ...track, id: index + 1 }),
        }));
        // Stations and transfer links are priced per unit, not per track, so
        // they get their own section rather than being attributed to a route.
        // Keep the saved station index for manual prices even on mixed gauges.
        for (const gauge of pricingApi.GAUGE_KEYS) {
            const objects = normalized.stations.flatMap((station, index) => station.gauge === gauge
                ? [{ ...station, key: 'station|' + index, kind: 'station', count: 1, lengthM: 0, dM0: null, dM1: null }]
                : []);
            if (objects.length) entries.push({
                label: ui('Stations', 'Stanice'),
                gaugeLabel: GAUGE_LABELS[gauge] || gauge,
                lengthM: 0,
                rates: pricingApi.getObjectRates(gauge, activePricing),
                overrides, objects,
            });
        }
        if (normalized.transferLinks.length > 0) {
            entries.push({
                label: 'Presjedanja',
                gaugeLabel: '',
                lengthM: 0,
                rates: pricingApi.getObjectRates('g1000', activePricing),
                overrides,
                objects: normalized.transferLinks.map((link, index) =>
                    civil.transferObject(link, index + 1)),
            });
        }
        return entries;
    }

    // Chainage order is what the detector produces and how a railway reads a
    // line, so the table opens on it. The headers are clickable here too — a
    // sortable-looking column that does nothing is worse than a plain one.
    let objectsSort = { key: 'chainage', direction: 'asc' };

    function renderObjectsModal(project) {
        if (!objectsContent || !window.__civilObjectsView) return;
        objectsContent.innerHTML = window.__civilObjectsView.render(
            projectObjectEntries(project),
            // The table's own currency, since the leaderboard's formatCost drops
            // the unit (its columns carry a separate € glyph).
            {
                editable: true,
                priceNote: ui('Editing a price switches to My prices for this browser. Only this project changes.',
                    'Izmjena cijene uključuje prikaz „Moje cijene” u ovom pregledniku. Mijenja se samo ovaj projekt.'),
                sort: objectsSort,
                formatCost: (eur) => `${formatCost(eur)} EUR`,
            },
        );
        window.__civilObjectsView.attach(objectsContent, {
            onSort: (key) => {
                if (!window.__civilObjectsView.SORT_KEYS.includes(key)) return;
                objectsSort = objectsSort.key === key
                    ? { key, direction: objectsSort.direction === 'asc' ? 'desc' : 'asc' }
                    : { key, direction: 'asc' };
                renderObjectsModal(project);
            },
            onCommit: (key, costEur) => {
                if (!key) return renderObjectsModal(project);
                const scope = pricingApi.objectCostScope(project.id);
                if (costEur === null) pricingApi.clearObjectCost(scope, key);
                else if (Number.isFinite(costEur)) pricingApi.setObjectCost(scope, key, costEur);
                changePriceMode(true);
            },
        });
    }

    async function openObjectsModal(projectId) {
        if (!objectsModal) return;
        objectsProjectId = projectId;
        objectsModal.classList.remove('hidden');
        objectsContent.innerHTML = `<div class="loading">${i18n.t('loading')}</div>`;
        let project = findProjectById(
            projectId,
            currentProjects,
            serverProjects,
            unrankedProjects,
            existingProjects,
        );
        const updateObjectsTitle = () => {
            if (!objectsTitle) return;
            objectsTitle.textContent = project
                ? `${ui('Structures', 'Objekti')} — ${displayProjectName(project.author_name)}`
                : ui('Structures on the network', 'Objekti na mreži');
        };
        updateObjectsTitle();
        try {
            if (!project?.project_data) {
                const detail = await fetchProjectDetail(Number(projectId));
                if (project) project = { ...project, project_data: detail.project_data };
                else project = detail;
            }
        } catch (error) {
            objectsContent.innerHTML = `<p class="civil-objects-empty">${ui('The project could not be loaded.', 'Projekt nije moguće učitati.')}</p>`;
            return;
        }
        // A second 📋 click while this one was loading wins.
        if (objectsProjectId !== projectId) return;
        objectsProject = project;
        updateObjectsTitle();
        renderObjectsModal(project);
    }

    function closeObjectsModal() {
        objectsProjectId = null;
        objectsProject = null;
        if (objectsModal) objectsModal.classList.add('hidden');
    }

    if (closeObjectsBtn) closeObjectsBtn.addEventListener('click', closeObjectsModal);
    if (objectsModal) {
        objectsModal.addEventListener('click', (event) => {
            if (event.target === objectsModal) closeObjectsModal();
        });
    }

    async function rebuildCurrentProjects() {
        const revision = ++priceRevision;
        if (activeTab !== 'ranked') return;
        const projects = applyWalkOverrides(serverProjects, activeWalkRows);
        let next;
        try {
            if (mine) {
                contentDiv.setAttribute('aria-busy', 'true');
                const bills = await leaderboardDataApi.fetchQuantities(projects);
                if (revision !== priceRevision || activeTab !== 'ranked') return;
                next = pricingApi.repriceProjects(projects, bills, activePricing);
            } else {
                next = projects.map(cloneProject);
            }
            if (!walkRecalcInFlight && appliedWalkMinutes === DEFAULT_WALK_MINUTES) showFeedback('');
        } catch (error) {
            if (revision !== priceRevision || activeTab !== 'ranked') return;
            // Do not mix public and repriced rows, even if only one bill failed.
            next = projects.map(cloneProject);
            showFeedback(ui('My prices could not be calculated. Showing default prices. Select My prices to retry.',
                'Izračun nije uspio. Prikazane su zadane cijene. Odaberite „Moje cijene” za novi pokušaj.'), true);
        }
        contentDiv.removeAttribute('aria-busy');
        currentProjects = next;
        showCalculationTime(activeWalkCalculatedAt || serverProjects[0]?.leaderboard_calculated_at);
        renderLeaderboard();
    }

    function syncPrices() {
        mine = pricingApi.usesMyPrices();
        activePricing = pricingApi.activeRates();
        updatePriceButtonLabel();
        if (objectsProject) renderObjectsModal(objectsProject);
        if (serverProjects.length) rebuildCurrentProjects();
    }

    function changePriceMode(value) {
        pricingApi.setPriceMode(value);
        syncPrices();
    }

    defaultPrices.addEventListener('click', () => changePriceMode(false));
    myPrices.addEventListener('click', () => changePriceMode(true));
    window.addEventListener('storage', event => {
        if (pricingApi.isPriceChange(event.key)) syncPrices();
    });

    // ---- Ranked / Unranked tabs -------------------------------------------
    function syncTabLinks() {
        for (const [tab, link] of [
            ['ranked', tabRankedBtn],
            ['funded', tabFundedBtn],
            ['unranked', tabUnrankedBtn],
            ['existing', tabExistingBtn],
        ]) {
            if (!link) continue;
            link.href = getLeaderboardTabHref(tab);
            link.classList.toggle('active', activeTab === tab);
            link.setAttribute('aria-selected', String(activeTab === tab));
        }
    }

    function tabLink(tab) {
        if (tab === 'unranked') return tabUnrankedBtn;
        if (tab === 'existing') return tabExistingBtn;
        if (tab === 'funded') return tabFundedBtn;
        return tabRankedBtn;
    }

    function updateTabCount(tab, count) {
        const link = tabLink(tab);
        if (!link) return;
        const normalizedCount = Math.max(0, Number(count) || 0);
        if (tab === 'ranked') host?.updateCount(normalizedCount);
        link.innerHTML = `${TAB_LABELS[tab]} <span class="lb-tab-count">${normalizedCount}</span>`;
    }

    function prefetchInactiveTabCounts() {
        for (const tab of ['ranked', 'funded', 'unranked', 'existing']) {
            if (tab === activeTab) continue;
            const request = tab === 'ranked' ? leaderboardDataApi.fetchLeaderboard()
                : tab === 'funded' ? leaderboardDataApi.fetchFunded()
                : tab === 'unranked' ? leaderboardDataApi.fetchUnranked()
                    : fetch(`${API_BASE_URL}/transit/reference-projects`, { cache: 'no-store' }).then(r => r.json());
            request.then(rows => {
                if (tab !== activeTab && Array.isArray(rows)) updateTabCount(tab, rows.length);
            }).catch(() => {});
        }
    }

    function setActiveTab(tab, options = {}) {
        activeTab = normalizeLeaderboardTab(tab);
        host?.setTab(leaderboardTabQueryValue(activeTab));
        if (options.updateUrl && !host) {
            window.history.pushState(
                { leaderboardTab: activeTab },
                '',
                getLeaderboardTabHref(activeTab),
            );
        }
        ++listRevision;
        ++priceRevision;
        if (activeTab !== 'ranked') {
            cancelWalkTimers();
            walkRecalcInFlight = false;
        }
        contentDiv.removeAttribute('aria-busy');
        showFeedback('');
        syncTabLinks();
        syncWalkControls();
        calculatedAt.hidden = true;
        if (activeTab === 'unranked') loadUnranked();
        else if (activeTab === 'existing') loadExisting();
        else if (activeTab === 'funded') loadFunded();
        else loadLeaderboard();
    }

    function attachTabLink(link, tab) {
        link?.addEventListener('click', (event) => {
            if (
                event.defaultPrevented
                || event.button !== 0
                || event.metaKey
                || event.ctrlKey
                || event.shiftKey
                || event.altKey
            ) return;
            event.preventDefault();
            setActiveTab(tab, { updateUrl: true });
        });
    }

    // ---- Postojeće (reconstructed existing lines) --------------------------
    // The ranked tab sorts through currentSortKey/currentSortDir. These two tabs
    // had no sorting at all, so they get their own state — the default order
    // stays exactly what the API returned until a header is clicked.
    const secondaryTabSort = {
        existing: { key: null, dir: 'desc' },
        unranked: { key: null, dir: 'desc' },
    };

    function secondaryThTag(tab, label, key, groupClass = '') {
        if (!key) return `<th${groupClass ? ` class="${groupClass}"` : ''}>${label}</th>`;
        const state = secondaryTabSort[tab];
        const cls = state.key === key ? `sortable sort-${state.dir}` : 'sortable';
        const fullClass = groupClass ? `${cls} ${groupClass}` : cls;
        return `<th class="${fullClass}" data-sort-key="${key}">${label}</th>`;
    }

    function applySecondaryTabSort(tab, projects) {
        const state = secondaryTabSort[tab];
        if (state.key) sortProjects(projects, state.key, state.dir);
        return projects;
    }

    function attachSecondaryTabSort(tab, rerender) {
        contentDiv.querySelectorAll('th.sortable').forEach((th) => {
            th.addEventListener('click', () => {
                const key = th.dataset.sortKey;
                if (!key || !SORTABLE_KEYS.has(key)) return;
                const state = secondaryTabSort[tab];
                if (state.key === key) {
                    state.dir = state.dir === 'asc' ? 'desc' : 'asc';
                } else {
                    const col = SORTABLE_COLUMNS.find(c => c.key === key);
                    state.key = key;
                    state.dir = col ? col.defaultDir : 'asc';
                }
                rerender();
            });
        });
    }

    // Only the reconstructions we have processed and stored as projects. The
    // existing rail the sims and the 3D world draw as reference geometry is NOT
    // a project and never appears here.
    async function loadExisting() {
        const revision = listRevision;
        contentDiv.innerHTML = `<div class="loading">${i18n.t('loading')}</div>`;
        try {
            const response = await fetch(`${API_BASE_URL}/transit/reference-projects`, { cache: 'no-store' });
            if (!response.ok) throw new Error(`Greska: ${response.status}`);
            existingProjects = await response.json();
        } catch (error) {
            if (revision !== listRevision) return;
            contentDiv.innerHTML = `<div class="error">${escapeHtml(error.message)}</div>`;
            return;
        }
        updateTabCount('existing', existingProjects.length);
        renderExisting();
    }

    function renderExisting() {
        if (activeTab !== 'existing') return;
        previewQueue.reset();
        if (existingProjects.length === 0) {
            contentDiv.innerHTML = '<div class="empty">Nema rekonstruiranih postojećih pruga.</div>';
            return;
        }
        applySecondaryTabSort('existing', existingProjects);
        let html = `<div class="table-scroll" role="region" aria-label="Postojeće pruge" tabindex="0"><table>
            <thead><tr class="col-headers">
                <th class="col-group-project">Mreža</th>${secondaryThTag('existing', 'Pruga', 'author_name', 'col-group-project')}<th class="col-group-project">Oznaka</th><th class="col-group-project">Lokacija</th>
                ${secondaryThTag('existing', 'Duljina', 'total_length_km', 'col-group-network col-group-start')}${secondaryThTag('existing', ui('Default cost', 'Zadana cijena'), 'total_cost_eur', 'col-group-network')}
                ${secondaryThTag('existing', 'Dodano', 'created_at', 'col-group-meta col-group-start')}<th class="col-group-meta">Podaci</th>
            </tr></thead><tbody>`;
        existingProjects.forEach((project) => {
            const refs = Array.isArray(project.refs) ? project.refs : [];
            html += `<tr class="project-row" data-project-id="${project.id}">
                <td class="network-thumb col-group-project" data-project-id="${project.id}">${networkThumbnailMarkup(project)}</td>
                <td class="author-cell col-group-project">${projectNameMarkup(project)}</td>
                <td class="existing-ref col-group-project">${escapeHtml(refs.join(', '))}</td>
                <td class="col-group-project">${escapeHtml(project.location || '')}</td>
                <td class="col-group-network col-group-start">${i18n.formatDecimal(project.total_length_km, 1)} km</td>
                <td class="col-group-network">${formatCost(project.total_cost_eur)} &euro; ${objectsButtonMarkup(project.id)}</td>
                <td class="created-cell col-group-meta col-group-start">${formatCreatedAt(project.created_at, UI_LOCALE)}</td>
                <td class="col-group-meta">${exportButtonMarkup(project)}</td>
            </tr>`;
        });
        html += '</tbody></table></div>';
        contentDiv.innerHTML = html;
        observeNetworkThumbnails();
        attachObjectsButtons();
        attachExportButtons();
        attachSecondaryTabSort('existing', renderExisting);
        attachProjectRowLinks();
    }

    // ---- Projects paid for from the budget, by what they reach ---------------
    async function loadFunded() {
        const revision = listRevision;
        contentDiv.innerHTML = `<div class="loading">${i18n.t('loading')}</div>`;
        try {
            fundedProjects = (await leaderboardDataApi.fetchFunded()).map(applyCachedProjectDetail);
        } catch (error) {
            if (revision !== listRevision) return;
            contentDiv.innerHTML = `<div class="error">${escapeHtml(error.message)}</div>`;
            return;
        }
        updateTabCount('funded', fundedProjects.length);
        renderFunded();
    }

    function renderFunded() {
        if (activeTab !== 'funded') return;
        previewQueue.reset();
        const rules = `<p class="board-rules">${ui(
            'Projects built in a game with a city budget, by the residents and jobs within a 10-minute walk. Those a UGT plan has built count too, if the project’s walking time is 10 minutes or less. Projects in debt come last, without a rank.',
            'Projekti izgrađeni u igri s gradskim proračunom, prema stanovnicima i radnim mjestima do 10 minuta hoda. Broje se i oni koje je izgradio UGT plan, ako je vrijeme hodanja u projektu najviše 10 minuta. Projekti s dugom su na kraju, bez mjesta.',
        )}</p>`;
        if (fundedProjects.length === 0) {
            contentDiv.innerHTML = `${rules}<div class="empty">${ui(
                'No project has been built with a budget yet. Start one in the Play tab of the planner.',
                'Još nema projekta izgrađenog s proračunom. Počnite ga u kartici Igra u planeru.',
            )}</div>`;
            return;
        }
        const planned = value => (value > 0 ? ` <span class="planned-part">${ui(`${formatNumber(value)} from the plan`, `${formatNumber(value)} iz plana`)}</span>` : '');
        const head = (label, group = 'col-group-network') => `<th class="${group}">${label}</th>`;
        let html = `${rules}<div class="table-scroll" role="region" aria-label="${TAB_LABELS.funded}" tabindex="0"><table>
            <thead><tr class="col-headers">
                ${head('#', 'col-group-project')}${head(ui('Network', 'Mreža'), 'col-group-project')}${head(ui('Author', 'Autor'), 'col-group-project')}
                ${head(ui('Reached', 'Doseg'), 'col-group-network col-group-start')}${head(ui('Pop.', 'Stan.'))}${head(ui('Jobs', 'Radna mj.'))}
                ${head(ui('Length', 'Duljina'), 'col-group-network col-group-start')}${head(ui('Cost', 'Cijena'))}
                ${head(ui('Balance', 'Stanje'), 'col-group-meta col-group-start')}${head(ui('Debt', 'Dug'), 'col-group-meta')}${head(ui('Land sold', 'Prodano zemljište'), 'col-group-meta')}${head(ui('Years', 'Godina'), 'col-group-meta')}
                ${head(ui('Added', 'Dodano'), 'col-group-meta')}
            </tr></thead><tbody>`;
        fundedProjects.forEach((project, index) => {
            const { funding } = project;
            const people = Number(project.total_population) + funding.planned_population;
            const jobs = Number(project.total_jobs) + funding.planned_jobs;
            const balance = `${funding.cash_eur < 0 ? '−' : ''}${formatCost(Math.abs(funding.cash_eur))} &euro;`;
            html += `<tr class="project-row" data-project-id="${project.id}">
                <td class="col-group-project">${project.in_debt ? `<span title="${ui('In debt', 'S dugom')}">—</span>` : getRankMarkup(index + 1)}</td>
                <td class="network-thumb col-group-project" data-project-id="${project.id}">${networkThumbnailMarkup(project)}</td>
                <td class="author-cell col-group-project">${projectNameMarkup(project)}</td>
                <td class="col-group-network col-group-start"><strong>${formatNumber(project.reached)}</strong></td>
                <td class="col-group-network">${formatNumber(people)}${planned(funding.planned_population)}</td>
                <td class="col-group-network">${formatNumber(jobs)}${planned(funding.planned_jobs)}</td>
                <td class="col-group-network col-group-start">${i18n.formatDecimal(project.total_length_km, 1)} km</td>
                <td class="col-group-network">${formatCost(project.total_cost_eur)} &euro;</td>
                <td class="col-group-meta col-group-start">${balance}</td>
                <td class="col-group-meta">${funding.debt_eur > 0 ? `${formatCost(funding.debt_eur)} &euro;` : '—'}</td>
                <td class="col-group-meta">${funding.land_sales_eur > 0 ? `${formatCost(funding.land_sales_eur)} &euro;` : '—'}</td>
                <td class="col-group-meta">${formatNumber(funding.years)}</td>
                <td class="created-cell col-group-meta">${formatCreatedAt(project.created_at, UI_LOCALE)}</td>
            </tr>`;
        });
        contentDiv.innerHTML = `${html}</tbody></table></div>`;
        observeNetworkThumbnails();
        attachProjectRowLinks();
    }

    async function loadUnranked() {
        const revision = listRevision;
        contentDiv.innerHTML = `<div class="loading">${i18n.t('loading')}</div>`;
        try {
            unrankedProjects = (await leaderboardDataApi.fetchUnranked()).map(applyCachedProjectDetail);
        } catch (error) {
            if (revision !== listRevision) return;
            contentDiv.innerHTML = `<div class="error">${escapeHtml(error.message)}</div>`;
            return;
        }
        updateTabCount('unranked', unrankedProjects.length);
        renderUnranked();
    }

    function renderUnranked() {
        if (activeTab !== 'unranked') return;
        previewQueue.reset();
        if (unrankedProjects.length === 0) {
            contentDiv.innerHTML = '<div class="empty">Nema nerangiranih projekata.</div>';
            return;
        }
        applySecondaryTabSort('unranked', unrankedProjects);
        let html = `<div class="table-scroll" role="region" aria-label="Nerangirani projekti" tabindex="0"><table>
            <thead><tr class="col-headers">
                <th class="col-group-project">Mreža</th>${secondaryThTag('unranked', 'Autor', 'author_name', 'col-group-project')}
                ${secondaryThTag('unranked', 'Duljina', 'total_length_km', 'col-group-network col-group-start')}${secondaryThTag('unranked', ui('Default cost', 'Zadana cijena'), 'total_cost_eur', 'col-group-network')}
                ${secondaryThTag('unranked', 'Stanica', 'station_count', 'col-group-network')}<th class="col-group-meta col-group-start">Status</th>
                ${secondaryThTag('unranked', 'Dodano', 'created_at', 'col-group-meta')}<th class="col-group-meta">Radnje</th>
            </tr></thead><tbody>`;
        unrankedProjects.forEach((project) => {
            const isRanking = rankingIds.has(project.id);
            html += `<tr class="project-row" data-project-id="${project.id}">
                <td class="network-thumb col-group-project" data-project-id="${project.id}">${networkThumbnailMarkup(project)}</td>
                <td class="author-cell col-group-project">${projectNameMarkup(project)}</td>
                <td class="col-group-network col-group-start">${i18n.formatDecimal(project.total_length_km, 1)} km</td>
                <td class="col-group-network">${formatCost(project.total_cost_eur)} &euro; ${objectsButtonMarkup(project.id)}</td>
                <td class="col-group-network">${project.station_count}</td>
                <td class="unranked-status col-group-meta col-group-start">${isRanking
                    ? '<span class="unranked-status-pending">Računam…</span>'
                    : `<span class="unranked-reason">${project.metrics_status === 'ready'
                        ? 'Bez podataka o dosegu' : 'Čeka izračun'}</span>`}</td>
                <td class="created-cell col-group-meta">${formatCreatedAt(project.created_at, UI_LOCALE)}</td>
                <td class="col-group-meta"><div class="row-actions">${exportButtonMarkup(project)}
                    <button class="rank-btn" type="button" data-rank-id="${project.id}" ${isRanking ? 'disabled' : ''}>Rangiraj</button>
                </div></td>
            </tr>`;
        });
        html += '</tbody></table></div>';
        contentDiv.innerHTML = html;
        observeNetworkThumbnails();
        attachObjectsButtons();
        attachExportButtons();
        attachSecondaryTabSort('unranked', renderUnranked);
        // Row click -> open on map (same as ranked); button click -> rank.
        contentDiv.querySelectorAll('.rank-btn').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                rankProject(Number(btn.dataset.rankId));
            });
        });
        attachProjectRowLinks();
    }

    // Trigger a metrics (re)calculation and poll until it settles. On success
    // the project gains ridership metrics and moves to the ranked tab; if it
    // comes back with zero population it has no data for its location.
    async function rankProject(id) {
        if (rankingIds.has(id)) return;
        rankingIds.add(id);
        renderUnranked();
        try {
            const post = await fetch(`${API_BASE_URL}/transit/projects/${id}/rank`, { method: 'POST' });
            if (!post.ok) throw new Error(`Greska: ${post.status}`);

            // Poll the project until metrics_status leaves 'pending'/'processing'.
            const deadline = Date.now() + 45000;
            let project = null;
            while (Date.now() < deadline) {
                await new Promise((r) => setTimeout(r, 1500));
                const res = await fetch(`${API_BASE_URL}/transit/projects/${id}`, { cache: 'no-store' });
                if (!res.ok) continue;
                project = await res.json();
                if (project.metrics_status === 'ready') break;
            }
            rankingIds.delete(id);

            if (!project || project.metrics_status !== 'ready') {
                showFeedback('Izračun još traje — Valhalla je možda nedostupna. Pokušajte kasnije.', true);
                renderUnranked();
                return;
            }
            if (Number(project.total_population) > 0) {
                showFeedback(`Projekt je rangiran i premješten na ljestvicu.`);
                serverProjects = [];
                setActiveTab('ranked');
                prefetchInactiveTabCounts();
            } else {
                // Mark this row as having no location data.
                const row = unrankedProjects.find((p) => p.id === id);
                if (row) row.metrics_status = 'ready';
                renderUnranked();
                const cell = contentDiv.querySelector(`.project-row[data-project-id="${id}"] .unranked-status`);
                if (cell) cell.innerHTML = '<span class="unranked-reason no-data">Nema podataka o stanovništvu/radnim mjestima za ovu lokaciju</span>';
            }
        } catch (error) {
            rankingIds.delete(id);
            showFeedback(`Rangiranje nije uspjelo: ${error.message}`, true);
            renderUnranked();
        }
    }

    function renderLeaderboard() {
        if (activeTab !== 'ranked') return;
        const scroller = contentDiv.querySelector('.table-scroll');
        const left = scroller?.scrollLeft || 0;
        const top = scroller?.scrollTop || 0;
        previewQueue.reset();
        if (currentProjects.length === 0) {
            contentDiv.innerHTML = `<div class="empty">${ui('No ranked projects yet.', 'Još nema rangiranih projekata.')}
                <a href="${escapeAttribute(getPlannerBaseHref())}">${ui('Open planner', 'Otvori planer')}</a></div>`;
            if (host) contentDiv.querySelector('a').onclick = event => { event.preventDefault(); host.dismiss(); };
            return;
        }

        sortProjects(currentProjects, currentSortKey, currentSortDir);

        function thTag(label, sortKey, groupClass = '') {
            if (!sortKey) return `<th${groupClass ? ` class="${groupClass}"` : ''}>${label}</th>`;
            const cls = currentSortKey === sortKey
                ? `sortable sort-${currentSortDir}`
                : 'sortable';
            const fullClass = groupClass ? `${cls} ${groupClass}` : cls;
            return `<th class="${fullClass}" data-sort-key="${sortKey}">${label}</th>`;
        }

        const parcelBannerMarkup = parcelsEnabled
            ? `<th colspan="8" scope="colgroup" class="col-group-parcels col-group-start">${ui('Parcels & ownership', 'Parcele i vlasništvo')}</th>`
            : '';

        const parcelHeaderMarkup = parcelsEnabled
            ? `${thTag(parcelMode === 'area' ? ui('Area', 'Površina') : ui('Parcels', 'Parcele'), 'parcels_all', 'col-group-parcels col-group-start')}`
                + `${thTag(ui('Owners', 'Suvlasnika'), 'parcels_owners', 'col-group-parcels')}`
                + `${thTag(ui('≤5 owners', '≤5 suvl.'), 'parcels_up_to_five', 'col-group-parcels')}`
                + `${thTag(ui('≤3 owners', '≤3 suvl.'), 'parcels_up_to_three', 'col-group-parcels')}`
                + `${thTag(ui('1 owner', '1 vlasnik'), 'parcels_sole', 'col-group-parcels')}`
                + `${thTag(ui('Individuals', 'Fizičke'), 'parcels_individuals', 'col-group-parcels')}`
                + `${thTag(ui('Companies', 'Tvrtke'), 'parcels_companies', 'col-group-parcels')}`
                + `${thTag(ui('Public', 'Javno'), 'parcels_public', 'col-group-parcels')}`
            : '';

        function parcelCellMarkup(parcels, key, isGroupStart = false) {
            const cls = isGroupStart ? 'parcel-cell col-group-parcels col-group-start' : 'parcel-cell col-group-parcels';
            const val = parcelMetricValue(parcels, key, parcelMode);
            if (val == null) return `<td class="${cls}">&mdash;</td>`;
            if (key === 'parcels_owners') {
                const prefix = parcels?.estimated ? '≈ ' : '';
                return `<td class="${cls}">${prefix}${formatNumber(val)}</td>`;
            }
            if (parcelMode === 'area') {
                return `<td class="${cls}" title="${escapeAttribute(`${formatNumber(val)} m²`)}">${escapeHtml(formatParcelArea(val, UI_LOCALE))}</td>`;
            }
            return `<td class="${cls}">${formatNumber(val)}</td>`;
        }

        let html = `<div class="table-scroll" role="region" aria-label="Ljestvica projekata" tabindex="0"><table>
            <thead>
                <tr class="col-group-banner">
                    <th colspan="3" scope="colgroup" class="col-group-project">${ui('Project', 'Projekt')}</th>
                    <th colspan="4" scope="colgroup" class="col-group-network col-group-start">${ui('Network & cost', 'Mreža i cijena')}</th>
                    <th colspan="4" scope="colgroup" class="col-group-impact col-group-start">${ui('Catchment & value', 'Doseg i isplativost')}</th>
                    ${parcelBannerMarkup}
                    <th colspan="3" scope="colgroup" class="col-group-meta col-group-start">${ui('Community', 'Zajednica')}</th>
                </tr>
                <tr class="col-headers">
                    ${thTag('#', null, 'col-group-project')}<th class="col-group-project">Mreža</th>${thTag('Autor', 'author_name', 'col-group-project')}${thTag('Duljina', 'total_length_km', 'col-group-network col-group-start')}${thTag('Cijena', 'total_cost_eur', 'col-group-network')}
                    ${thTag('Stanica', 'station_count', 'col-group-network')}${thTag('Broj veza', 'transfer_link_count', 'col-group-network')}${thTag('Stan.', 'total_population', 'col-group-impact col-group-start')}${thTag('Radna mj.', 'total_jobs', 'col-group-impact')}
                    ${thTag('EUR/stan.', 'cost_per_person', 'col-group-impact')}${thTag('EUR/r.mj.', 'cost_per_job', 'col-group-impact')}${parcelHeaderMarkup}${thTag('Popularnost', 'vote_score', 'col-group-meta col-group-start')}
                    ${thTag('Dodano', 'created_at', 'col-group-meta')}<th class="col-group-meta">Podaci</th>
                </tr>
            </thead><tbody>`;

        currentProjects.forEach((project, index) => {
            const rank = index + 1;
            const storedVote = getStoredVote(project.id);
            const isPending = pendingVotes.has(project.id);
            const parcelCellsMarkup = parcelsEnabled
                ? ['parcels_all', 'parcels_owners', 'parcels_up_to_five', 'parcels_up_to_three',
                    'parcels_sole', 'parcels_individuals', 'parcels_companies', 'parcels_public']
                    .map((key, idx) => parcelCellMarkup(project.parcels, key, idx === 0))
                    .join('')
                : '';
            html += `<tr class="project-row" data-project-id="${project.id}">
                <td class="rank col-group-project">${getRankMarkup(rank)}</td>
                <td class="network-thumb col-group-project" data-project-id="${project.id}">${networkThumbnailMarkup(project)}</td>
                <td class="author-cell col-group-project">${projectNameMarkup(project)}
                    <span class="mobile-score">${formatCurrencyMetric(project.cost_per_person)}${ui('/person', '/stan.')} · ${formatCost(project.total_cost_eur)} €</span>
                </td>
                <td class="col-group-network col-group-start">${i18n.formatDecimal(project.total_length_km, 1)} km</td>
                <td class="col-group-network">${formatCost(project.total_cost_eur)} &euro; ${objectsButtonMarkup(project.id)}</td>
                <td class="col-group-network">${project.station_count}</td>
                <td class="col-group-network">${Number(project.transfer_link_count) || 0}</td>
                <td class="col-group-impact col-group-start">${formatMetric(project.total_population)}</td>
                <td class="col-group-impact">${formatMetric(project.total_jobs)}</td>
                <td class="col-group-impact">${formatCurrencyMetric(project.cost_per_person)}</td>
                <td class="col-group-impact">${formatCurrencyMetric(project.cost_per_job)}</td>
                ${parcelCellsMarkup}
                <td class="popularity-cell col-group-meta col-group-start">
                    <div class="vote-controls">
                        <button
                            type="button"
                            class="vote-btn ${storedVote === 'up' ? 'active-up' : ''}"
                            data-project-id="${project.id}"
                            data-direction="up"
                            aria-label="Glasaj pozitivno za ${escapeAttribute(displayProjectName(project.author_name))}"
                            ${isPending ? 'disabled' : ''}
                        >&#9650;</button>
                        <span class="vote-score">${formatVoteScore(project.vote_score)}</span>
                        <button
                            type="button"
                            class="vote-btn ${storedVote === 'down' ? 'active-down' : ''}"
                            data-project-id="${project.id}"
                            data-direction="down"
                            aria-label="Glasaj negativno za ${escapeAttribute(displayProjectName(project.author_name))}"
                            ${isPending ? 'disabled' : ''}
                        >&#9660;</button>
                    </div>
                </td>
                <td class="created-cell col-group-meta">${formatCreatedAt(project.created_at, UI_LOCALE)}</td>
                <td class="col-group-meta">${exportButtonMarkup(project)}</td>
            </tr>`;
        });

        html += '</tbody></table></div>';
        contentDiv.innerHTML = html;
        const next = contentDiv.querySelector('.table-scroll');
        next.scrollLeft = left;
        next.scrollTop = top;
        observeNetworkThumbnails();
        attachLeaderboardEvents();
    }

    // The whole row navigates to the planner, so the 📋 must swallow its click.
    function attachObjectsButtons() {
        contentDiv.querySelectorAll('.objects-btn').forEach((button) => {
            button.addEventListener('click', (event) => {
                event.stopPropagation();
                openObjectsModal(Number(button.dataset.objectsId));
            });
        });
    }

    function markCurrentProject() {
        const id = host ? host.currentId() : from;
        for (const row of contentDiv.querySelectorAll('.project-row')) {
            const current = Boolean(id) && row.dataset.projectId === String(id);
            if (current === row.hasAttribute('aria-current')) continue;
            if (current) {
                row.setAttribute('aria-current', 'true');
                const marker = document.createElement('span');
                marker.className = 'current-marker';
                marker.textContent = ui('On map', 'Na karti');
                row.querySelector('.project-link').after(marker);
            } else {
                row.removeAttribute('aria-current');
                row.querySelector('.current-marker')?.remove();
            }
        }
    }

    function attachProjectRowLinks() {
        markCurrentProject();
        contentDiv.querySelectorAll('.project-row').forEach((row) => {
            row.addEventListener('click', (event) => {
                if (event.defaultPrevented || event.target.closest('button')) return;
                const anchor = event.target.closest('a');
                if (anchor && !anchor.matches('.project-link')) return;
                if (host && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
                    event.preventDefault();
                    host.dismiss(Number(row.dataset.projectId));
                } else if (!anchor) {
                    const href = getPlannerProjectHref(row.dataset.projectId);
                    if (host) window.open(href, '_blank', 'noopener');
                    else window.location.href = href;
                }
            });
        });
    }

    function attachLeaderboardEvents() {
        attachObjectsButtons();
        attachExportButtons();
        contentDiv.querySelectorAll('th.sortable').forEach(th => {
            th.addEventListener('click', () => {
                const key = th.dataset.sortKey;
                if (!key || !SORTABLE_KEYS.has(key)) return;
                if (currentSortKey === key) {
                    currentSortDir = currentSortDir === 'asc' ? 'desc' : 'asc';
                } else {
                    const col = SORTABLE_COLUMNS.find(c => c.key === key);
                    currentSortKey = key;
                    currentSortDir = col ? col.defaultDir : 'asc';
                }
                renderLeaderboard();
            });
        });

        attachProjectRowLinks();

        contentDiv.querySelectorAll('.vote-btn').forEach(button => {
            button.addEventListener('click', event => {
                event.stopPropagation();
                const projectId = Number(button.dataset.projectId);
                const direction = button.dataset.direction;
                if (!Number.isInteger(projectId) || !direction) return;
                handleVote(projectId, direction);
            });
        });
    }

    function getPricingFieldValue(field, pricing) {
        const value = Number(pricing[field.key] || 0) / field.scale;
        const rounded = Number(value.toFixed(2));
        return Number.isInteger(rounded) ? String(rounded) : String(rounded);
    }

    function formatPricingPreview(field, value) {
        if (!Number.isFinite(value)) {
            return 'Nije ukljuceno u izracun.';
        }
        if (field.group === 'object') {
            return `Trenutno: ×${value}`;
        }
        if (field.key.endsWith('TrackPerKm')) {
            return `Trenutno: ${formatCost(value)} EUR/km`;
        }
        return `Trenutno: ${formatCost(value)} EUR`;
    }

    function renderPricingGroupCards(fields) {
        return fields.map(field => {
            const isConfigurable = field.configurable !== false;
            // A locked field is either not implemented yet (vehicles) or fixed by
            // definition (the ground-level multiplier, which IS the base price).
            // Showing "Uskoro" for the latter reads as a missing feature.
            const isFixed = !isConfigurable && field.fixedValue != null;
            const helpText = isConfigurable
                ? formatPricingPreview(field, activePricing[field.key])
                : (field.fixedHelp || ui('This item cannot be set yet.', 'Ovu stavku još nije moguće podešavati.'));
            const lockedValue = isFixed ? `×${field.fixedValue}` : i18n.t('comingSoon');

            return `<div class="price-card ${isConfigurable ? '' : 'disabled'}">
                <div class="price-card-header">
                    <span class="price-card-icon" aria-hidden="true">${field.icon}</span>
                    <div>
                        <div class="price-card-title">${escapeHtml(field.label)}</div>
                        <span class="price-card-unit">${escapeHtml(field.unitLabel)}</span>
                    </div>
                </div>
                <input
                    class="price-card-input"
                    aria-label="${escapeAttribute(field.label)}"
                    ${isConfigurable ? 'type="number" required min="0" step="any" inputmode="decimal"' : 'type="text" disabled'}
                    ${isConfigurable ? `data-price-key="${field.key}"` : `value="${lockedValue}"`}
                >
                <div class="price-card-help" data-price-help-key="${field.key}">${escapeHtml(helpText)}</div>
            </div>`;
        }).join('');
    }

    function renderPricingCards() {
        if (!pricingApi) return;

        pricesGrid.innerHTML = pricingApi.FIELD_GROUPS.map(group => `
            <div class="price-group">
                <div class="price-group-title">${group.title}</div>
                ${renderPricingGroupCards(group.fields)}
            </div>`).join('');

        fillPricingForm(pricingApi.loadPricing());
    }

    function fillPricingForm(pricing) {
        if (!pricingApi) return;

        pricingApi.CONFIGURABLE_FIELDS.forEach(field => {
            const input = pricesGrid.querySelector(`[data-price-key="${field.key}"]`);
            if (!input) return;
            input.value = getPricingFieldValue(field, pricing);
        });

        pricingApi.DISPLAY_FIELDS.forEach(field => {
            const help = pricesGrid.querySelector(`[data-price-help-key="${field.key}"]`);
            if (!help) return;
            if (field.configurable === false) {
                help.textContent = field.fixedHelp || ui('This item cannot be set yet.', 'Ovu stavku još nije moguće podešavati.');
                return;
            }
            help.textContent = formatPricingPreview(field, pricing[field.key]);
        });
    }

    function openPricesModal() {
        renderPricingCards();
        pricesModal.classList.remove('hidden');
    }

    function closePricesModal() {
        pricesModal.classList.add('hidden');
    }

    function readPricingForm() {
        if (!pricingApi) return { ...DEFAULT_PRICING };

        const nextPricing = {};
        for (const field of pricingApi.CONFIGURABLE_FIELDS) {
            const input = pricesGrid.querySelector(`[data-price-key="${field.key}"]`);
            const normalizedValue = Number(input?.value);
            if (!Number.isFinite(normalizedValue) || normalizedValue < 0) {
                throw new Error(`Neispravna vrijednost za "${field.label}".`);
            }
            // Multipliers (scale 1) keep decimals; money fields round to whole EUR
            nextPricing[field.key] = field.scale === 1 ? normalizedValue : Math.round(normalizedValue * field.scale);
        }
        return nextPricing;
    }

    function savePricingSettings() {
        if (!pricingApi) return;
        for (const input of pricesGrid.querySelectorAll('input[data-price-key]')) {
            if (!input.reportValidity()) return;
        }

        let nextPricing;
        try {
            nextPricing = readPricingForm();
        } catch (error) {
            showFeedback(error.message, true);
            return;
        }

        if (pricingApi.hasCustomPricing(nextPricing)) pricingApi.savePricing(nextPricing);
        else pricingApi.clearPricing();
        closePricesModal();
        changePriceMode(true);
    }

    function updateProjectsVoteData(projectId, payload) {
        [serverProjects, currentProjects].forEach(projects => {
            const project = projects.find(entry => Number(entry.id) === projectId);
            if (!project) return;
            project.upvotes = payload.upvotes;
            project.downvotes = payload.downvotes;
            project.vote_score = payload.vote_score;
            project.popularity = payload.vote_score;
        });
    }

    let previousSummary;
    async function loadLeaderboard({ preserveContent = false } = {}) {
        const revision = ++listRevision;
        if (!preserveContent) {
            contentDiv.innerHTML = `<div class="loading">${i18n.t('loading')}</div>`;
        }

        try {
            // Column sorting is local. It must not change ranked membership.
            const payload = await leaderboardDataApi.fetchLeaderboard();
            if (revision !== listRevision) return;
            // Keep the table, focused row and active pricing scenario intact if
            // the stored ranking has not changed since the last visible visit.
            const summary = JSON.stringify(payload);
            if (preserveContent && summary === previousSummary && serverProjects.length) return;
            if (summary !== previousSummary && appliedWalkMinutes !== DEFAULT_WALK_MINUTES) {
                appliedWalkMinutes = DEFAULT_WALK_MINUTES;
                selectedWalkMinutes = DEFAULT_WALK_MINUTES;
                activeWalkRows = null;
                activeWalkCalculatedAt = null;
                syncWalkControls();
            }
            previousSummary = summary;
            serverProjects = payload.map(applyCachedProjectDetail);
            updateTabCount('ranked', serverProjects.length);
            await rebuildCurrentProjects();
        } catch (error) {
            if (revision !== listRevision) return;
            if (preserveContent && contentDiv.querySelector('.project-row')) {
                showFeedback(ui('Could not refresh the ranking. Showing the previous results.',
                    'Ažuriranje ljestvice nije uspjelo. Prikazani su prethodni rezultati.'), true);
                previousSummary = null;
                return;
            }
            contentDiv.innerHTML = `<div class="error">${escapeHtml(error.message)}</div>`;
            showFeedback(ui('Unable to load the leaderboard.', 'Učitavanje ljestvice nije uspjelo.'), true);
        }
    }

    async function handleVote(projectId, direction) {
        if (pendingVotes.has(projectId)) return;
        if (getStoredVote(projectId) === direction) return;

        pendingVotes.add(projectId);
        renderLeaderboard();

        try {
            const response = await fetch(`${API_BASE_URL}/transit/projects/${projectId}/vote`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ direction }),
            });
            const payload = await response.json().catch(() => ({}));
            if (account.refused(response.status, payload)) {
                showFeedback(ui('Voting needs an account.', 'Za glasanje je potreban račun.'), true, account.signInLink(ui('Sign in', 'Prijavi se')));
                return;
            }
            if (!response.ok) {
                throw new Error(payload.error || `Greska: ${response.status}`);
            }

            updateProjectsVoteData(projectId, payload);
            storeVote(projectId, direction);
            renderLeaderboard();
            showFeedback(direction === 'up' ? 'Glas za projekt je spremljen.' : 'Negativan glas je spremljen.');
        } catch (error) {
            showFeedback(error.message, true);
        } finally {
            pendingVotes.delete(projectId);
            renderLeaderboard();
        }
    }

    if (host) {
        host.ready(stale => {
            markCurrentProject();
            if (stale) {
                setActiveTab(activeTab);
                prefetchInactiveTabCounts();
            } else if (activeTab === 'ranked') {
                loadLeaderboard({ preserveContent: true });
            }
        });
    }

    // The map keeps its iframe mounted between visits. Never poll a closed
    // dialog or a hidden page. A long-lived visible board also picks up changes.
    function refreshVisibleBoard() {
        if (document.hidden || activeTab !== 'ranked' || pendingVotes.size || walkRecalcInFlight) return;
        if (host && !window.frameElement?.closest('dialog')?.open) return;
        loadLeaderboard({ preserveContent: true });
    }
    document.addEventListener('visibilitychange', refreshVisibleBoard);
    window.setInterval(refreshVisibleBoard, 5 * 60 * 1000);

    openPricesBtn?.addEventListener('click', () => openPricesModal());
    cancelPricesBtn?.addEventListener('click', () => closePricesModal());
    resetPricesBtn?.addEventListener('click', () => fillPricingForm(DEFAULT_PRICING));
    savePricesBtn?.addEventListener('click', () => savePricingSettings());
    pricesModal?.addEventListener('click', event => {
        if (event.target === pricesModal) {
            closePricesModal();
        }
    });
    document.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        event.preventDefault();
        if (!pricesModal.classList.contains('hidden')) closePricesModal();
        else if (!objectsModal.classList.contains('hidden')) closeObjectsModal();
        else host?.dismiss();
    });

    updatePriceButtonLabel();
    if (backToPlannerLink) {
        const fromProjectId = new URLSearchParams(window.location.search).get('from');
        backToPlannerLink.href = fromProjectId
            ? getPlannerProjectHref(fromProjectId)
            : getPlannerBaseHref();
    }
    attachTabLink(tabRankedBtn, 'ranked');
    attachTabLink(tabUnrankedBtn, 'unranked');
    attachTabLink(tabExistingBtn, 'existing');
    attachTabLink(tabFundedBtn, 'funded');
    setActiveTab(new URLSearchParams(window.location.search).get('tab'));
    prefetchInactiveTabCounts();

    window.addEventListener('popstate', () => {
        setActiveTab(new URLSearchParams(window.location.search).get('tab'));
    });

    // Reload data when browser restores page from bfcache (back/forward navigation)
    // so a project saved just before navigating here is visible immediately.
    window.addEventListener('pageshow', (event) => {
        if (event.persisted) {
            serverProjects = [];
            currentProjects = [];
            if (activeTab === 'unranked') loadUnranked();
            else if (activeTab === 'existing') loadExisting();
            else if (activeTab === 'funded') loadFunded();
            else loadLeaderboard({ preserveContent: true });
            prefetchInactiveTabCounts();
        }
    });
})();
