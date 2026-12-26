import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const themeSource = await readFile(new URL('../web/theme.js', import.meta.url), 'utf8');

function createHarness({ prefersDark = false, stored = null } = {}) {
    const storage = new Map();
    if (stored !== null) storage.set('utp-theme', stored);
    const mediaListeners = [];
    const media = {
        matches: prefersDark,
        addEventListener(event, fn) { if (event === 'change') mediaListeners.push(fn); },
    };
    const attrs = new Map();
    const dataset = new Proxy({}, {
        get(_, key) { return attrs.get(String(key)); },
        set(_, key, value) { attrs.set(String(key), String(value)); return true; },
        deleteProperty(_, key) { attrs.delete(String(key)); return true; },
    });
    const docEl = {
        dataset,
        removeAttribute(name) {
            if (name === 'data-theme') attrs.delete('theme');
        },
    };
    const events = [];
    const context = {
        module: { exports: {} },
        localStorage: {
            getItem: key => (storage.has(key) ? storage.get(key) : null),
            setItem: (key, value) => { storage.set(key, String(value)); },
            removeItem: key => { storage.delete(key); },
        },
        matchMedia: () => media,
        document: {
            documentElement: docEl,
            querySelectorAll: () => [],
        },
        CustomEvent: class CustomEvent {
            constructor(type, init) { this.type = type; this.detail = init?.detail; }
        },
        dispatchEvent(evt) { events.push(evt); },
        addEventListener() {},
    };
    context.window = context;
    context.globalThis = context;
    vm.runInNewContext(themeSource, context);
    return {
        api: context.__utpTheme,
        attrs,
        storage,
        events,
        setPrefersDark(next) {
            media.matches = next;
            for (const fn of mediaListeners) fn();
        },
    };
}

const web = path => readFile(new URL(`../web/${path}`, import.meta.url), 'utf8');

test('dialogs and the leaderboard take every colour from the theme, and pages hold no styles of their own', async () => {
    const colour = /#[0-9a-f]{3,8}\b|rgba?\(|\b(?:white|black)\b(?!-)/i;
    // A selector's #id is no colour.
    const coloured = css => css.replace(/\/\*[\s\S]*?\*\//g, '').split(/[{};]/).filter(part => /^\s*[\w-]+\s*:/.test(part) && colour.test(part.replace(/^[^:]*:/, '')));
    for (const file of ['leaderboard.css', 'planner-grade/civil-objects.css']) assert.deepEqual(coloured(await web(file)), [], file);
    const rules = (await web('transit.css')).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g);
    for (const [, selector, body] of rules) {
        if (/\.(?:modal|info-modal|confirm-modal|game-log|share-popup|share-link|share-copy|share-export|popup-icon-btn|line-popup)/.test(selector)) assert.deepEqual(coloured(body), [], selector.trim());
    }
    for (const page of ['transit.html', 'leaderboard.html']) assert.doesNotMatch(await web(page), /<style\b|\sstyle=/, page);
});

test('defaults to auto and follows OS prefers-color-scheme automatically', () => {
    const h = createHarness({ prefersDark: true });
    assert.equal(h.api.getPreference(), 'auto');
    assert.equal(h.api.resolvedTheme(), 'dark');
    assert.equal(h.attrs.get('theme'), undefined);
    assert.equal(h.attrs.get('resolvedTheme'), 'dark');

    h.setPrefersDark(false);
    assert.equal(h.api.resolvedTheme(), 'light');
    assert.equal(h.attrs.get('resolvedTheme'), 'light');
    assert.equal(h.events.at(-1).detail.resolved, 'light');
});

test('explicit dark and light overrides persist and return to auto cleanly', () => {
    const h = createHarness({ prefersDark: false });
    h.api.setPreference('dark');
    assert.equal(h.storage.get('utp-theme'), 'dark');
    assert.equal(h.attrs.get('theme'), 'dark');
    assert.equal(h.attrs.get('resolvedTheme'), 'dark');

    // OS change does not override explicit dark selection
    h.setPrefersDark(false);
    assert.equal(h.attrs.get('resolvedTheme'), 'dark');

    h.api.setPreference('auto');
    assert.equal(h.storage.has('utp-theme'), false);
    assert.equal(h.attrs.get('theme'), undefined);
    assert.equal(h.attrs.get('resolvedTheme'), 'light');
});
