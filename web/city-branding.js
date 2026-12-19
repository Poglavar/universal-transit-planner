(function () {
    const city = window.__TRANSIT_RUNTIME_CONFIG__?.city || {};
    const page = document.body?.dataset.page || 'planner';
    const product = 'Universal Transit Planner';
    const cityName = city.name || 'Example City';
    const branding = city.branding || {};
    const i18n = window.__transitI18n;

    document.documentElement.lang = i18n?.currentLanguage || String(city.locale || 'en').split('-')[0];
    // A city that brands its planner title gets it written into the static HTML at build
    // time; keep it, so search engines index the same title the page was served with.
    if (page === 'leaderboard') {
        document.title = i18n?.t('leaderboardTitle', { city: cityName }) || `${cityName} — Project leaderboard`;
    } else if (!branding.plannerTitle) {
        document.title = i18n?.t('cityPlannerTitle', { city: cityName }) || `${cityName} — ${product}`;
    }

    for (const element of document.querySelectorAll('[data-city-name]')) {
        element.textContent = cityName;
    }

    const logoLink = document.querySelector('.logo-link');
    if (logoLink) {
        logoLink.title = branding.productName || product;
        if (branding.logo) {
            logoLink.replaceChildren(Object.assign(document.createElement('img'), {
                src: branding.logo,
                alt: branding.logoAlt || '',
                className: 'sidebar-logo',
            }));
        }
    }

    const loadingScreen = city.station3d?.loadingScreen;
    const loadingCurtain = document.querySelector('.station-3d-campaign-curtain');
    const loadingBrand = loadingCurtain?.querySelector('.station-3d-campaign-curtain-brand');
    if (loadingBrand && loadingScreen?.logoUrl) {
        loadingBrand.src = loadingScreen.logoUrl;
        loadingBrand.alt = loadingScreen.logoAlt || '';
        loadingBrand.hidden = false;
    }
    for (const [field, property] of [
        ['background', '--station3d-loading-background'],
        ['foreground', '--station3d-loading-foreground'],
        ['accent', '--station3d-loading-accent'],
    ]) {
        if (loadingScreen?.[field]) loadingCurtain?.style.setProperty(property, loadingScreen[field]);
    }

    const authorInput = document.getElementById('authorInput');
    if (authorInput) {
        authorInput.placeholder = i18n?.currentLanguage === 'hr'
            ? 'npr. Gradski metro'
            : 'e.g. Central metro';
    }
    const objectBrowserLink = document.getElementById('objectBrowserNavLink');
    if (objectBrowserLink && city.objectBrowser) {
        objectBrowserLink.hidden = false;
        objectBrowserLink.href = city.objectBrowser.path;
        objectBrowserLink.textContent = i18n?.currentLanguage === 'hr'
            ? 'Željeznički objekti'
            : 'Railway objects';
    }
    const terrainDatum = document.querySelector('[data-terrain-datum]');
    if (terrainDatum) {
        terrainDatum.textContent = city.providerLabels?.terrainDatum
            || (i18n?.currentLanguage === 'hr' ? 'Izvor terena' : 'Terrain source');
    }

    const heading = page === 'leaderboard'
        ? document.querySelector('.page-header h1')
        : document.querySelector('.sidebar-header h1');
    if (heading) {
        heading.textContent = page === 'leaderboard'
            ? `${cityName} — ${i18n?.currentLanguage === 'hr' ? 'ljestvica projekata' : 'Project leaderboard'}`
            : `${cityName} ${i18n?.currentLanguage === 'hr' ? 'planer' : 'planner'}`;
    }

    const feedback = document.getElementById('plannerFeedback');
    if (feedback) {
        feedback.textContent = i18n?.currentLanguage === 'hr' ? 'Prijavi grešku' : 'Report an issue';
        if (branding.feedback?.cabForm && new URLSearchParams(location.search).has('cab')) {
            feedback.href = branding.feedback.cabForm;
        }
    }

    const infoContent = document.querySelector('#infoModal .info-modal-content');
    const attributionSection = window.__transitProviderAttribution?.section(
        city.attributions,
        i18n?.currentLanguage === 'hr' ? 'Izvori i licence' : 'Sources and licences',
    );
    if (infoContent && attributionSection && !infoContent.querySelector('[data-provider-attributions]')) {
        infoContent.insertAdjacentHTML('beforeend', attributionSection);
    }
})();
