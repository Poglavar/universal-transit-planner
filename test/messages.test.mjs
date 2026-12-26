// The planner's short messages (web/messages.js): where they stand, and that they are text.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../web/messages.js', import.meta.url), 'utf8');
const loaded = { exports: {} };
vm.runInNewContext(source, { module: loaded });
const free = (screen, ...panels) => JSON.parse(JSON.stringify(loaded.exports.freeArea(screen, panels)));
const box = (left, top, right, bottom) => ({ left, top, right, bottom });

test('messages stand in the largest part that no panel covers', () => {
    const desktop = box(0, 0, 1400, 900);
    const menu = box(1040, 4, 1392, 884);
    assert.deepEqual(free(desktop), desktop);
    assert.deepEqual(free(desktop, menu), box(0, 0, 1040, 900));
    // The height profile below, an object's card on the left.
    assert.deepEqual(free(desktop, menu, box(10, 700, 690, 888)), box(0, 0, 1040, 700));
    assert.deepEqual(free(desktop, menu, box(12, 12, 412, 640)), box(412, 0, 1040, 900));
    // Put away to the side, a panel covers nothing.
    assert.deepEqual(free(desktop, box(1500, 0, 1900, 900)), desktop);
    // No room beside the card: below it.
    assert.deepEqual(free(box(0, 0, 860, 900), box(500, 4, 852, 884), box(12, 12, 412, 640)), box(0, 640, 500, 900));
});

test('on a phone they stand on the menu, and in the half that a list leaves', () => {
    const phone = box(0, 0, 390, 844);
    assert.deepEqual(free(phone, phone), phone);
    assert.deepEqual(free(phone, box(0, 0, 390, 422)), box(0, 422, 390, 844));
    // The list and the profile share the whole screen: on the list, over neither edge.
    assert.deepEqual(free(phone, box(0, 0, 390, 422), box(0, 422, 390, 844)), box(0, 422, 390, 844));
});

test('a message is text, whatever it contains, and at most two are shown', () => {
    const element = () => {
        const node = {
            children: [], dataset: {}, classList: { toggle() {} }, style: { getPropertyValue: () => '', setProperty() {} },
            get childElementCount() { return this.children.length; },
            get firstElementChild() { return this.children[0]; },
            append(...added) { for (const child of added) { this.children.push(child); if (typeof child === 'object') child.parent = this; } },
            remove() { this.parent?.children.splice(this.parent.children.indexOf(this), 1); },
            addEventListener() {}, querySelector: () => null,
        };
        Object.defineProperty(node, 'innerHTML', { set() { assert.fail('a message was inserted as markup'); } });
        return node;
    };
    const host = element();
    const page = {
        module: { exports: {} }, requestAnimationFrame() {}, setTimeout() {},
        document: { getElementById: () => host, createElement: element, querySelectorAll: () => [] },
        visualViewport: { offsetLeft: 0, offsetTop: 0, width: 1400, height: 900 },
    };
    page.window = page;
    vm.runInNewContext(source, page);
    const hostile = 'Linija <img src=x onerror=alert(1)> ne postoji.';
    page.module.exports.show(hostile, { isError: true });
    assert.deepEqual([...host.children[0].children], [hostile]);
    page.module.exports.show('Druga');
    page.module.exports.show('Treća');
    assert.deepEqual(host.children.map(message => message.children[0]), ['Druga', 'Treća']);
});

test('clicking a message copies its plain text without action button labels', async () => {
    let copied = null;
    const element = () => {
        const listeners = new Map();
        const node = {
            children: [], dataset: {}, classList: { toggle() {} }, style: { getPropertyValue: () => '', setProperty() {} },
            get childElementCount() { return this.children.length; },
            get firstElementChild() { return this.children[0]; },
            append(...added) { for (const child of added) { this.children.push(child); if (typeof child === 'object') child.parent = this; } },
            remove() { this.parent?.children.splice(this.parent.children.indexOf(this), 1); },
            addEventListener(type, fn) { listeners.set(type, fn); },
            trigger(type, ev = {}) { return listeners.get(type)?.(ev); },
            querySelector: () => null,
        };
        return node;
    };
    const host = element();
    const page = {
        module: { exports: {} }, requestAnimationFrame() {}, setTimeout() { return 1; }, clearTimeout() {},
        navigator: { clipboard: { async writeText(text) { copied = text; } } },
        document: { documentElement: { lang: 'en' }, getElementById: () => host, createElement: element, querySelectorAll: () => [] },
        visualViewport: { offsetLeft: 0, offsetTop: 0, width: 1400, height: 900 },
    };
    page.window = page;
    vm.runInNewContext(source, page);
    page.module.exports.show('Track profile solved.', {
        actions: [{ label: 'Undo', onClick() {} }],
    });
    const toast = host.children[0];
    await toast.trigger('click', { target: toast, stopPropagation() {} });
    assert.equal(copied, 'Track profile solved.');
    assert.equal(toast.dataset.copied, 'true');
});
