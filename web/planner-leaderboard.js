// The existing page owns its tabs, price form, voting and downloads. Mount
// it once, on first use, so closing the dialog keeps its DOM and scroll.
(function (root) {
    'use strict';
    function create({ link, currentId, select, language, ui, updateCount }) {
        const dialog = document.getElementById('leaderboardDialog');
        const external = document.getElementById('leaderboardPage');
        const close = document.getElementById('closeLeaderboard');
        const title = ui('Project leaderboard', 'Ljestvica projekata');
        document.getElementById('leaderboardHeading').textContent = title;
        close.title = ui('Close leaderboard', 'Zatvori ljestvicu');
        close.setAttribute('aria-label', close.title);
        external.title = ui('Open in a new tab', 'Otvori u novoj kartici');
        external.setAttribute('aria-label', external.title);
        let frame;
        let refresh;
        let tab = 'ranked';
        let pendingSelection;
        let closing = false;
        let stale = false;

        function updateLinks() {
            const url = new URL(link.href, location.href);
            url.searchParams.set('lang', language);
            if (currentId()) url.searchParams.set('from', currentId());
            else url.searchParams.delete('from');
            link.href = url.href;
            url.searchParams.set('tab', tab);
            external.href = url.href;
        }

        function show() {
            if (dialog.open) return;
            updateLinks();
            if (!frame) {
                frame = document.createElement('iframe');
                frame.title = title;
                // frameElement is only available to a same-origin child.
                frame.leaderboardHost = {
                    currentId, updateCount, dismiss,
                    ready(callback) { refresh = callback; },
                    setTab(value) { tab = value; updateLinks(); },
                };
                frame.src = link.href;
                dialog.append(frame);
            } else {
                refresh?.(stale);
            }
            stale = false;
            dialog.showModal();
        }

        function finishClosing() {
            closing = false;
            dialog.close();
            const id = pendingSelection;
            pendingSelection = null;
            if (id && String(id) !== String(currentId())) select(id);
        }

        function dismiss(id) {
            if (!dialog.open || closing) return;
            closing = true;
            pendingSelection = Number.isSafeInteger(id) && id > 0 ? id : null;
            // Do the project URL replacement only on the underlying map entry.
            if (history.state?.plannerLeaderboard) history.back();
            else finishClosing();
        }

        function open() {
            if (dialog.open) return;
            history.pushState({ ...history.state, plannerLeaderboard: true }, '', location.href);
            show();
        }

        close.addEventListener('click', () => dismiss());
        dialog.addEventListener('cancel', event => { event.preventDefault(); dismiss(); });
        dialog.addEventListener('keydown', event => event.stopPropagation());
        window.addEventListener('popstate', event => {
            if (event.state?.plannerLeaderboard) show();
            else if (dialog.open) finishClosing();
        });
        // A browser reload can restore a marker without an open dialog.
        if (history.state?.plannerLeaderboard) {
            const { plannerLeaderboard, ...state } = history.state;
            history.replaceState(state, '', location.href);
        }
        updateLinks();
        return { open, updateLinks, invalidate() { stale = true; } };
    }

    root.__plannerLeaderboard = { create };
}(window));
