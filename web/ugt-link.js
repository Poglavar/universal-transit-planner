// Pass the same file the editor exports to the UGT tab opened by this click.
// The map starts near the proposal. The file itself never goes into a URL.
(function (root) {
    'use strict';

    function openProposal(host, baseUrl, [lat, lon], file) {
        const url = new URL(baseUrl);
        url.searchParams.set('at', [lat, lon, 14].join(','));
        url.searchParams.set('transit', '1');
        const tab = host.open(url.href, '_blank');
        if (!tab) return Promise.resolve('ugtBlocked');

        return new Promise(resolve => {
            const finish = error => {
                host.removeEventListener('message', onReady);
                host.clearTimeout(timer);
                resolve(error);
            };
            function onReady(event) {
                if (event.source !== tab || event.origin !== url.origin
                    || event.data?.type !== 'ugt:transit-ready' || !event.ports[0]) return;
                const port = event.ports[0];
                port.postMessage(file);
                port.close();
                finish(null);
            }
            const timer = host.setTimeout(() => finish('ugtTimeout'), 60000);
            host.addEventListener('message', onReady);
        });
    }

    root.UgtLink = Object.freeze({ openProposal });
})(globalThis);
