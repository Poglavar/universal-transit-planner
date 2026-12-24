// The catalog of 3D viewers a planner proposal can be opened in (config/proposal-viewers.json),
// and which of them a city uses: its own list in priority order, else its country's defaults.
// The build resolves the list into the generated city config; the page picks among it by where
// the proposal lies (web/viewer-link.js). Fields and the viewer contract:
// docs/proposal-viewers.md.
import { isLocalDevelopmentUrl, isPlainQuery, isSiteRootPath } from './city-manifest.mjs';

// The contracts a viewer may speak. The page has an adapter for each (viewer-link.js);
// a test keeps the two lists equal.
export const PROPOSAL_VIEWER_ADAPTERS = Object.freeze(['planner-embed-v1', 'planner-embed-v2']);

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const COUNTRY = /^[A-Z]{2}$/;

export function validateViewerCatalog(catalog) {
    const errors = [];
    const add = message => errors.push(message);
    if (!catalog || !Array.isArray(catalog.viewers)) return ['viewers must be an array'];
    const ids = new Set();
    catalog.viewers.forEach((viewer, index) => {
        const at = `viewers[${index}]`;
        if (!viewer || typeof viewer !== 'object' || Array.isArray(viewer)) {
            add(`${at} must be an object`);
            return;
        }
        if (!KEBAB.test(viewer.id || '')) add(`${at}.id must be kebab-case`);
        else if (ids.has(viewer.id)) add(`${at}.id ${viewer.id} is listed twice`);
        else ids.add(viewer.id);
        const label = viewer.label;
        if (!label || typeof label !== 'object' || Array.isArray(label)
            || typeof label.en !== 'string' || !label.en.trim()) {
            add(`${at}.label must name the viewer at least in English (label.en)`);
        } else {
            for (const [language, text] of Object.entries(label)) {
                if (!/^[a-z]{2}$/.test(language) || typeof text !== 'string' || !text.trim()) {
                    add(`${at}.label.${language} must be a name under a two-letter language code`);
                }
            }
        }
        if (!PROPOSAL_VIEWER_ADAPTERS.includes(viewer.adapter)) {
            add(`${at}.adapter must be one of ${PROPOSAL_VIEWER_ADAPTERS.join(', ')}`);
        }
        if (!isSiteRootPath(viewer.path)) add(`${at}.path must be a path from the site root`);
        if (viewer.localUrl !== undefined && !isLocalDevelopmentUrl(viewer.localUrl)) {
            add(`${at}.localUrl must be an http://localhost address`);
        }
        if (viewer.embedQuery !== undefined && !isPlainQuery(viewer.embedQuery)) {
            add(`${at}.embedQuery must be plain name=value pairs`);
        }
        if (viewer.bounds !== undefined) {
            const box = viewer.bounds || {};
            if (![box.west, box.south, box.east, box.north].every(Number.isFinite)
                || box.west >= box.east || box.south >= box.north) {
                add(`${at}.bounds must contain ordered finite west, south, east and north values`);
            }
        }
        if (viewer.defaultForCountries !== undefined
            && (!Array.isArray(viewer.defaultForCountries)
                || !viewer.defaultForCountries.every(code => COUNTRY.test(code)))) {
            add(`${at}.defaultForCountries must be a list of two-letter ISO 3166-1 codes`);
        }
    });
    return errors;
}

// The viewers a city's proposals can open in, best first, as the page receives them. The
// city's own list (providers.proposalViewers) wins, also when it is empty; a city without
// one gets the viewers that are its country's default, in catalog order; with neither, none.
export function resolveProposalViewers(city, catalog) {
    const viewers = catalog?.viewers || [];
    const forPage = ({ defaultForCountries, ...viewer }) => structuredClone(viewer);
    const listed = city?.providers?.proposalViewers;
    if (Array.isArray(listed)) {
        return listed.map(id => {
            const viewer = viewers.find(candidate => candidate.id === id);
            if (!viewer) {
                throw new Error(`providers.proposalViewers names ${id}, which config/proposal-viewers.json does not list`);
            }
            return forPage(viewer);
        });
    }
    if (!city?.country) return [];
    return viewers.filter(viewer => (viewer.defaultForCountries || []).includes(city.country)).map(forPage);
}
