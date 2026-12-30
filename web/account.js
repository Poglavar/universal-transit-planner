// The account a city asks for before a line is saved for everyone or voted on (providers.account in the manifest):
// who is signed in, and the page where one signs in. A city without it lets everyone publish. The page opens in a new
// tab, so an unsaved drawing stays where it is; the caller asks again when its own tab gets the focus back.
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.__plannerAccount = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
    function create({ provider, language, fetchImpl } = {}) {
        const page = provider?.pageUrl || null;
        return {
            // False only when the account service says so: when it cannot be asked, publishing decides.
            async needsSignIn() {
                if (!page) return false;
                try {
                    const response = await (fetchImpl || fetch)(provider.statusUrl, { credentials: 'same-origin', cache: 'no-store' });
                    return response.ok && (await response.json()).signed_in === false;
                } catch {
                    return false;
                }
            },
            // The signed-in account's own votes, { project id: 1 or -1 }; none where the city has no accounts.
            async votes(url) {
                if (!page) return {};
                try {
                    const response = await (fetchImpl || fetch)(url, { credentials: 'same-origin', cache: 'no-store' });
                    return (response.ok && (await response.json()).votes) || {};
                } catch {
                    return {};
                }
            },
            // The planner API's refusal of someone not signed in.
            refused: (status, body) => Boolean(page) && status === 401 && body?.reason === 'sign_in_required',
            signInLink(label) {
                const url = new URL(page);
                if (language === 'en') url.searchParams.set('lang', 'en');
                return Object.assign(document.createElement('a'), { href: url.href, target: '_blank', rel: 'noopener', textContent: label });
            },
        };
    }
    return { create };
});
