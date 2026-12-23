(function (root) {
    function escapeHtml(value) {
        return String(value ?? '')
            .replaceAll('&', '&amp;')
            .replaceAll('<', '&lt;')
            .replaceAll('>', '&gt;')
            .replaceAll('"', '&quot;')
            .replaceAll("'", '&#39;');
    }

    function safeHttpUrl(value) {
        try {
            const url = new URL(String(value || ''));
            return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
        } catch {
            return null;
        }
    }

    function linkedText(text, url) {
        const escaped = escapeHtml(text);
        const href = safeHttpUrl(url);
        return href
            ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener">${escaped}</a>`
            : escaped;
    }

    function format(record) {
        if (!record || typeof record !== 'object') return null;
        const name = String(record.name || '').trim();
        if (!name) return null;
        const source = linkedText(name, record.url);
        const license = String(record.license || '').trim();
        return license ? `${source} · ${linkedText(license, record.licenseUrl)}` : source;
    }

    function formatAll(records) {
        if (!Array.isArray(records)) return [];
        return [...new Set(records.map(format).filter(Boolean))];
    }

    const api = Object.freeze({ format, formatAll });
    root.__transitProviderAttribution = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
