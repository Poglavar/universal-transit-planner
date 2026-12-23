(() => {
  'use strict';
  const id = name => document.getElementById(name);
  const root = id('controls');
  const q = sel => root.querySelector(sel);
  const row = name => id(name).closest('label');
  const text = (el, value) => { if (el.textContent !== value) el.textContent = value; };
  const make = (tag, cls, html='') => {
    const node = document.createElement(tag);
    node.className = cls;
    node.innerHTML = html;
    return node;
  };
  const icon = path => '<svg fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="'+path+'"/></svg>';
  const svg = {
    volume:'M11 5 6 9H3v6h3l5 4ZM15 9q3 3 0 6M18 5q7 7 0 14',
    mute:'M11 5 6 9H3v6h3l5 4ZM16 10l5 5m0-5-5 5',
    layers:'m2 8 10-5 10 5-10 5ZM2 12l10 5 10-5M2 16l10 5 10-5',
    simulation:'M8 5a1 1 0 0 1 1.5-.9l11 7a1 1 0 0 1 0 1.8l-11 7A1 1 0 0 1 8 19Z',
    pause:'M7 5h3.5v14H7ZM13.5 5H17v14h-3.5Z',
    doseg:'M12 21a9 9 0 1 1 9-9 9 9 0 0 1-9 9ZM12 17a5 5 0 1 1 5-5 5 5 0 0 1-5 5ZM12 11v2m-1-1h2',
    minus:'M5 12h14', plus:'M5 12h14M12 5v14',
    train:'M6 17h12a2 2 0 0 0 2-2V6a3 3 0 0 0-3-3H7a3 3 0 0 0-3 3v9a2 2 0 0 0 2 2ZM4 10h16M8 14h.1M16 14h.1M8 17l-3 4m11-4 3 4M12 3v7',
    symbols:'M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10Zm0-8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
    down:'m6 9 6 6 6-6',
    gear:'M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z M10.68 5.23L10.85 2.67L13.15 2.67L13.32 5.23L15.86 6.28L17.79 4.59L19.41 6.21L17.72 8.14L18.77 10.68L21.33 10.85L21.33 13.15L18.77 13.32L17.72 15.86L19.41 17.79L17.79 19.41L15.86 17.72L13.32 18.77L13.15 21.33L10.85 21.33L10.68 18.77L8.14 17.72L6.21 19.41L4.59 17.79L6.28 15.86L5.23 13.32L2.67 13.15L2.67 10.85L5.23 10.68L6.28 8.14L4.59 6.21L6.21 4.59L8.14 6.28Z',
  };
  if(UI_LANGUAGE==='en') q('.share-popup-help').textContent='Capture the current map view for sharing in messages and on forums.';
  const lang = q('.language-switch');
  const top = q('.nav-row');
  const sound = make('button','b-sound');
  sound.id='togglePlannerSound';
  sound.type='button';
  function paintSound() {
    sound.innerHTML = icon(window.plannerMuted ? svg.mute : svg.volume);
    sound.setAttribute('aria-pressed',String(!window.plannerMuted));
    sound.setAttribute('aria-label',ui('Arrival sounds','Zvuk dolaska vozila'));
    sound.title=window.plannerMuted ? ui('Enable arrival sounds','Uključi zvuk dolaska vozila') : ui('Mute arrival sounds','Isključi zvuk dolaska vozila');
  }
  try { window.plannerMuted = localStorage.getItem('transit-muted') === '1'; }
  catch { window.plannerMuted = false; }
  paintSound();
  sound.onclick=()=>{
    window.plannerMuted = !window.plannerMuted;
    try { localStorage.setItem('transit-muted', window.plannerMuted ? '1' : '0'); }
    catch { /* The preference still applies for this session. */ }
    paintSound();
    sync();
  };
  const head = q('.sidebar-header');
  const nav = q('.sidebar-action-row');
  const helpBtn = id('openInfoModal');
  const logBtn = id('openGameLog');
  const chain = id('openChainage');
  const leaderboardLink = id('leaderboardNavLink');

  const designBtn = make('button', 'b-mode-tab', ui('Design', 'Projektiraj'));
  designBtn.id = 'tabDesign';
  designBtn.type = 'button';
  designBtn.setAttribute('aria-pressed', 'true');

  const fundBtn = make('button', 'b-mode-tab', ui('Fund', 'Financije'));
  fundBtn.id = 'tabFund';
  fundBtn.type = 'button';
  fundBtn.setAttribute('aria-pressed', 'false');
  fundBtn.setAttribute('aria-controls', 'sidebarFundPanel');

  const settingsBtn = make('button', 'b-mode-tab b-settings-tab', icon(svg.gear));
  settingsBtn.id = 'openSettingsPanel';
  settingsBtn.type = 'button';
  settingsBtn.setAttribute('aria-pressed', 'false');
  settingsBtn.setAttribute('aria-controls', 'sidebarSettingsPanel');
  const settingsLabel = ui('Settings', 'Postavke');
  settingsBtn.setAttribute('aria-label', settingsLabel);
  settingsBtn.title = settingsLabel;

  // Three clearly separated top-level sidebar tabs: Design | Fund | ⚙
  nav.replaceChildren(designBtn, fundBtn, settingsBtn);
  lang.prepend(lang.querySelector('[data-language=hr]'));
  top.prepend(head, sound);

  const list = id('linesList');
  const projectBox = id('projectSummary');
  const title = projectBox.querySelector('h3');
  const projectNumber = make('span','b-project-number');
  const label = id('projectNameLabel');
  const ancestor = id('ancestorLink');
  const leaderboardRow = leaderboardLink ? make('div', 'b-leaderboard-row') : null;
  if (leaderboardLink && leaderboardRow) {
    leaderboardLink.className = 'b-project-leaderboard';
    leaderboardRow.append(leaderboardLink);
  }
  title.replaceChildren(projectNumber, label, ancestor);
  const main = make('div','b-scroll');
  const grid = q('.summary-grid');
  const metrics = make('div','b-metrics');
  for(const [key,caption] of [['sumLength',ui('Length','Duljina')],['sumStations',ui('Stations','Stanice')],['sumCost',ui('Total cost','Ukupna cijena')]]) {
    const num=id(key), lab=num.previousElementSibling;
    lab.textContent=caption;
    const metric=make('div','b-stat');
    metric.append(lab,num);
    metrics.append(metric);
  }
  projectBox.append(metrics);
  const projectCard=make('div','b-project');
  projectCard.append(title,list,projectBox);
  const settingsHead = make('div','b-groups');
  const groups = {};
  function group(key, name, open=false) {
    const details=make('details','b-group','<summary><span class="b-icon">'+icon(svg[key])+'</span><span class="b-label">'+name+'<small></small></span>'+icon(svg.down)+'</summary><div class="b-inside"></div>');
    details.id='group-'+key;
    details.open=open;
    const body = details.lastElementChild;
    groups[key]={details,body,sub:details.querySelector('small')};
    details.addEventListener('toggle',()=>{
      if (!details.open || root.classList.contains('collapsed')) return;
      const frame=main.getBoundingClientRect(), box=details.getBoundingClientRect();
      if(box.bottom>frame.bottom) main.scrollBy(0, Math.min(box.top-frame.top-8, box.bottom-frame.bottom+10));
    });
    settingsHead.append(details);
    return body;
  }
  const reach=group('doseg',ui('Catchment','Doseg'));
  const layers=group('layers',ui('Map layers','Slojevi karte'));
  const symbols=group('symbols',ui('Map symbols','Oznake na karti'));
  const simulation=group('simulation',ui('Simulation','Simulacija'),!mobileSidebarMedia.matches);
  const simSummaryIcon = groups.simulation.details.querySelector('summary .b-icon');
  const simToggle = make('button', 'b-icon b-sim-toggle', icon(svg.pause));
  simToggle.type = 'button';
  simToggle.id = 'toggleSimPlayPause';
  simSummaryIcon.replaceWith(simToggle);
  simToggle.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    id('toggleTimeFlow').click();
  });
  const railLabel=row('toggleReferenceRailProjects');
  const tramLabel=railLabel.cloneNode(true);
  tramLabel.htmlFor='toggleTramTracks';
  const tram=tramLabel.querySelector('input');
  tram.id='toggleTramTracks';
  tram.checked=false;
  tramLabel.querySelector('.compact-toggle-label').id='toggleTramTracksText';
  tramLabel.querySelector('.compact-toggle-label').textContent=ui('Tram tracks','Tramvajske pruge');
  tramLabel.dataset.requiresCapability='referenceTransit';
  tramLabel.title=ui('OpenStreetMap tram tracks','Tramvajske pruge iz OpenStreetMapa');
  railLabel.title=ui('Reference tracks for maps, 3D views and connections','Postojeće pruge na karti i u 3D prikazu, uključujući spojeve s projektom');
  const networks=make('div','b-networks','<strong>'+ui('Existing tracks','Postojeće pruge')+'</strong>');
  groups.doseg.details.hidden = !CAPABILITIES.routing;
  tramLabel.classList.toggle('capability-unavailable', !CAPABILITIES.referenceTransit);
  tramLabel.hidden = !CAPABILITIES.referenceTransit;
  tram.disabled = !CAPABILITIES.referenceTransit;
  networks.hidden = !CAPABILITIES.referenceTransit && !CAPABILITIES.referenceRail;
  const ref = id('toggleReferenceRailProjects');
  const heat = q('.heatmap-buttons');
  id('b-heat-mix').textContent=ui('Overlap','Preklapanje slojeva');
  const terrain= q('.compact-toggle-row');
  const viewer=id('openReliefViewer');
  layers.append(networks,tramLabel,railLabel,make('div','b-rule'),row('toggleStationDistances'),row('toggleDemandLabels'),terrain,heat);

  // "Map symbols" (Oznake na karti): track legend (moved from lower-left map corner),
  // station icon size picker, and 3 selectable vehicle styles.
  const mapEl = id('map');
  const STATION_SIZE_KEY = 'utp-station-icon-size-v1';
  const VEHICLE_STYLE_KEY = 'utp-vehicle-style-v1';
  const VALID_STATION_SIZES = ['sm', 'md', 'lg'];
  const VALID_VEHICLE_STYLES = ['classic', 'articulated', 'sleek'];

  let stationIconSize = 'md';
  let vehicleStyle = 'classic';
  try {
    const savedSize = localStorage.getItem(STATION_SIZE_KEY);
    if (VALID_STATION_SIZES.includes(savedSize)) stationIconSize = savedSize;
    const savedVehicle = localStorage.getItem(VEHICLE_STYLE_KEY);
    if (VALID_VEHICLE_STYLES.includes(savedVehicle)) vehicleStyle = savedVehicle;
  } catch { /* defaults apply */ }

  const trackLegendEl = id('trackLevelLegend');
  if (trackLegendEl) {
    trackLegendEl.classList.add('is-sidebar-legend');
    const legendToggle = trackLegendEl.querySelector('.track-level-legend-toggle');
    if (legendToggle) legendToggle.hidden = true;
    const legendKey = id('trackLevelKey');
    if (legendKey) legendKey.hidden = false;
    symbols.append(trackLegendEl);
  }

  const stationSizeBlock = make('div', 'b-symbols-block');
  stationSizeBlock.innerHTML = `<span class="b-symbols-label">${ui('Station icon size', 'Veličina oznaka stanica')}</span>
    <div class="b-symbols-segmented" role="group" aria-label="${ui('Station icon size', 'Veličina oznaka stanica')}">
      <button type="button" data-station-size="sm">${ui('Small', 'Malo')}</button>
      <button type="button" data-station-size="md">${ui('Medium', 'Srednje')}</button>
      <button type="button" data-station-size="lg">${ui('Large', 'Veliko')}</button>
    </div>`;

  const vehicleStyleBlock = make('div', 'b-symbols-block');
  vehicleStyleBlock.innerHTML = `<span class="b-symbols-label">${ui('Vehicle style', 'Tip vozila')}</span>
    <div class="b-symbols-segmented b-vehicle-segmented" role="group" aria-label="${ui('Vehicle style', 'Tip vozila')}">
      <button type="button" data-vehicle-style="classic"><span class="b-car-preview is-classic" aria-hidden="true"></span><span>${ui('Classic', 'Klasični')}</span></button>
      <button type="button" data-vehicle-style="articulated"><span class="b-car-preview is-articulated" aria-hidden="true"></span><span>${ui('Articulated', 'Zglobni')}</span></button>
      <button type="button" data-vehicle-style="sleek"><span class="b-car-preview is-sleek" aria-hidden="true"></span><span>${ui('Express', 'Brzi')}</span></button>
    </div>`;

  function applyMapSymbolPrefs() {
    if (mapEl) {
      mapEl.dataset.stationSize = stationIconSize;
      mapEl.dataset.vehicleStyle = vehicleStyle;
    }
    for (const btn of stationSizeBlock.querySelectorAll('[data-station-size]')) {
      btn.setAttribute('aria-pressed', String(btn.dataset.stationSize === stationIconSize));
    }
    for (const btn of vehicleStyleBlock.querySelectorAll('[data-vehicle-style]')) {
      btn.setAttribute('aria-pressed', String(btn.dataset.vehicleStyle === vehicleStyle));
    }
  }

  stationSizeBlock.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-station-size]');
    if (!btn || !VALID_STATION_SIZES.includes(btn.dataset.stationSize)) return;
    stationIconSize = btn.dataset.stationSize;
    try { localStorage.setItem(STATION_SIZE_KEY, stationIconSize); } catch { /* session only */ }
    applyMapSymbolPrefs();
    sync();
  });

  vehicleStyleBlock.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-vehicle-style]');
    if (!btn || !VALID_VEHICLE_STYLES.includes(btn.dataset.vehicleStyle)) return;
    vehicleStyle = btn.dataset.vehicleStyle;
    try { localStorage.setItem(VEHICLE_STYLE_KEY, vehicleStyle); } catch { /* session only */ }
    applyMapSymbolPrefs();
    sync();
  });

  symbols.append(make('div', 'b-rule'), stationSizeBlock, vehicleStyleBlock);
  applyMapSymbolPrefs();
  const time = row('toggleTimeFlow');
  const timeInput = id('toggleTimeFlow');
  const timeLabelText = time.querySelector('.compact-toggle-label');
  if (timeLabelText) timeLabelText.textContent = ui('Simulation', 'Simulacija');
  const speed = make('div','b-speed','<span>'+ui('Speed','Brzina')+'</span><div><button type="button">'+icon(svg.minus)+'</button><output></output><button type="button">'+icon(svg.plus)+'</button></div>');
  const [down,up]=speed.querySelectorAll('button');
  down.id='decreaseSimSpeed';up.id='increaseSimSpeed';
  down.setAttribute('aria-label',ui('Slow down','Uspori'));
  up.setAttribute('aria-label',ui('Speed up','Ubrzaj'));
  down.onclick=()=>window.simClock.speedDown();
  up.onclick=()=>window.simClock.speedUp();
  const expl=make('p','b-explain');
  expl.textContent=ui('Starting a simulation shows its tracks and stops. Tracks stay visible when you stop it.','Simulacija uključuje prikaz pruga i stajališta. Kad je isključite, pruge ostaju vidljive.');
  expl.hidden = networks.hidden;
  timeInput.addEventListener('change', () => {
    const active = timeInput.checked;
    window.cityFinance?.setSimulationActive(active);
    if (active) {
      setStatusMessage(ui(
        'Simulation started — vehicles, earnings, operating costs, and build budget are active.',
        'Simulacija pokrenuta — vozila, prihodi, operativni troškovi i proračun su aktivni.',
      ));
    } else {
      setStatusMessage(ui(
        'Simulation paused — unrestricted design mode.',
        'Simulacija pauzirana — slobodno projektiranje.',
      ));
    }
    sync();
  });
  simulation.append(time,speed,make('div','b-rule'),row('toggleTramStops'),row('toggleRailStations'),expl);
  const draw = id('lineControls');
  const catchment = id('catchmentControls');
  const pointStats=id('catchmentStats');
  const files = q('.project-files');
  const ugt=id('openUgt');
  const actionGrid=make('div','b-commands');
  actionGrid.id='projectActions';
  actionGrid.setAttribute('role','group');
  actionGrid.setAttribute('aria-label',ui('Project actions','Radnje na projektu'));
  const objects=make('button','sidebar-secondary-btn',ui('Structures','Objekti'));
  objects.id='openSidebarStructures';
  objects.type='button';
  objects.setAttribute('aria-controls','civilObjectsPanel');
  objects.setAttribute('aria-expanded',String(isCivilObjectsPanelOpen()));
  objects.title=ui('Open structures and the elevation editor','Otvori objekte na mreži i uređivač visina');
  objects.onclick=openSidebarStructures;
  // The work bar can wrap after the profile opens or the phone rotates.
  new ResizeObserver(()=>{
    if (mobileSidebarMedia.matches && isCivilObjectsPanelOpen()) syncViewportChrome();
  }).observe(id('elevationDock'));
  files.prepend(viewer, ugt);
  files.append(chain, objects);
  actionGrid.append(files);
  settingsHead.append(actionGrid);

  const parcelRows = make('div','b-network-parcels');
  parcelRows.id='networkParcels';
  parcelRows.setAttribute('aria-live','polite');
  const notice = make('p','b-reach-note');
  const measures = make('div','b-reach-measures');
  const subset=ui('Of these, near 2+ stations','Od toga uz 2 ili više stanica');
  const metricsText = [
    ['sumPopulation',ui('Residents','Stanovnika')],
    ['sumMultiPopulation',subset],
    ['sumJobs',ui('Estimated jobs','Radnih mjesta (procjena)')],
    ['sumMultiJobs',subset],
    ['sumCostPerPerson',ui('Cost per resident','Cijena po stanovniku')],
    ['sumCostPerJob',ui('Cost per job','Cijena po radnom mjestu')],
  ];
  for (const [key,labelText] of metricsText) {
    const value = grid.querySelector("#"+key), caption = value.previousElementSibling;
    caption.textContent=labelText;
    if(key.includes('Multi')) {
      caption.classList.add('b-subset');
      value.classList.add('b-subset');
    }
  }
  measures.append(grid,parcelRows);
  reach.append(catchment,notice,measures);
  const reachGroup=groups.doseg;
  const reachSummarySpinner = make('span', 'ui-spinner ui-spinner--sm b-reach-spinner b-reach-summary-spinner');
  reachSummarySpinner.setAttribute('aria-hidden', 'true');
  reachSummarySpinner.hidden = true;
  const reachSubRow = make('span', 'b-reach-sub-row');
  reachGroup.sub.replaceWith(reachSubRow);
  reachSubRow.append(reachSummarySpinner, reachGroup.sub);
  const walkLabel=catchment.querySelector('#walkTimeLabel');
  walkLabel.textContent=ui('Walking time','Vrijeme hodanja');
  const selector=catchment.querySelector('.walk-time-options');
  const walkSlider=make('input','b-walk-range');
  walkSlider.type='range';
  walkSlider.id='walkMinutes';
  walkSlider.min='0';
  walkSlider.max='20';
  walkSlider.step='5';
  walkSlider.setAttribute('aria-labelledby','walkTimeLabel');
  const choices=[...selector.querySelectorAll('input')];
  // The range uses the same discrete values and change handler as station controls.
  // Keep the five original labels clickable, with one accessible keyboard stop.
  selector.setAttribute('aria-hidden','true');
  choices.forEach(input=>input.tabIndex=-1);
  selector.before(walkSlider);
  const walkValue=make('output','b-walk-value');
  walkValue.htmlFor='walkMinutes';
  walkLabel.after(walkValue);
  const walkText=v=>Number(v)>0?v+' min':ui('Off','Isključeno');
  function showMinutes(value) {
    walkSlider.value=String(value);
    walkSlider.setAttribute('aria-valuetext', walkText(value));
    text(walkValue,walkText(value));
    choices.forEach(input=>input.parentElement.classList.toggle('b-selected',input.value===String(value)));
    walkSlider.style.setProperty('--b-progress', Number(value)*5+'%');
  }
  walkSlider.addEventListener('input',()=>showMinutes(walkSlider.value));
  walkSlider.addEventListener('change',()=>{
    const choice=choices.find(input=>input.value===walkSlider.value);
    if(choice && !choice.checked) choice.click();
  });

  let networkMode='count';
  const networkInspector = stationParcels && window.__stationParcels.createInspector({
    request: (polygon,signal)=>fetchJson(apiEndpoint('/transit/project-parcels'),{polygon},{signal}),
    update: ()=>{ renderReach(); if(!infoModal.classList.contains('hidden')) updateParcelHelp(); },
    delay:260,
  });
  let parcelBoundary=null;
  window.networkParcelData=()=>networkInspector?.read(parcelBoundary);
  let displayedWalkTime;
  function renderReach() {
    const mins=getCurrentWalkMinutes();
    const busy=typeof window.isCatchmentRecalculating==='function' && window.isCatchmentRecalculating();
    const active=!!mins && project.stations.length>0;
    const ready=active && lastCoverage?.minutes===mins && !lastCoverage.empty;
    const available=ready && lastCoverage.complete;
    if (displayedWalkTime!==mins) {
      displayedWalkTime=mins;
      showMinutes(mins);
    }
    const pendingMeasures = busy || (active && !ready);
    reachGroup.details.classList.toggle('is-recalculating', pendingMeasures);
    reachGroup.details.setAttribute('aria-busy', String(pendingMeasures));
    reachSummarySpinner.hidden = !pendingMeasures;
    walkSlider.disabled = busy;
    choices.forEach(input => { input.disabled = busy; });
    catchment.classList.toggle('is-disabled', busy);
    const open=reachGroup.details.open && !root.classList.contains('collapsed');
    const included=ready && Number.isFinite(lastCoverage.uniquePopulation);
    const population=included ? formatNumber(lastCoverage.uniquePopulation)+' '+ui('residents','stan.') : '';
    const jobs=ready && Number.isFinite(lastCoverage.uniqueJobs) ? formatNumber(lastCoverage.uniqueJobs)+' '+ui('jobs','rad. mj.') : '';
    const overview=!mins ? ui('Walking off','Hodanje isključeno') : join([walkText(mins),population,jobs]);
    text(reachGroup.sub, pendingMeasures
      ? ui('Recalculating catchment', 'Računam doseg')
      : open && active && project.stations.length>1 ? ui('Overlaps are counted once','Preklapanja se broje samo jednom') : overview);
    if(!available) parcelBoundary=null;
    else if(open && networkInspector) {
      try { parcelBoundary=window.__networkReach.boundary(lastCoverage,turf); }
      catch { parcelBoundary=null; }
    }
    networkInspector?.select(open ? parcelBoundary : null);
    measures.hidden=!active;
    measures.classList.toggle('is-busy', pendingMeasures);
    measures.setAttribute('aria-busy', String(pendingMeasures));
    notice.hidden=active && (!ready || Number.isFinite(lastCoverage.uniquePopulation));
    text(notice,!mins ? ui('Set a walking time to see the catchment.','Odaberite vrijeme hodanja za prikaz dosega.')
      : !project.stations.length ? ui('Add a station to see the network catchment.','Dodajte stanicu za prikaz dosega mreže.')
      : available ? ui('Building statistics unavailable.','Podaci o stanovnicima i radnim mjestima nisu dostupni.')
      : ui('The full walking boundary is unavailable.','Nije dostupan doseg svih stanica.'));
    grid.hidden=!!(active && ready && !available);
    grid.classList.toggle('b-pending', pendingMeasures);
    parcelRows.hidden=!networkInspector || !active || !!(ready && !available);
    if(!open || parcelRows.hidden) return;
    const data=available ? networkInspector.read(parcelBoundary) : undefined;
    parcelRows.setAttribute('aria-busy',String(data===undefined));
    const markup=window.__stationParcels.markup(data,networkMode,ui,formatNumber);
    if (parcelRows.dataset.mode!==networkMode || parcelRows._markup!==markup) {
      window.__domPatch.patchChildren(parcelRows,markup);
      parcelRows._markup=markup;
      parcelRows.dataset.mode=networkMode;
    }
  }
  parcelRows.addEventListener('click',event=>{
    const button=event.target.closest('button[data-parcel-mode]');
    if (!button) return;
    const focused=button===document.activeElement;
    networkMode=button.dataset.parcelMode;
    renderReach();
    if(focused) parcelRows.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
  });
  reachGroup.details.addEventListener('toggle',renderReach);
  new MutationObserver(renderReach).observe(root,{attributes:true,attributeFilter:['class']});
  window.syncProjectReach=renderReach;
  let reachHighlightTimer = null;
  window.focusSidebarCatchmentSetting = () => {
    if (reachGroup.details.hidden) return;
    if (!sidebarOpen) setSidebarOpen(true);
    reachGroup.details.open = true;
    renderReach();
    catchment.scrollIntoView({ behavior: 'smooth', block: 'center' });
    catchment.classList.remove('b-setting-highlight');
    void catchment.offsetWidth;
    catchment.classList.add('b-setting-highlight');
    clearTimeout(reachHighlightTimer);
    reachHighlightTimer = setTimeout(() => catchment.classList.remove('b-setting-highlight'), 1600);
    walkSlider.focus({ preventScroll: true });
  };
  const footer = id('saveSection');
  const actions=footer.querySelector('.save-actions');
  actions.append(id('discardChanges'),id('shareProject'),id('saveProject'));
  const loadingCard = id('loading');
  if (leaderboardRow) main.append(leaderboardRow);
  main.append(loadingCard,projectCard,draw,pointStats,settingsHead);

  // Fund view inside the right sidebar (toggled by the Fund tab):
  // Tracked transport build budget, fare earnings, operating costs,
  // 20M EUR/yr city transfers, municipal loans, city parcel sales, and
  // tentative 1-year expropriations. Built once and updated in-place so live
  // simulation ticks never destroy hovered buttons.
  const fundPanel = make('div', 'b-fund-panel');
  fundPanel.id = 'sidebarFundPanel';
  fundPanel.hidden = true;
  fundPanel.innerHTML = `
    <section class="b-fund-card b-fund-infinite-card">
      <label class="compact-toggle" for="toggleInfiniteMoney">
        <span class="compact-toggle-switch">
          <input id="toggleInfiniteMoney" class="compact-toggle-input" type="checkbox" checked>
          <span class="compact-toggle-track" aria-hidden="true"></span>
        </span>
        <span class="compact-toggle-label">${ui('Infinite money', 'Neograničen proračun')}</span>
      </label>
      <p class="b-fund-note" data-fund-field="infiniteHint">${ui('Turn off to manage the tracked-transport build budget, loans, and land sales.', 'Isključite za upravljanje proračunom, kreditima i prodajom zemljišta.')}</p>
    </section>

    <section class="b-fund-card">
      <h4 class="b-settings-title" data-fund-field="date">—</h4>
      <div class="b-fund-calendar">
        <span id="fundYearLabel">${ui('A year in', 'Godina u')}</span>
        <div class="b-fund-speeds" role="group" aria-labelledby="fundYearLabel">
          ${window.gameCalendar.SPEEDS.map(({ secondsPerYear }, index) => `<button type="button" class="b-fund-btn" data-fund-speed="${index}">${secondsPerYear < 60 ? `${secondsPerYear} s` : `${secondsPerYear / 60} min`}</button>`).join('')}
        </div>
        <button type="button" class="b-fund-btn" data-fund-action="pause-calendar"></button>
      </div>
      <label class="compact-toggle" for="toggleGameVehicles">
        <span class="compact-toggle-switch">
          <input id="toggleGameVehicles" class="compact-toggle-input" type="checkbox" checked>
          <span class="compact-toggle-track" aria-hidden="true"></span>
        </span>
        <span class="compact-toggle-label">${ui('Show vehicles', 'Prikaži vozila')}</span>
      </label>
      <p class="b-fund-note" data-fund-field="vehiclesHint" hidden>${ui('Hidden while a year takes less than a minute. Earnings do not depend on them.', 'Skrivena dok godina traje kraće od minute. Prihodi ne ovise o njima.')}</p>
      <div class="b-fund-footer-actions">
        <button type="button" class="b-fund-btn" data-fund-action="advance-year">${ui('Skip a year', 'Preskoči godinu')}</button>
        <button type="button" class="b-fund-btn" data-fund-action="replay">${ui('Replay', 'Reprodukcija')}</button>
      </div>
    </section>

    <div class="b-fund-body" data-fund-body>
      <section class="b-fund-card">
        <div class="b-fund-hero">
          <div class="b-fund-hero-top">
            <h4 class="b-settings-title">${ui('Tracked transport build budget', 'Proračun za tračnički promet')}</h4>
          </div>
          <div class="b-fund-amount" id="fundCashBalance">—</div>
        </div>
        <div class="b-fund-rows">
          <div class="b-fund-row"><span>${ui('Fare earnings', 'Prihod od karata')}</span><strong data-fund-field="fare">+0 EUR</strong></div>
          <div class="b-fund-row"><span>${ui('Operating costs', 'Operativni troškovi')}</span><strong data-fund-field="opCost">0 EUR</strong></div>
          <div class="b-fund-row"><span>${ui('From the city budget', 'Iz gradskog proračuna')}</span><strong data-fund-field="transfers">+0 EUR</strong></div>
          <div class="b-fund-row"><span>${ui('City land sales', 'Prodaja gradskog zemljišta')}</span><strong data-fund-field="landSales">+0 EUR</strong></div>
          <div class="b-fund-row" data-fund-row="planCharges" hidden><span>${ui('Development charges', 'Komunalni doprinos')}</span><strong data-fund-field="planCharges">—</strong></div>
          <div class="b-fund-row" data-fund-row="planWorks" hidden><span>${ui('Streets and parks in plans', 'Ulice i parkovi u planovima')}</span><strong data-fund-field="planWorks">—</strong></div>
          <div class="b-fund-row" data-fund-row="planPurchases" hidden><span>${ui('Property bought for them', 'Otkup nekretnina za njih')}</span><strong data-fund-field="planPurchases">—</strong></div>
          <div class="b-fund-row" data-fund-row="borrowed" hidden><span>${ui('Loans taken', 'Podignuti krediti')}</span><strong data-fund-field="borrowed">—</strong></div>
          <div class="b-fund-row" data-fund-row="debtPaid" hidden><span>${ui('Loan payments', 'Otplata kredita')}</span><strong data-fund-field="debtPaid">—</strong></div>
          <div class="b-fund-row" data-fund-row="expropSpend" hidden><span>${ui('Expropriations', 'Izvlaštenja')}</span><strong data-fund-field="expropSpend">—</strong></div>
          <div class="b-fund-row" data-fund-row="buildSpend" hidden><span>${ui('Construction and trains', 'Gradnja i vlakovi')}</span><strong data-fund-field="buildSpend">—</strong></div>
        </div>
        <h4 class="b-settings-title">${ui('Per year, as built now', 'Godišnje, prema sadašnjoj mreži')}</h4>
        <div class="b-fund-rows">
          <div class="b-fund-row"><span>${ui('Fares', 'Karte')}</span><strong data-fund-field="fareRate">—</strong></div>
          <div class="b-fund-row"><span>${ui('Operating costs', 'Operativni troškovi')}</span><strong data-fund-field="opRate">—</strong></div>
          <div class="b-fund-row is-total"><span>${ui('Lines earn', 'Linije zarađuju')}</span><strong data-fund-field="lineResult">—</strong></div>
          <div class="b-fund-row" data-fund-row="debtService" hidden><span>${ui('Loan payments', 'Otplata kredita')}</span><strong data-fund-field="debtService">—</strong></div>
        </div>
        <p class="b-fund-note" data-fund-field="ranked" role="status"></p>
        <p class="b-fund-scope-note" data-fund-field="scope"></p>
      </section>

    </div>

    <section class="b-fund-card" id="fundPlanCard" hidden>
      <h4 class="b-settings-title">${ui('Neighbourhood plans (UGT)', 'Planovi naselja (UGT)')}</h4>
      <form class="b-fund-plan-form" data-plan-form>
        <p class="b-fund-note">${ui('Add a published UGT plan. Its buildings rise as the years pass, and their residents and jobs join your stations.', 'Dodajte objavljeni UGT plan. Zgrade se grade kako prolaze godine, a njihovi stanovnici i radna mjesta dolaze na vaše stanice.')}</p>
        <input type="text" name="plan" aria-label="${ui('Plan link', 'Poveznica plana')}" placeholder="urbangametheory.xyz/plans/…" autocomplete="off" required>
        <button type="submit" class="b-fund-btn is-primary">${ui('Add plan', 'Dodaj plan')}</button>
      </form>
    </section>
    <template id="fundPlanTemplate">
      <section class="b-fund-card b-fund-plan">
        <p class="b-fund-plan-title"><a data-plan-field="title" target="_blank" rel="noopener"></a></p>
        <p class="b-fund-note" data-plan-field="message" role="status"></p>
        <div class="b-fund-rows" data-plan-part="progress">
          <div class="b-fund-row"><span>${ui('Buildings finished', 'Dovršene zgrade')}</span><strong data-plan-field="buildings"></strong></div>
          <div class="b-fund-row"><span>${ui('Under construction', 'U gradnji')}</span><strong data-plan-field="construction"></strong></div>
          <div class="b-fund-row"><span>${ui('Residents', 'Stanovnici')}</span><strong data-plan-field="people"></strong></div>
          <div class="b-fund-row"><span>${ui('Jobs', 'Radna mjesta')}</span><strong data-plan-field="jobs"></strong></div>
          <div class="b-fund-row is-total"><span>${ui('Reached by your stations', 'U dosegu vaših stanica')}</span><strong data-plan-field="reached"></strong></div>
        </div>
        <div class="b-fund-rows" data-plan-part="land">
          <div class="b-fund-row"><span>${ui('City land in the plan', 'Gradsko zemljište u planu')}</span><strong data-plan-field="land"></strong></div>
          <div class="b-fund-row"><span>${ui('Worth today', 'Vrijednost danas')}</span><strong data-plan-field="landToday"></strong></div>
          <div class="b-fund-row"><span>${ui('Worth with the plan', 'Vrijednost uz plan')}</span><strong data-plan-field="landPlan"></strong></div>
          <div class="b-fund-row"><span>${ui('Sold', 'Prodano')}</span><strong data-plan-field="landSold"></strong></div>
        </div>
        <div class="b-fund-rows" data-plan-part="works">
          <div class="b-fund-row"><span>${ui('Streets and parks', 'Ulice i parkovi')}</span><strong data-plan-field="works"></strong></div>
        </div>
        <div class="b-fund-rows" data-plan-part="purchase">
          <div class="b-fund-row"><span>${ui('Property bought', 'Otkup nekretnina')}</span><strong data-plan-field="purchase"></strong></div>
        </div>
        <p class="b-fund-note" data-plan-part="estimated">${ui('Some of this land has no assessed price; nearby prices stand in for it.', 'Dio zemljišta nema procijenjenu cijenu pa se računa prema okolnim cijenama.')}</p>
        <div class="b-fund-plan-sale" data-plan-part="sale">
          <button type="button" class="b-fund-btn is-primary" data-plan-action="sell"></button>
          <p class="b-fund-note">${ui('Building on a city plot starts once it is sold. Click a plot on the map to sell it alone. Other owners build by themselves.', 'Gradnja na gradskoj parceli počinje nakon prodaje. Pojedinu parcelu prodajte klikom na karti. Drugi vlasnici grade sami.')}</p>
        </div>
        <div class="b-fund-footer-actions b-fund-plan-actions">
          <button type="button" class="b-fund-btn" data-plan-action="show">${ui('Show on map', 'Prikaži na karti')}</button>
          <button type="button" class="b-fund-btn" data-plan-action="remove">${ui('Remove plan', 'Ukloni plan')}</button>
        </div>
      </section>
    </template>
    <div class="b-fund-plans" data-plan-list></div>

    <div class="b-fund-body" data-fund-more>
      <section class="b-fund-card">
        <h4 class="b-settings-title" data-fund-field="loanTitle"></h4>
        <div class="b-fund-btn-grid">
          <button type="button" class="b-fund-btn" data-fund-loan="10000000">+10 mil. €</button>
          <button type="button" class="b-fund-btn" data-fund-loan="25000000">+25 mil. €</button>
          <button type="button" class="b-fund-btn" data-fund-loan="50000000">+50 mil. €</button>
        </div>
        <button type="button" class="b-fund-btn" data-fund-action="repay-loan" hidden>${ui('Repay up to €10M', 'Otplati do 10 mil. €')}</button>
        <p class="b-fund-note" data-fund-field="borrowRoom">—</p>
      </section>

      <section class="b-fund-card">
        <h4 class="b-settings-title">${ui('Land sales & expropriations', 'Zemljište i izvlaštenja')}</h4>
        <p class="b-fund-note">${ui('Click any parcel on the map to inspect its market value. City-owned non-road parcels can be sold; private parcels can start a ~1-year expropriation.', 'Kliknite bilo koju česticu na karti za tržišnu vrijednost. Gradsko zemljište može se prodati, a na privatnom pokrenuti izvlaštenje (~1 god.).')}</p>
        <button type="button" class="b-fund-btn" data-fund-action="toggle-public-land">${ui('Show public land layer', 'Prikaži javno zemljište')}</button>
        <div class="b-fund-list" data-fund-list="sold"></div>
        <h4 class="b-settings-title" data-fund-section="exprop-title" hidden>${ui('Expropriations (~1 yr)', 'Izvlaštenja (~1 god.)')}</h4>
        <div class="b-fund-list" data-fund-list="exprop" hidden></div>
      </section>

      <details class="b-fund-card b-fund-params">
        <summary class="b-settings-title">${ui('Prices and rules', 'Cijene i pravila')}</summary>
        <p class="b-fund-note">${ui('A change applies from now on; what is already paid stays as it was. Only games played at the standard settings are ranked.', 'Promjena vrijedi od sada; plaćeno ostaje kako je bilo. Na ljestvicu ulaze samo igre odigrane na standardnim postavkama.')}</p>
        ${window.__gameParams.GROUPS.map(group => `<fieldset class="b-fund-param-group">
          <legend>${{ budget: ui('Budget', 'Proračun'), lines: ui('Lines', 'Linije'), land: ui('Land and buildings', 'Zemljište i zgrade') }[group]}</legend>
          ${window.__gameParams.LIST.filter(param => param.group === group).map(param => `<label class="b-fund-param">
            <span>${ui(param.en, param.hr)}</span><output data-param-value="${param.key}"></output>
            <input type="range" data-param="${param.key}" min="${param.min}" max="${param.max}" step="${param.step}">
          </label>`).join('')}
        </fieldset>`).join('')}
        <button type="button" class="b-fund-btn" data-fund-action="standard-params">${ui('Back to standard settings', 'Vrati standardne postavke')}</button>
      </details>

      <section class="b-fund-card">
        <div class="b-fund-footer-actions">
          <button type="button" class="b-fund-btn" data-fund-action="open-objects">${ui('Structures & costs', 'Objekti i cijene')}</button>
          <button type="button" class="b-fund-btn" data-fund-action="reset-budget">${ui('Reset budget', 'Resetiraj proračun')}</button>
        </div>
      </section>
    </div>
  `;

  const fundEls = {
    infiniteToggle: fundPanel.querySelector('#toggleInfiniteMoney'),
    infiniteHint: fundPanel.querySelector('[data-fund-field="infiniteHint"]'),
    bodies: [...fundPanel.querySelectorAll('.b-fund-body')],
    bodyButtons: [...fundPanel.querySelectorAll('.b-fund-body button')],
    cash: fundPanel.querySelector('#fundCashBalance'),
    date: fundPanel.querySelector('[data-fund-field="date"]'),
    fare: fundPanel.querySelector('[data-fund-field="fare"]'),
    opCost: fundPanel.querySelector('[data-fund-field="opCost"]'),
    fareRate: fundPanel.querySelector('[data-fund-field="fareRate"]'),
    opRate: fundPanel.querySelector('[data-fund-field="opRate"]'),
    transfers: fundPanel.querySelector('[data-fund-field="transfers"]'),
    landSales: fundPanel.querySelector('[data-fund-field="landSales"]'),
    lineResult: fundPanel.querySelector('[data-fund-field="lineResult"]'),
    debtServiceRow: fundPanel.querySelector('[data-fund-row="debtService"]'),
    debtService: fundPanel.querySelector('[data-fund-field="debtService"]'),
    borrowRoom: fundPanel.querySelector('[data-fund-field="borrowRoom"]'),
    loanBtns: [...fundPanel.querySelectorAll('[data-fund-loan]')],
    repayBtn: fundPanel.querySelector('[data-fund-action="repay-loan"]'),
    publicLandBtn: fundPanel.querySelector('[data-fund-action="toggle-public-land"]'),
    soldList: fundPanel.querySelector('[data-fund-list="sold"]'),
    expropTitle: fundPanel.querySelector('[data-fund-section="exprop-title"]'),
    expropList: fundPanel.querySelector('[data-fund-list="exprop"]'),
  };
  let lastSoldMarkup = null;
  let lastExpropStructureKey = null;

  fundEls.infiniteToggle.addEventListener('change', () => {
    const infinite = fundEls.infiniteToggle.checked;
    setInfiniteMoney(infinite);
    const pubToggle = id('togglePublicLand');
    if (!infinite && activeSidebarMode === 'fund') {
      if (pubToggle && !pubToggle.checked && !pubToggle.disabled) {
        if (publicLandWasOnBeforeFund === null) publicLandWasOnBeforeFund = false;
        pubToggle.checked = true;
        pubToggle.dispatchEvent(new Event('change'));
      }
      setStatusMessage(ui(
        'Budget active — construction is constrained by available funds.',
        'Proračun aktivan — gradnja je ograničena raspoloživim sredstvima.',
      ));
    } else if (infinite) {
      window.clearFundParcelSelection?.();
      setStatusMessage(ui(
        'Infinite money enabled — construction is unrestricted.',
        'Neograničen proračun uključen — gradnja bez ograničenja.',
      ));
    }
    renderFundPanel();
  });

  const planCard = fundPanel.querySelector('#fundPlanCard');
  const planForm = planCard.querySelector('[data-plan-form]');
  const planList = fundPanel.querySelector('[data-plan-list]');
  const planTemplate = fundPanel.querySelector('#fundPlanTemplate');
  const planCards = new Map();
  planForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (await window.ugtPlanView.add(planForm.elements.plan.value)) planForm.reset();
  });
  planList.addEventListener('click', event => {
    const action = event.target.closest('[data-plan-action]')?.dataset.planAction;
    const cid = event.target.closest('[data-plan]')?.dataset.plan;
    if (action === 'show') window.ugtPlanView.show(cid);
    else if (action === 'sell') window.ugtPlanView.sellAll(cid);
    else if (action === 'remove') window.ugtPlanView.remove(cid);
  });

  function renderPlans() {
    planCard.hidden = !window.ugtPlanView.available();
    const plans = window.ugtPlanView.list();
    const present = new Set(plans.map(plan => plan.cid));
    for (const [cid, card] of planCards) {
      if (present.has(cid)) continue;
      card.remove();
      planCards.delete(cid);
    }
    for (const plan of plans) {
      if (!planCards.has(plan.cid)) {
        const card = planTemplate.content.firstElementChild.cloneNode(true);
        card.dataset.plan = plan.cid;
        planList.append(card);
        planCards.set(plan.cid, card);
      }
      renderPlan(planCards.get(plan.cid), plan);
    }
  }

  function renderPlan(card, plan) {
    const planField = name => card.querySelector(`[data-plan-field="${name}"]`);
    const { land, progress, reached, totals } = plan;
    const title = planField('title');
    text(title, plan.title || ui('UGT plan', 'UGT plan'));
    if (plan.href && title.href !== plan.href) title.href = plan.href;
    for (const [part, present] of Object.entries({ progress, land, works: plan.works, purchase: plan.purchase, sale: land?.unsold, estimated: plan.estimated })) {
      card.querySelector(`[data-plan-part="${part}"]`).hidden = !present;
    }
    card.querySelector('[data-plan-action="show"]').hidden = !progress;
    // Land sold with a plan is built by that plan, so the plan stays until the budget starts again.
    const remove = card.querySelector('[data-plan-action="remove"]');
    remove.disabled = Boolean(land?.sold);
    remove.title = land?.sold ? ui('Its land has been sold. Reset the budget to remove the plan.', 'Zemljište je prodano. Za uklanjanje plana resetirajte proračun.') : '';
    if (!progress) {
      text(planField('message'), plan.loading ? ui('Loading the plan…', 'Učitavanje plana…')
        : ui('The plan could not be loaded.', 'Plan nije učitan.'));
      return;
    }
    if (land) {
      text(planField('land'), ui(`${formatNumber(land.plots)} plots · ${formatNumber(land.areaM2)} m²`, `${formatNumber(land.plots)} parcela · ${formatNumber(land.areaM2)} m²`));
      text(planField('landToday'), formatCost(land.todayEur));
      text(planField('landPlan'), formatCost(land.planEur));
      text(planField('landSold'), `${formatNumber(land.sold)} / ${formatNumber(land.plots)} · ${formatCost(land.soldEur)}`);
      text(card.querySelector('[data-plan-action="sell"]'), ui(`Sell all ${formatNumber(land.unsold)} plots (+${formatCostShort(land.unsoldEur)})`, `Prodaj sve parcele: ${formatNumber(land.unsold)} (+${formatCostShort(land.unsoldEur)})`));
    }
    if (plan.works) text(planField('works'), `${formatCost(plan.works.paidEur)} / ${formatCost(plan.works.totalEur)}`);
    if (plan.purchase) text(planField('purchase'), `${formatCost(plan.purchase.paidEur)} / ${formatCost(plan.purchase.totalEur)}`);
    const years = Math.ceil(progress.yearsLeft);
    text(planField('message'), years > 0
      ? ui(`Built up over about ${years} more ${years === 1 ? 'year' : 'years'}.`, `Do kraja izgradnje još oko ${years} god.`)
      : land?.unsold ? ui('Waiting for the city to sell its plots.', 'Čeka se prodaja gradskih parcela.')
        : ui('The whole plan is built.', 'Cijeli je plan izgrađen.'));
    text(planField('buildings'), `${formatNumber(progress.standing)} / ${formatNumber(totals.buildings)}`);
    text(planField('construction'), formatNumber(progress.construction));
    text(planField('people'), `${formatNumber(progress.people)} / ${formatNumber(totals.people - (totals.clearedPeople || 0))}`);
    text(planField('jobs'), `${formatNumber(progress.jobs)} / ${formatNumber(totals.jobs - (totals.clearedJobs || 0))}`);
    text(planField('reached'), ui(`${formatNumber(reached.people)} residents · ${formatNumber(reached.jobs)} jobs`,
      `${formatNumber(reached.people)} stan. · ${formatNumber(reached.jobs)} r. mj.`));
  }

  // The settings of the game: a slider shows its value while it moves and applies it when let go.
  const paramText = (key, value) => {
    const { unit, plus } = window.__gameParams.LIST.find(param => param.key === key);
    if (unit === 'factor') return `${value} %`;
    if (unit === 'percent') return `${plus ? '+' : ''}${I18N.formatDecimal(value, Number.isInteger(value) ? 0 : 1)} %`;
    if (unit === 'years') return ui(`${value} years`, `${value} god.`);
    if (unit === 'eurM3') return `${value} EUR/m³`;
    return value < 1000 ? `${I18N.formatDecimal(value, 2)} EUR` : formatCost(value);
  };
  const paramInputs = [...fundPanel.querySelectorAll('[data-param]')];
  const showParam = (key, value) => {
    const output = fundPanel.querySelector(`[data-param-value="${key}"]`);
    text(output, paramText(key, value));
    output.classList.toggle('is-changed', value !== window.__gameParams.valueOf(null, key));
  };
  let draggedParam = null;
  for (const input of paramInputs) {
    input.addEventListener('input', () => {
      draggedParam = input.dataset.param;
      showParam(draggedParam, Number(input.value));
    });
    input.addEventListener('change', () => {
      draggedParam = null;
      setGameParam(input.dataset.param, Number(input.value));
      renderFundPanel();
    });
  }
  function renderParams(started) {
    for (const input of paramInputs) {
      const { param: key } = input.dataset;
      if (key === draggedParam) continue;
      const value = gameParam(key);
      if (Number(input.value) !== value) input.value = String(value);
      showParam(key, value);
      if (key === 'openingEur') input.disabled = started;
    }
  }

  fundPanel.querySelector('#toggleGameVehicles').addEventListener('change', event => window.gameCalendar.setVehiclesWanted(event.target.checked));
  const speedButtons = [...fundPanel.querySelectorAll('[data-fund-speed]')];
  function renderCalendar() {
    const { gameCalendar: calendar } = window;
    for (const button of speedButtons) button.setAttribute('aria-pressed', String(!calendar.paused() && Number(button.dataset.fundSpeed) === calendar.speed()));
    text(fundPanel.querySelector('[data-fund-action="pause-calendar"]'), calendar.paused() ? ui('Resume', 'Nastavi') : ui('Pause', 'Pauziraj'));
    const vehicles = fundPanel.querySelector('#toggleGameVehicles');
    vehicles.disabled = !calendar.vehiclesFit() && !calendar.paused();
    vehicles.checked = calendar.vehiclesShown();
    fundPanel.querySelector('[data-fund-field="vehiclesHint"]').hidden = !vehicles.disabled;
  }

  function renderFundPanel() {
    renderPlans();
    renderCalendar();
    const ctrl = window.cityFinance;
    if (!ctrl) return;
    const st = ctrl.getState();
    renderParams(st.started);
    const infinite = Boolean(st.infiniteMoney);
    const fmt = (eur) => typeof formatCost === 'function' ? formatCost(eur) : `${Math.round(eur)} EUR`;
    const annualOpCost = getNetworkAnnualOperatingCostEur();
    const publicLandChecked = Boolean(id('togglePublicLand')?.checked);

    fundEls.infiniteToggle.checked = infinite;
    fundEls.infiniteHint.hidden = !infinite;
    for (const part of fundEls.bodies) {
      part.classList.toggle('is-disabled', infinite);
      part.setAttribute('aria-disabled', String(infinite));
    }

    text(fundEls.cash, fmt(st.cashEur));
    text(fundEls.date, ui(`Year ${st.currentYear}, day ${st.dayOfYear}`, `${st.currentYear}. godina, ${st.dayOfYear}. dan`));
    text(fundEls.fare, `+${fmt(st.simEarningsEur)}`);
    text(fundEls.opCost, st.operatingCostsEur >= 1 ? `−${fmt(st.operatingCostsEur)}` : fmt(0));
    const annualFare = getNetworkAnnualFareEur();
    const signed = eur => (Math.round(eur) === 0 ? fmt(0) : `${eur < 0 ? '−' : '+'}${fmt(Math.abs(eur))}`);
    text(fundEls.fareRate, signed(annualFare));
    text(fundEls.opRate, signed(-annualOpCost));
    text(fundEls.lineResult, signed(annualFare - annualOpCost));
    text(fundEls.transfers, `+${fmt(st.cityTransfersEur)}`);
    text(fundEls.landSales, `+${fmt(st.landSalesEur)}`);
    fundEls.debtServiceRow.hidden = !(st.annualDebtServiceEur > 0);
    if (st.annualDebtServiceEur > 0) text(fundEls.debtService, `−${fmt(st.annualDebtServiceEur)}`);
    // With the rows above, these add up to the balance.
    for (const [name, eur] of [
      ['planCharges', st.planChargesEur], ['planWorks', -st.planWorksEur], ['planPurchases', -st.planPurchasesEur], ['borrowed', st.borrowedEur], ['debtPaid', -st.debtServicePaidEur],
      ['expropSpend', -st.expropriationSpendEur], ['buildSpend', -st.buildSpendEur],
    ]) {
      fundPanel.querySelector(`[data-fund-row="${name}"]`).hidden = !eur;
      text(fundPanel.querySelector(`[data-fund-field="${name}"]`), signed(eur));
    }

    for (const btn of fundEls.bodyButtons) {
      btn.disabled = infinite;
    }
    if (!infinite) {
      for (const btn of fundEls.loanBtns) {
        const amt = Number(btn.dataset.fundLoan);
        btn.disabled = st.remainingBorrowCapacityEur < amt;
      }
      fundEls.repayBtn.disabled = st.cashEur < 1;
    }
    fundEls.repayBtn.hidden = !(st.totalDebtEur > 0);
    text(fundPanel.querySelector('[data-fund-field="loanTitle"]'), ui(`Municipal loans (${paramText('loanRate', gameParam('loanRate'))} · ${paramText('loanYears', gameParam('loanYears'))})`,
      `Gradski krediti (${paramText('loanRate', gameParam('loanRate'))} · ${paramText('loanYears', gameParam('loanYears'))})`));
    const trainPrice = gauge => formatCost(window.__cityFinance.VEHICLE_PRICE_EUR[gauge] * gameFactor('trainCost'));
    text(fundPanel.querySelector('[data-fund-field="scope"]'), ui(`Applies to newly built lines and trains only; a train costs ${trainPrice('g1000')} (tram), ${trainPrice('g1435')} (railway) or ${trainPrice('monorail')} (monorail). The existing public transit operator’s budget is separate.`,
      `Odnosi se samo na novoizgrađene pruge i vozila; vozilo stoji ${trainPrice('g1000')} (tramvaj), ${trainPrice('g1435')} (željeznica) ili ${trainPrice('monorail')} (monorail). Proračun postojećeg javnog prijevoznika je odvojen.`));
    text(fundPanel.querySelector('[data-fund-field="ranked"]'), st.standard ? ''
      : ui('Not ranked: settings were changed or time passed without a budget. Reset the budget and settings to compete.',
        'Izvan ljestvice: postavke su mijenjane ili je vrijeme prolazilo bez proračuna. Za ljestvicu resetirajte proračun i postavke.'));
    fundPanel.querySelector('[data-fund-action="replay"]').disabled = st.simDaysElapsed < window.__cityFinance.DAYS_PER_MONTH;
    text(fundEls.borrowRoom, ui(`Owed: ${fmt(st.totalDebtEur)} · Borrowing room: ${fmt(st.remainingBorrowCapacityEur)}`, `Dug: ${fmt(st.totalDebtEur)} · Preostali kreditni prostor: ${fmt(st.remainingBorrowCapacityEur)}`));
    text(fundEls.publicLandBtn, publicLandChecked ? ui('Hide public land layer', 'Sakrij javno zemljište') : ui('Show public land layer', 'Prikaži javno zemljište'));

    const soldHtml = st.soldParcels.length > 0
      ? st.soldParcels.slice().reverse().map(p => (
        `<div class="b-fund-list-item"><div class="b-fund-list-top"><span>k.č. ${escapeHtml(p.parcelNumber || String(p.parcelId))}${p.district ? ` · ${escapeHtml(p.district)}` : ''}</span><strong>+${escapeHtml(fmt(p.marketValueEur))}</strong></div><span class="b-fund-meta">${formatNumber(Math.round(p.areaM2))} m²</span></div>`
      )).join('')
      : `<p class="b-fund-note">${ui('No city parcels sold yet.', 'Još nema prodanih gradskih čestica.')}</p>`;
    if (soldHtml !== lastSoldMarkup) {
      fundEls.soldList.innerHTML = soldHtml;
      lastSoldMarkup = soldHtml;
    }

    const hasExprop = st.expropriations.length > 0;
    fundEls.expropTitle.hidden = !hasExprop;
    fundEls.expropList.hidden = !hasExprop;
    if (hasExprop) {
      const ordered = st.expropriations.slice().reverse();
      const structureKey = ordered.map(ex => `${ex.parcelId}:${ex.status}`).join('|');
      if (structureKey !== lastExpropStructureKey) {
        fundEls.expropList.innerHTML = ordered.map(ex => {
          const isDone = ex.status === 'completed';
          return `<div class="b-fund-list-item b-fund-exprop-bar${isDone ? ' is-done' : ''}" data-exprop-id="${ex.parcelId}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${isDone ? 100 : 0}">
            <div class="b-fund-list-top"><span>k.č. ${escapeHtml(ex.parcelNumber || String(ex.parcelId))}${ex.district ? ` · ${escapeHtml(ex.district)}` : ''}</span><strong>−${escapeHtml(fmt(ex.costEur))}</strong></div>
            <div class="b-fund-exprop-meta"><span class="b-fund-meta">${formatNumber(Math.round(ex.areaM2 || 0))} m²</span><span class="b-fund-meta b-fund-exprop-status"></span></div>
          </div>`;
        }).join('');
        lastExpropStructureKey = structureKey;
      }
      for (const ex of ordered) {
        const barEl = fundEls.expropList.querySelector(`[data-exprop-id="${ex.parcelId}"]`);
        if (!barEl) continue;
        const isDone = ex.status === 'completed';
        const duration = Math.max(1, Number(ex.durationDays) || 365);
        const elapsed = Math.max(0, st.simDaysElapsed - ex.startedDay);
        const rawPct = isDone ? 100 : Math.min(99.9, (elapsed / duration) * 100);
        const displayPct = isDone ? 100 : Math.floor(rawPct);
        const remDays = Math.max(0, Math.ceil(ex.startedDay + duration - st.simDaysElapsed));
        const statusText = isDone
          ? ui('100% · Acquired by city', '100% · Izvlašteno')
          : ui(`${displayPct}% · ~${remDays} d left`, `${displayPct}% · ~${remDays} d preostalo`);
        barEl.style.setProperty('--exprop-progress', `${rawPct.toFixed(2)}%`);
        barEl.classList.toggle('is-started', !isDone && rawPct > 0);
        barEl.setAttribute('aria-valuenow', String(displayPct));
        const statusEl = barEl.querySelector('.b-fund-exprop-status');
        if (statusEl) text(statusEl, statusText);
      }
    } else if (lastExpropStructureKey !== '') {
      fundEls.expropList.innerHTML = '';
      lastExpropStructureKey = '';
    }
  }

  fundPanel.addEventListener('click', (event) => {
    const loanBtn = event.target.closest('[data-fund-loan]');
    if (loanBtn) {
      const amount = Number(loanBtn.dataset.fundLoan);
      const res = window.cityFinance?.takeLoan(amount);
      if (res?.ok) {
        if (typeof markProjectDirty === 'function') markProjectDirty();
        setStatusMessage(ui(`Borrowed ${formatCost(amount)} into the build budget.`, `Podignut kredit od ${formatCost(amount)}.`));
      } else {
        setStatusMessage(ui('Borrowing limit reached.', 'Dosegnut je limit zaduživanja.'), true);
      }
      renderFundPanel();
      return;
    }
    const speedBtn = event.target.closest('[data-fund-speed]');
    if (speedBtn) {
      window.gameCalendar.setSpeed(Number(speedBtn.dataset.fundSpeed));
      return;
    }
    const actionBtn = event.target.closest('[data-fund-action]');
    if (!actionBtn) return;
    const action = actionBtn.dataset.fundAction;
    if (action === 'advance-year') {
      advanceGame(window.__cityFinance.DAYS_PER_YEAR);
      markProjectDirty();
      renderFundPanel();
    } else if (action === 'pause-calendar') {
      window.gameCalendar.setPaused(!window.gameCalendar.paused());
    } else if (action === 'replay') {
      window.gameReplay.open();
    } else if (action === 'standard-params') {
      for (const { key, value } of window.__gameParams.LIST) if (key !== 'openingEur' || !window.cityFinance.getState().started) setGameParam(key, value);
      renderFundPanel();
    } else if (action === 'repay-loan') {
      const res = window.cityFinance?.repayLoan(10_000_000);
      if (res?.ok) {
        if (typeof markProjectDirty === 'function') markProjectDirty();
        setStatusMessage(ui(`Repaid ${formatCost(res.repaidEur)} of municipal debt.`, `Otplaćeno ${formatCost(res.repaidEur)} duga.`));
      }
      renderFundPanel();
    } else if (action === 'toggle-public-land') {
      const pubToggle = id('togglePublicLand');
      if (pubToggle) {
        pubToggle.checked = !pubToggle.checked;
        pubToggle.dispatchEvent(new Event('change'));
        renderFundPanel();
      }
    } else if (action === 'open-objects') {
      openSidebarStructures();
    } else if (action === 'reset-budget') {
      void resetBuildBudget();
    }
  });

  // Settings view inside the right sidebar (toggled by the ⚙ tab):
  // holds the prominent Report-an-issue CTA (moved out of the Help modal),
  // Activity log, Help & guide, Language (HR/EN), and Theme (Auto / Light / Dark).
  const settingsPanel = make('div', 'b-settings-panel');
  settingsPanel.id = 'sidebarSettingsPanel';
  settingsPanel.hidden = true;

  const actionsCard = make('section', 'b-settings-card');
  const feedbackLink = id('plannerFeedback');
  if (feedbackLink) {
    feedbackLink.classList.add('b-settings-feedback');
    actionsCard.append(feedbackLink);
  }
  logBtn.className = 'b-settings-action';
  logBtn.textContent = ui('Activity log', 'Dnevnik');
  helpBtn.className = 'b-settings-action';
  helpBtn.textContent = ui('Help & guide', 'Pomoć i upute');
  actionsCard.append(logBtn, helpBtn);

  const prefsCard = make('section', 'b-settings-card');
  const prefsTitle = make('h4', 'b-settings-title', ui('Preferences', 'Postavke prikaza'));
  const langRow = make('div', 'b-settings-row');
  langRow.append(make('span', 'b-settings-row-label', ui('Language', 'Jezik')), lang);

  const themeRow = make('div', 'b-settings-row');
  const themeSwitch = make('div', 'theme-switch');
  themeSwitch.id = 'themeSwitch';
  themeSwitch.setAttribute('role', 'group');
  themeSwitch.setAttribute('aria-label', ui('Theme', 'Tema'));
  for (const [choice, enLabel, hrLabel] of [
    ['auto', 'Auto', 'Auto'],
    ['light', 'Light', 'Svijetla'],
    ['dark', 'Dark', 'Tamna'],
  ]) {
    const btn = make('button', '', ui(enLabel, hrLabel));
    btn.type = 'button';
    btn.dataset.themeChoice = choice;
    btn.addEventListener('click', () => {
      window.__utpTheme?.setPreference(choice);
    });
    themeSwitch.append(btn);
  }
  themeRow.append(make('span', 'b-settings-row-label', ui('Theme', 'Tema')), themeSwitch);
  prefsCard.append(prefsTitle, langRow, themeRow);

  // Version and credits. OpenStreetMap is also credited on the map itself.
  const aboutCard = make('section', 'b-settings-card');
  aboutCard.id = 'settingsAbout';
  aboutCard.append(make('h4', 'b-settings-title', ui('About', 'O planeru')));
  const { release, city } = window.__TRANSIT_RUNTIME_CONFIG__ || {};
  if (release?.version) {
    const versionRow = make('div', 'b-settings-row');
    const versionValue = make('span', 'b-settings-value');
    const date = release.date && new Intl.DateTimeFormat(ui('en-GB', 'hr-HR'), { dateStyle: 'long', timeZone: 'UTC' })
      .format(new Date(`${release.date}T00:00:00Z`));
    versionValue.textContent = [release.version, date].filter(Boolean).join(' · ');
    versionRow.append(make('span', 'b-settings-row-label', ui('Version', 'Verzija')), versionValue);
    aboutCard.append(versionRow);
  }
  const credits = window.__transitProviderAttribution.formatAll([
    ...(city?.attributions || []),
    { name: 'Leaflet', url: 'https://leafletjs.com/', license: 'BSD-2-Clause', licenseUrl: 'https://github.com/Leaflet/Leaflet/blob/main/LICENSE' },
  ]);
  aboutCard.append(
    make('h4', 'b-settings-title', ui('Sources and licences', 'Izvori i licence')),
    make('ul', 'b-settings-credits', credits.map(credit => `<li>${credit}</li>`).join('')),
  );

  settingsPanel.append(actionsCard, prefsCard, aboutCard);
  window.__utpTheme?.syncControls();

  let activeSidebarMode = 'design'; // 'design' | 'fund' | 'settings'
  let publicLandWasOnBeforeFund = null;

  function syncFundTabAvailability() {
    const simRunning = Boolean(timeInput?.checked);
    fundBtn.disabled = !simRunning;
    fundBtn.classList.toggle('is-locked', !simRunning);
    fundBtn.title = simRunning
      ? ui('Manage funding, loans, and land parcels', 'Upravljanje proračunom, kreditima i zemljištem')
      : ui('Start Simulation to open Fund', 'Pokrenite simulaciju za pristup financijama');
    if (!simRunning && activeSidebarMode === 'fund') {
      setSidebarMode('design');
    }
  }

  function setSidebarMode(mode) {
    let next = ['design', 'fund', 'settings'].includes(mode) ? mode : 'design';
    if (next === 'fund' && !timeInput?.checked) next = 'design';
    const prev = activeSidebarMode;
    activeSidebarMode = next;
    main.hidden = next !== 'design';
    fundPanel.hidden = next !== 'fund';
    settingsPanel.hidden = next !== 'settings';
    designBtn.setAttribute('aria-pressed', String(next === 'design'));
    fundBtn.setAttribute('aria-pressed', String(next === 'fund'));
    settingsBtn.setAttribute('aria-pressed', String(next === 'settings'));
    document.body.classList.toggle('fund-mode-active', next === 'fund');

    const pubToggle = id('togglePublicLand');
    const budgetActive = !window.cityFinance?.getState().infiniteMoney;
    if (next === 'fund' && prev !== 'fund') {
      if (pubToggle && budgetActive) {
        publicLandWasOnBeforeFund = pubToggle.checked;
        if (!pubToggle.checked && !pubToggle.disabled) {
          pubToggle.checked = true;
          pubToggle.dispatchEvent(new Event('change'));
        }
      }
      renderFundPanel();
    } else if (prev === 'fund' && next !== 'fund') {
      if (pubToggle && publicLandWasOnBeforeFund === false && pubToggle.checked) {
        pubToggle.checked = false;
        pubToggle.dispatchEvent(new Event('change'));
      }
      publicLandWasOnBeforeFund = null;
      window.clearFundParcelSelection?.();
    }
  }

  window.isFundModeActive = () => activeSidebarMode === 'fund' && !window.cityFinance?.getState().infiniteMoney;
  window.setSidebarMode = setSidebarMode;
  window.refreshFundPanel = () => {
    syncFundTabAvailability();
    if (activeSidebarMode === 'fund') renderFundPanel();
  };

  designBtn.addEventListener('click', () => setSidebarMode('design'));
  fundBtn.addEventListener('click', () => {
    if (fundBtn.disabled) return;
    setSidebarMode('fund');
  });
  settingsBtn.addEventListener('click', () => setSidebarMode(activeSidebarMode === 'settings' ? 'design' : 'settings'));

  root.append(top,nav,main,fundPanel,settingsPanel,footer);
  q('.reference-toggle-group').remove();
  q('.compact-toggle-group').remove();
  const simTram=id('toggleTramStops'), simRail=id('toggleRailStations');
  const on = key => id(key).checked;
  const join = items => items.filter(Boolean).join(' · ');
  function sync() {
    objects.hidden=!CAPABILITIES.terrain || !project.tracks.length;
    const total = Number(tram.checked)+Number(ref.checked);
    const network=total===2 ? ui('Rail and tram','Vlak i tramvaj') : tram.checked ? ui('Tram tracks','Tramvaj') : ref.checked ? ui('Rail tracks','Željeznica') : '';
    const trackState=total===2?ui('Both networks','Obje mreže'):network;
    const activeLayers=[
      on('togglePopulationHeatmap') && ui('Residents','Stanovnici'),
      on('toggleJobsHeatmap') && ui('Jobs','Radna mjesta'),
      id('toggleParcelDevelopability')?.checked && ui('Developability','Razvojnost'),
      id('togglePublicLand')?.checked && ui('Public land','Javno zemljište'),
      trackState,
      on('toggleTerrainMap') && ui('Terrain','Reljef'),
      on('toggleStationDistances') && ui('Spacing','Razmaci'),
      on('toggleDemandLabels') && ui('Demand labels','Brojke na karti')
    ].filter(Boolean);
    text(groups.layers.sub,(activeLayers.length>2 ? join(activeLayers.slice(0,2))+' +'+(activeLayers.length-2) : join(activeLayers)) || ui('No active layers','Bez aktivnih slojeva'));
    const sizeLabels = { sm: ui('Small', 'Malo'), md: ui('Medium', 'Srednje'), lg: ui('Large', 'Veliko') };
    const vehicleLabels = { classic: ui('Classic', 'Klasični'), articulated: ui('Articulated', 'Zglobni'), sleek: ui('Express', 'Brzi') };
    const legendModeGrade = trackLegendEl?.querySelector('[data-mode="grade"]')?.getAttribute('aria-pressed') === 'true';
    text(groups.symbols.sub, join([
      legendModeGrade ? ui('Grade', 'Nagib') : ui('Structure', 'Građevine'),
      sizeLabels[stationIconSize],
      vehicleLabels[vehicleStyle],
    ]));
    const multiplier=parseInt(id('simSpeedLabel').textContent,10);
    const flow=on('toggleTimeFlow');
    window.cityFinance?.setSimulationActive(flow);
    syncFundTabAvailability();
    simToggle.innerHTML = icon(flow ? svg.pause : svg.simulation);
    simToggle.setAttribute('aria-pressed', String(flow));
    const simToggleLabel = flow ? ui('Pause simulation', 'Pauziraj simulaciju') : ui('Start simulation', 'Pokreni simulaciju');
    simToggle.setAttribute('aria-label', simToggleLabel);
    simToggle.title = simToggleLabel;
    const activeSim=join([simTram.checked && ui('Legacy tram','Postojeći tramvaj'),simRail.checked && ui('Legacy rail','Postojeća željeznica')]);
    text(groups.simulation.sub,join([flow?ui('Running','U tijeku'):ui('Off','Isključeno'),multiplier+'×',activeSim]));
    text(speed.querySelector('output'),multiplier+'×');
    down.disabled=multiplier<=1;up.disabled=multiplier>=360;
    renderReach();
    for (const [name,box] of [['tracks','linesListContent'],['lines','routesListContent']]) {
      const tab=q('[data-tab='+name+']');
      const count=id(box).querySelectorAll('.line-item').length;
      tab.dataset.count=String(count);
      tab.setAttribute('aria-pressed',String(tab.classList.contains('active')));
    }
    text(projectNumber,savedProjectId ? ui('Project ','Projekt ')+savedProjectId:ui('Draft','Skica'));
    const projectLoading = !loadingCard.classList.contains('hidden');
    projectCard.hidden = projectLoading || (projectBox.classList.contains('hidden') && list.classList.contains('hidden'));
    const neat=label.textContent.replace(/\s+—\s*$/,'').trim();
    if(neat!==label.textContent) label.textContent=neat;
    label.hidden=!neat;
  }
  window.setTramTrackVisibility = async (value, { syncUrl = true } = {}) => {
    if (!CAPABILITIES.referenceTransit) return;
    tram.checked = value;
    sync();
    if (syncUrl && typeof window.syncMapLayersToUrl === 'function') window.syncMapLayersToUrl();
    try {
      const sim = await waitForTramSimApi();
      if (tram.checked === value) sim.setTrackVisibility(value);
    } catch {
      tram.checked = false;
      sync();
      if (syncUrl && typeof window.syncMapLayersToUrl === 'function') window.syncMapLayersToUrl();
      setStatusMessage(ui('Tram tracks unavailable.', 'Tramvajske pruge nisu dostupne.'), true);
    }
  };
  tram.onchange=()=>window.setTramTrackVisibility(tram.checked);
  if (window.__initialMapLayersFromUrl?.tram && CAPABILITIES.referenceTransit) {
    void window.setTramTrackVisibility(true, { syncUrl: false });
  }
  window.__mapLayersHydrated = true;
  root.addEventListener('change',()=>queueMicrotask(sync));
  const observer = new MutationObserver(sync);
  for(const node of [list, id('simSpeedLabel'), grid,label, id('toggleReferenceRailProjectsText'),id('toggleTramStopsText'),id('toggleRailStationsText'),id('toggleTerrainMapText'),heat,id('loading'),trackLegendEl].filter(Boolean)){
    observer.observe(node,{childList:true,subtree:true,attributes:true,attributeFilter:['class','disabled']});
  }
  new MutationObserver(()=>{
    if(!draw.classList.contains('hidden')) draw.scrollIntoView({block:'nearest'});
    sync();
  }).observe(draw,{attributes:true,attributeFilter:['class']});
  for(const el of [projectBox,pointStats]) new MutationObserver(sync).observe(el,{attributes:true,attributeFilter:['class']});
  updateReferenceRailProjectsButton();
  sync();
})();
