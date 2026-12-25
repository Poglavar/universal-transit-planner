// The planner's short messages: news, warnings and hints that go away on their own. All of them look
// alike (.toast in transit.css) and stand in the middle of what no open panel covers, wherever that is
// at the moment. What is said, and whether it goes in the game log, is showToast() in transit.js.
//
// UMD so that the arithmetic runs under the node tests.
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.messages = api;
}(typeof window !== 'undefined' ? window : globalThis, function () {
    'use strict';

    // A message is not squeezed into less than this. A panel that would leave less, as a phone's menu
    // does, is the screen: the message stands on it.
    const LEAST = Object.freeze({ width: 260, height: 120 });

    // The part of the screen that is left beside, above or below the panels: from each panel the
    // larger one. Rectangles are { left, top, right, bottom }.
    function freeArea(screen, panels) {
        const area = ({ left, top, right, bottom }) => (right - left) * (bottom - top);
        let free = { ...screen };
        for (const panel of [...panels].sort((a, b) => area(b) - area(a))) {
            if (panel.left >= free.right || panel.right <= free.left || panel.top >= free.bottom || panel.bottom <= free.top) continue;
            const [largest] = [
                { ...free, right: panel.left }, { ...free, left: panel.right },
                { ...free, bottom: panel.top }, { ...free, top: panel.bottom },
            ].filter(({ left, top, right, bottom }) => right - left >= LEAST.width && bottom - top >= LEAST.height)
                .sort((a, b) => area(b) - area(a));
            if (largest) free = largest;
        }
        return free;
    }

    const api = { freeArea };
    if (typeof document === 'undefined') return api;

    const PANELS = '#controls, #civilObjectsPanel, #elevationDock, #selectionSheet, .map-card';
    // Two at a time: a burst of messages must not stack up over the map.
    const MOST = 2;
    const host = document.getElementById('messages');

    // Follows the panels as long as a message is there: one may slide open meanwhile.
    let following = false;
    function follow() {
        following = host.childElementCount > 0;
        if (!following) return;
        const { offsetLeft: left, offsetTop: top, width, height } = window.visualViewport;
        const panels = [...document.querySelectorAll(PANELS)].map(panel => panel.getBoundingClientRect()).filter(box => box.width && box.height);
        const free = freeArea({ left, top, right: left + width, bottom: top + height }, panels);
        for (const [side, at] of Object.entries(free)) {
            const value = `${Math.round(at)}px`;
            if (host.style.getPropertyValue(`--free-${side}`) !== value) host.style.setProperty(`--free-${side}`, value);
        }
        requestAnimationFrame(follow);
    }

    // content: text, or a list of texts and elements. Messages carry link parameters, server errors and
    // names typed by other people, so a text is never markup.
    // actions: a button for each { label, onClick }; kind: a name to take the message away by.
    function show(content, { isError = false, actions = [], kind = '' } = {}) {
        if (kind) hide(kind);
        const message = document.createElement('div');
        message.className = 'toast';
        message.classList.toggle('toast-error', isError);
        // Something to be pressed or learnt stays longer.
        const isLong = Boolean(actions.length || kind);
        message.classList.toggle('is-long', isLong);
        if (kind) message.dataset.kind = kind;
        message.append(...[content].flat());
        if (actions.length) {
            const row = document.createElement('div');
            row.className = 'toast-actions';
            row.append(...actions.map(({ label, onClick }) => {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'toast-action-btn';
                button.textContent = label;
                button.addEventListener('click', () => {
                    message.remove();
                    onClick();
                });
                return button;
            }));
            message.append(row);
        }
        while (host.childElementCount >= MOST) host.firstElementChild.remove();
        host.append(message);
        message.addEventListener('animationend', (event) => {
            if (event.animationName === 'toast-out') message.remove();
        });
        // Where the animation does not run, as in a message that is hidden.
        setTimeout(() => message.remove(), isLong ? 8000 : 4000);
        if (!following) follow();
    }

    const hide = kind => host.querySelector(`[data-kind="${kind}"]`)?.remove();
    const clear = () => host.replaceChildren();

    return Object.assign(api, { show, hide, clear });
}));
