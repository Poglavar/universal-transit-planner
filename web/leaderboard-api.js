// Summary lists, bounded pagination, coalesced project reads and lazy visible previews.
(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.__leaderboardApi = api;
})(typeof window === 'undefined' ? null : window, function (root) {
    function createClient({ apiBaseUrl, fetchImpl, pageLimit = 100, maxOffset = 10000 } = {}) {
        const base = String(apiBaseUrl || '').replace(/\/+$/, '');
        const request = fetchImpl || (root && root.fetch ? root.fetch.bind(root) : globalThis.fetch);
        if (!base) throw new Error('A transit API base URL is required.');
        if (typeof request !== 'function') throw new Error('A fetch implementation is required.');
        if (!Number.isInteger(pageLimit) || pageLimit < 1 || pageLimit > 100) {
            throw new Error('Transit page limit must be between 1 and 100.');
        }
        if (!Number.isInteger(maxOffset) || maxOffset < 0 || maxOffset > 10000) {
            throw new Error('Transit maximum offset must be between 0 and 10000.');
        }
        const detailRequests = new Map();
        const detailCache = new Map();
        const maxCachedDetails = 200;

        async function readList(url) {
            const response = await request(url, { cache: 'no-store' });
            if (!response.ok) throw new Error('Transit list request failed (' + response.status + ').');
            const value = await response.json();
            if (!Array.isArray(value)) throw new Error('Transit list response is not an array.');
            return value;
        }

        async function readPages(path, retry = true) {
            const all = [];
            for (let offset = 0; offset <= maxOffset; offset += pageLimit) {
                const page = await readList(base + '/transit/' + path + '&limit=' + pageLimit + '&offset=' + offset);
                // An atomic publication can fall between two HTTP requests.
                // Discard those pages and restart once rather than mixing rankings.
                if (all.length && page.length && page[0].leaderboard_calculated_at !== all[0].leaderboard_calculated_at) {
                    if (retry) return readPages(path, false);
                    throw new Error('Ranking changed during pagination.');
                }
                all.push(...page);
                if (page.length < pageLimit) return all;
            }
            throw new Error('Transit list exceeds the supported pagination range.');
        }

        // Submitted proposals are immutable. Reuse each compact bill across
        // edits, sort changes and tab visits. Failed batches remain retryable.
        const bills = new Map();
        const pending = new Map();
        async function fetchQuantities(projects) {
            const ids = [...new Set(projects.map(row => Number(row.id)))];
            for (let i = 0; i < ids.length; i += pageLimit) {
                const batch = ids.slice(i, i + pageLimit);
                const missing = batch.filter(id => !bills.has(id) && !pending.has(id));
                if (missing.length) {
                    const load = readList(base + '/transit/leaderboard-pricing?ids=' + missing.join(','))
                        .then(rows => {
                            for (const { id, items } of rows) {
                                if (Array.isArray(items) && items.length) bills.set(Number(id), items);
                            }
                            if (missing.some(id => !bills.has(id))) throw new Error('Incomplete bill');
                        }).finally(() => missing.forEach(id => pending.delete(id)));
                    missing.forEach(id => pending.set(id, load));
                }
                await Promise.all(batch.map(id => pending.get(id)));
            }
            return bills;
        }

        async function fetchWalkStatus(walkMinutes) {
            const response = await request(
                base + '/transit/leaderboard-walk?walk_minutes=' + encodeURIComponent(String(walkMinutes)),
                { cache: 'no-store' },
            );
            const payload = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(payload.error || ('Walk-time estimate failed (' + response.status + ').'));
            return payload;
        }

        async function startWalkRecalculation(walkMinutes) {
            const response = await request(base + '/transit/leaderboard-walk', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ walk_minutes: Number(walkMinutes) }),
                cache: 'no-store',
            });
            const payload = await response.json().catch(() => ({}));
            if (!response.ok) {
                const error = new Error(payload.error || ('Walk-time recalculation failed (' + response.status + ').'));
                error.status = response.status;
                error.payload = payload;
                throw error;
            }
            return { httpStatus: response.status, data: payload };
        }

        return Object.freeze({
            fetchQuantities,
            fetchWalkStatus,
            startWalkRecalculation,
            fetchLeaderboard(sort) {
                const selectedSort = encodeURIComponent(String(sort || 'cost_per_person'));
                return readPages('leaderboard?sort=' + selectedSort + '&view=summary');
            },
            fetchFunded() {
                return readPages('funded?view=summary');
            },
            fetchUnranked() {
                return readPages('unranked?view=summary');
            },
            async fetchProjectDetail(projectId) {
                const key = String(projectId);
                if (detailCache.has(key)) {
                    const cached = detailCache.get(key);
                    detailCache.delete(key);
                    detailCache.set(key, cached);
                    return cached;
                }
                const active = detailRequests.get(key);
                if (active) return active;
                const task = (async () => {
                    const response = await request(base + '/transit/projects/' + encodeURIComponent(key), { cache: 'no-store' });
                    if (!response.ok) throw new Error('Transit project request failed (' + response.status + ').');
                    const detail = await response.json();
                    detailCache.set(key, detail);
                    while (detailCache.size > maxCachedDetails) detailCache.delete(detailCache.keys().next().value);
                    return detail;
                })();
                detailRequests.set(key, task);
                try {
                    return await task;
                } finally {
                    if (detailRequests.get(key) === task) detailRequests.delete(key);
                }
            },
        });
    }

    function createLazyPreviewQueue({ Observer, concurrency = 2, isCurrent, load, onLoad, onError } = {}) {
        if (!Number.isInteger(concurrency) || concurrency < 1) throw new Error('Preview concurrency must be positive.');
        if (typeof load !== 'function' || typeof onLoad !== 'function') throw new Error('Preview loading callbacks are required.');
        const IntersectionObserverImpl = Observer === undefined ? root?.IntersectionObserver : Observer;
        let records = new WeakMap();
        let queue = [];
        const queued = new Set();
        const pending = new Set();
        let active = 0;
        let observer = null;
        const current = isCurrent || (element => element && element.isConnected !== false);

        function pump() {
            while (active < concurrency && queue.length) {
                const element = queue.shift();
                queued.delete(element);
                const projectId = records.get(element);
                if (!projectId || !current(element, projectId)) continue;
                active++;
                pending.add(element);
                Promise.resolve().then(() => load(projectId)).then(detail => {
                    if (current(element, projectId)) onLoad(element, projectId, detail);
                }).catch(error => {
                    if (current(element, projectId) && typeof onError === 'function') onError(element, projectId, error);
                }).finally(() => {
                    active--;
                    pending.delete(element);
                    pump();
                });
            }
        }

        function enqueue(element) {
            if (!records.has(element) || queued.has(element) || pending.has(element)) return false;
            const projectId = records.get(element);
            if (!current(element, projectId)) return false;
            if (observer) observer.unobserve(element);
            queued.add(element);
            queue.push(element);
            pump();
            return true;
        }

        if (typeof IntersectionObserverImpl === 'function') {
            observer = new IntersectionObserverImpl(entries => {
                for (const entry of entries) if (entry.isIntersecting) enqueue(entry.target);
            }, { rootMargin: '120px 0px' });
        }

        return Object.freeze({
            available: Boolean(observer),
            observe(element, projectId) {
                if (!element || projectId === undefined || projectId === null) return false;
                records.set(element, String(projectId));
                if (observer) observer.observe(element);
                return true;
            },
            retry(element, projectId) {
                if (!element) return false;
                if (projectId !== undefined && projectId !== null) records.set(element, String(projectId));
                return enqueue(element);
            },
            reset() {
                if (observer) observer.disconnect();
                records = new WeakMap();
                queue = [];
                queued.clear();
            },
            get activeCount() { return active; },
            get queuedCount() { return queue.length; },
        });
    }

    return Object.freeze({ createClient, createLazyPreviewQueue });
});
