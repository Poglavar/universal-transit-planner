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
    down:'m6 9 6 6 6-6',
    gear:'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-2.1a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5v.2a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v.1a1.7 1.7 0 0 0 1.5 1h.2a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z',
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
  const settingsBtn = make('button', 'sidebar-secondary-btn b-settings-tab', icon(svg.gear));
  settingsBtn.id = 'openSettingsPanel';
  settingsBtn.type = 'button';
  settingsBtn.setAttribute('aria-pressed', 'false');
  settingsBtn.setAttribute('aria-controls', 'sidebarSettingsPanel');
  const settingsLabel = ui('Settings', 'Postavke');
  settingsBtn.setAttribute('aria-label', settingsLabel);
  settingsBtn.title = settingsLabel;
  // Three top-level sidebar tabs: Leaderboard, Activity log, Settings (gear, last).
  nav.replaceChildren(id('leaderboardNavLink'), logBtn, settingsBtn);
  lang.prepend(lang.querySelector('[data-language=hr]'));
  top.prepend(head, sound);
  const list = id('linesList');
  const projectBox = id('projectSummary');
  const title = projectBox.querySelector('h3');
  const projectNumber = make('span','b-project-number');
  const label = id('projectNameLabel');
  const ancestor = id('ancestorLink');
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
  const time = row('toggleTimeFlow');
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
  simulation.append(time,speed,make('div','b-rule'),row('toggleTramStops'),row('toggleRailStations'),expl);
  const draw = id('lineControls');
  const catchment = id('catchmentControls');
  const pointStats=id('catchmentStats');
  const files = q('.project-files');
  const chain=id('openChainage');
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
  files.append(viewer,ugt,chain,objects);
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
  const measuresOverlay = make('div', 'b-reach-busy-overlay');
  measuresOverlay.setAttribute('aria-hidden', 'true');
  measuresOverlay.innerHTML = '<span class="ui-spinner b-reach-spinner"></span>';
  measuresOverlay.hidden = true;
  measures.append(grid,parcelRows,measuresOverlay);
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
    measuresOverlay.hidden = !pendingMeasures;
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
  main.append(loadingCard,projectCard,draw,pointStats,settingsHead);

  // Settings view inside the right sidebar (toggled by the ⚙ tab):
  // holds the prominent Report-an-issue CTA (moved out of the Help modal),
  // Help & guide, Language (HR/EN), and Theme (Auto / Light / Dark).
  const settingsPanel = make('div', 'b-settings-panel');
  settingsPanel.id = 'sidebarSettingsPanel';
  settingsPanel.hidden = true;
  const backBtn = make('button', 'b-settings-back', '← ' + ui('Back', 'Natrag'));
  backBtn.type = 'button';

  const actionsCard = make('section', 'b-settings-card');
  const feedbackLink = id('plannerFeedback');
  if (feedbackLink) {
    feedbackLink.classList.add('b-settings-feedback');
    actionsCard.append(feedbackLink);
  }
  helpBtn.className = 'b-settings-action';
  helpBtn.textContent = ui('Help & guide', 'Pomoć i upute');
  actionsCard.append(helpBtn);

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

  settingsPanel.append(backBtn, actionsCard, prefsCard);
  window.__utpTheme?.syncControls();

  function setSettingsOpen(open) {
    const isOpen = Boolean(open);
    settingsPanel.hidden = !isOpen;
    main.hidden = isOpen;
    settingsBtn.setAttribute('aria-pressed', String(isOpen));
  }
  settingsBtn.addEventListener('click', () => setSettingsOpen(settingsPanel.hidden));
  backBtn.addEventListener('click', () => setSettingsOpen(false));

  root.append(top,nav,main,settingsPanel,footer);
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
    const multiplier=parseInt(id('simSpeedLabel').textContent,10);
    const flow=on('toggleTimeFlow');
    simToggle.innerHTML = icon(flow ? svg.pause : svg.simulation);
    simToggle.setAttribute('aria-pressed', String(flow));
    const simToggleLabel = flow ? ui('Pause simulation', 'Pauziraj simulaciju') : ui('Resume simulation', 'Nastavi simulaciju');
    simToggle.setAttribute('aria-label', simToggleLabel);
    simToggle.title = simToggleLabel;
    const activeSim=join([simTram.checked && ui('Tram','Tramvaj'),simRail.checked && ui('Rail','Vlak')]);
    text(groups.simulation.sub,join([flow?ui('Running','U tijeku'):ui('Paused','Pauzirano'),multiplier+'×',activeSim]));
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
  for(const node of [list, id('simSpeedLabel'), grid,label, id('toggleReferenceRailProjectsText'),id('toggleTramStopsText'),id('toggleRailStationsText'),id('toggleTerrainMapText'),heat,id('loading')]){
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
