// Puts new markup into a container but replaces only the elements that changed.
// A panel re-rendered when its data arrives (a route's height profile, say) keeps
// every unchanged element as the same node, so a button pressed at that moment
// still gets its click and a field keeps its focus. Loaded before transit.js.
(function initDomPatch(root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.__domPatch = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function createDomPatchApi() {
    'use strict';

    // Same element with the same attributes and as many children: only what is
    // inside it can differ, so it is kept and its children are compared in turn.
    function sameShell(current, next) {
        if (current.nodeType !== 1 || next.nodeType !== 1 || current.nodeName !== next.nodeName) return false;
        if (current.attributes.length !== next.attributes.length) return false;
        for (const attribute of current.attributes) {
            if (next.getAttribute(attribute.name) !== attribute.value) return false;
        }
        return current.childNodes.length === next.childNodes.length;
    }

    function patchNode(current, next) {
        if (current.isEqualNode(next)) return;
        if (sameShell(current, next)) {
            const nextChildren = [...next.childNodes];
            [...current.childNodes].forEach((child, index) => patchNode(child, nextChildren[index]));
            return;
        }
        current.replaceWith(next);
    }

    function patchChildren(container, html) {
        const template = container.ownerDocument.createElement('template');
        template.innerHTML = html;
        const next = [...template.content.childNodes];
        const current = [...container.childNodes];
        if (next.length !== current.length) {
            container.replaceChildren(...next);
            return;
        }
        current.forEach((node, index) => patchNode(node, next[index]));
    }

    return Object.freeze({ patchChildren });
}));
