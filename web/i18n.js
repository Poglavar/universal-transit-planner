(function (root, factory) {
    const api = factory(root || {});
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.__transitI18n = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
    'use strict';

    const STORAGE_KEY = 'utp-language';
    const SUPPORTED_LANGUAGES = Object.freeze(['en', 'hr']);

    const MESSAGES = Object.freeze({
        en: Object.freeze({
            newTrack: "＋ Track",
            newStation: "＋ Station",
            editNetwork: "✎ Edit",
            newTrackLabel: "New track",
            newStationLabel: "New station",
            editNetworkLabel: "Edit network",
            finishTrackHint: "Finish or cancel the track using the icons beside its last point.",
            openReliefHint: "Open this proposal in {viewer} (new tab)",
            saveReliefChangesHint: "{viewer} shows the saved version: save your changes to see them there. ⛰ 3D view beside the height profile shows unsaved changes.",
            saveReliefProjectHint: "{viewer} shows saved projects: save the project to open it there. ⛰ 3D view beside the height profile shows unsaved changes.",
            proposalViewerGeneric: "3D viewer",
            noProposalViewerHint: "No 3D viewer is set up for this area.",
            plannerOwn3dHint: "For a 3D look, use “Vidi” on a station or “U kabinu” on a train.",
            heatmapPopulationStatus: "Heatmap: {count} buildings with population data.",
            heatmapJobsStatus: "Heatmap: {count} buildings with jobs data.",
            loading: "Loading…",
            comingSoon: "Coming soon",
            cityPlannerTitle: '{city} — Universal Transit Planner',
            leaderboardTitle: '{city} — Project leaderboard',
            projectLoaded: 'Project “{name}” loaded.',
            loadingProject: 'Loading project…',
            exportProject: 'Export project',
            importProject: 'Load from file',
            importProjectHint: 'Load a planner project or the rail network from a UGT plan (.ugt.json).',
            noRailInPlan: 'This plan has no rail or tram tracks to load.',
            openUgt: 'Open in UGT',
            openUgtHint: 'Open a copy of the current proposal in Urban Game Theory in a new tab.',
            ugtBlocked: 'Allow pop-ups to open this proposal in UGT.',
            ugtTimeout: 'UGT did not receive the proposal. Try again or export the project as a file.',
            confirm: 'Confirm',
            cancel: 'Cancel',
            close: 'Close',
            undoneStep: "Undone: {step}.",
            stepNodeHeight: "node height",
            stepStationHeight: "station height",
            stepRemoveHeightNode: "removing a height node",
            stepStraightenProfile: "straightening the profile",
            stepAutomaticProfile: "restoring the automatic profile",
            crossingsUnchecked: "crossings with roads and railways could not be checked",
            workUndo: "↶ Undo",
            workRedo: "↷ Redo",
            workUndoVerb: "Undo",
            workRedoVerb: "Redo",
            workHintDrawPaused: "Drawing is paused and its points are kept. Click the map to carry on; Esc again offers to finish or discard.",
            workHintDrawTargetFirst: "Move the map so the cross is on the start of the track and tap “Add point”.",
            workHintDrawTargetNext: "Move the map to the next point and tap “Add point”. On an existing track of the same gauge the point becomes a switch.",
            workHintDrawFirst: "Click the starting point. A click on an existing track of the same gauge joins the new track to it with a switch.",
            workHintDrawNext: "Click the next point, or an existing track for a switch. Points can be dragged; double-click or “Finish” ends the track.",
            workHintNodeMovableToTarget: "You can move the node to the cross.",
            workHintNodeTarget: "Move the map so the cross is where the node should go and tap “Move here”, or remove the node.",
            workHintNode: "Drag the node to its new place or remove it. Heights are edited in the profile below the map.",
            workHintEditFocused: "Drag a node, or ＋ between nodes for a new one. The end ⊕ carries the track on. Its heights are in the profile below.",
            workHintEditPick: "Tap a track to edit it. The end ⊕ carries a track on.",
            workHintProblems: "Problems marked red: {count} — tap the red part for a description.",
            workHintHiddenNodes: "Hidden nodes: {count} — zoom in to see them.",
            electrificationChoiceContactLine: "Overhead line",
            electrificationChoiceNone: "Not electrified",
            electrificationChoiceUnknown: "Unknown",
            workTitleElectrification: "Electrification · {track}",
            workHintElectrification: "Choose a state, then click a stretch to apply it, or click a start and an end node for a longer range.",
            workHintElectrificationRange: "Start node: {node}. Click the end node.",
            workDone: "✓ Done",
            workJoinAndFinish: "✓ Join and finish",
            workAddPoint: "＋ Add point",
            workFinish: "✓ Finish",
            workFinishTitle: "Finish the track (Enter)",
            workFinishNeedsTwo: "A track needs at least two points.",
            workCancel: "Cancel",
            workTitleExtend: "Extending a track",
            workTitleNewTrack: "New track",
            workHeights: "▤ Heights",
            workHeightsHide: "Hide the height profile",
            workHeightsShow: "Show the height profile",
            workGauge1000Title: "Metre gauge (1000 mm)",
            workGauge1435Title: "Standard gauge (1435 mm)",
            workGaugeLocked: "Gauge matches the track being extended.",
            workMoveNodeHere: "⌖ Move here",
            workRemoveNode: "Remove node",
            workRemoveNodeTitle: "Remove node (Delete)",
            workTitleSelectedNode: "Selected node",
            workTitleEditTrack: "Editing · {track}",
            workTitleEditNetwork: "Editing the network",
            workTitleNewStation: "New station",
            workHintStation: "Click the place on a track where you want a station.",
            toolReasonLocked: "This project cannot be edited.",
            toolReasonNeedsTrack: "Draw a track first.",
            toolElectrification: "⚡ Electrification",
            toolElectrificationLabel: "Electrification",
            toolReasonSelectTrack: "Select a track on the map first.",
            snapConnectToRailNamed: "Connect to {target}",
            snapConnectToRail: "Connect to existing railway",
            snapConnectToTramNamed: "Connect to tram ({target})",
            snapConnectToTram: "Connect to existing tram",
            turnoutTooTight: "Not enough room for turnout curve (needs {meters} m)",
            turnoutTargetTooShort: "Target track too short for turnout curve (needs {meters} m)",
            tramConnectionApplied: "Connected to existing tram with a smooth turnout curve.",
            tramConnectionAppliedNamed: "Connected to tram ({target}) with a smooth turnout curve.",
            turnoutConnectionWarning: "Turnout curve does not fit here (needs {meters} m). Pull the previous node further back or merge at a shallower angle.",
            railConnectionPrepared: "Track endpoint prepared to connect to {target}. Save the project to confirm.",
            railConnectionPreparedGeneric: "Track endpoint prepared to connect to the existing railway. Save the project to confirm.",
            railConnectionRemoved: "Connection to the existing railway removed.",
            trackName: "Track {id}",
            workAtGradeCost: "≈ {cost} at grade",
            workTightBends: "⚠ bends too tight: {count}",
            electrificationDone: "Electrification editing finished.",
            electrificationChosen: "Chosen: {choice}. Click a stretch or two nodes.",
            redoneStep: "Redone: {step}.",
            stepMoveNode: "moving a node",
            undoneMoveNode: "The node move was undone.",
            stepRemoveNode: "removing a node",
            stepRemoveNodes: "removing nodes",
            undoneRemoveNode: "The node is back.",
            undoneRemoveNodes: "Nodes restored: {count}.",
            stepAddNode: "adding a node",
            undoneAddNode: "The added node was removed again.",
            stepMoveStation: "moving {station}",
            undoneMoveStation: "{station} is back where it was.",
            stepMovePoint: "moving a point",
            stepAddPoint: "adding a point",
            stepExtendTrack: "extending the track",
            stepTrackWithSwitch: "track with a switch",
            stepNewTrack: "new track",
            stepExtendToRail: "extension to the existing railway",
            stepTrackToRail: "track to the existing railway",
            stepExtendWithSwitch: "extension with a switch",
            trackEdit: "✎ Edit",
            trackExtendStart: "Continue from the start",
            trackExtendEnd: "Continue from the end",
            pickGaugePrompt: "Choose the track gauge, then click where the new track starts.",
            discardDraftTitle: "Discard the unfinished track?",
            discardDraftMessage: "The points of this track are not part of the network yet. If you discard them, the track is lost.",
            keepDrawing: "Keep drawing",
            discardTrack: "Discard track",
            unfinishedDraftTitle: "What should happen to the unfinished track?",
            unfinishedDraftMessage: "You can finish the track, keep drawing or discard it.",
            finishTrack: "Finish track",
            nodeIsJunction: "The node joins another track.",
            nodeIsEnd: "The end node of a track cannot be removed.",
            addNodeHere: "Add a node",
            editingThisTrack: "Editing this track: ＋ between nodes adds a new node.",
            editingNetworkStatus: "Editing the network: drag nodes or stations. Undo, Redo and Done are in the bar at the bottom of the map.",
            profileFailedMessage: "The height profile could not be computed. Any change to the track tries again.",
            profileFailedTitle: "Track {id} — profile not computed",
            profileComputingTitle: "Track {id} — computing the profile…",
            profileFailedShort: "Not computed",
            profileComputingShort: "Computing…",
            lineName: "Line {number}",
            deleteTrackTitle: "Delete the track?",
            deleteTrackMessage: "{name} ({length} km) will be deleted.",
            deleteTrackStations: "The stations on it go too: {count}.",
            deleteTrackConfirm: "Delete track",
            deleteStationTitle: "Delete the station?",
            deleteStationMessage: "Station “{name}” will be deleted.",
            deleteStationConfirm: "Delete station",
            deleteDepotTitle: "Delete the depot?",
            deleteDepotMessage: "Depot “{name}” will be deleted.",
            deleteDepotConfirm: "Delete depot",
            deleteLineTitle: "Delete the line?",
            deleteLineMessage: "{name} will be deleted.",
            deleteLineTrains: "Its trains go too: {count}.",
            deleteLineKeeps: "Its stations and tracks stay.",
            deleteIrreversible: "This cannot be undone.",
            panelMinimize: "Minimise the panel",
            panelClose: "Close",
            electrificationAssumed: "assumed for the network",
            electrificationSource: "source: {source}",
            electrificationMixedSources: "several sources",
            remove: "Remove",
            deleteLineConfirm: "Delete line",
            discardChangesTitle: "Discard the changes?",
            discardChangesSavedMessage: "Every change since the last save will be thrown away and the saved version comes back. This cannot be undone.",
            discardChangesUnsavedMessage: "The project has not been saved, so every track, station and line will be removed. This cannot be undone.",
            discardChangesConfirm: "Discard changes",
            discardAllConfirm: "Discard everything",
            profileInspectorNode: "Height node",
            profileInspectorStation: "Station",
            profileInspectorTerrain: "Ground {value} m",
            profileInspectorAbove: "{value} m above ground",
            profileInspectorBelow: "{value} m below ground",
            profileInspectorAtGrade: "at ground level",
            profileInspectorLower: "Lower by 0.1 m (Shift: 0.5 m)",
            profileInspectorRaise: "Raise by 0.1 m (Shift: 0.5 m)",
            profileInspectorElevation: "Height in metres above sea level",
            profileInspectorRemoveNode: "Remove height node",
            profileInspectorRemoveNodeTitle: "Remove this node; the line joins its neighbours",
            profileInspectorRemoveNodeFixed: "The route's end nodes stay",
            profileInspectorStationMoves: "The whole platform moves as one level",
            profileExpand: "Enlarge the profile",
            profileCollapse: "Shrink the profile",
        }),
        hr: Object.freeze({
            newTrack: "＋ Trasa",
            newStation: "＋ Stanica",
            editNetwork: "✎ Uredi",
            newTrackLabel: "Nova trasa",
            newStationLabel: "Nova stanica",
            editNetworkLabel: "Uredi mrežu",
            finishTrackHint: "Završite ili otkažite trasu ikonama uz posljednju točku.",
            openReliefHint: "Otvori ovaj prijedlog u prikazu {viewer} (nova kartica)",
            saveReliefChangesHint: "{viewer} prikazuje spremljenu verziju: spremite izmjene da biste ih vidjeli. Nespremljene izmjene pokazuje ⛰ 3D pregled uz visinski profil.",
            saveReliefProjectHint: "{viewer} prikazuje spremljene projekte: spremite projekt da biste ga otvorili. Nespremljene izmjene pokazuje ⛰ 3D pregled uz visinski profil.",
            proposalViewerGeneric: "3D preglednik",
            noProposalViewerHint: "Za ovo područje nije postavljen 3D preglednik.",
            plannerOwn3dHint: "Za 3D pogled upotrijebite „Vidi” na stanici ili „U kabinu” na vlaku.",
            heatmapPopulationStatus: "Toplinska karta: {count} zgrada s podacima o stanovništvu.",
            heatmapJobsStatus: "Toplinska karta: {count} zgrada s podacima o radnim mjestima.",
            loading: "Učitavam…",
            comingSoon: "Uskoro",
            cityPlannerTitle: '{city} — Planer javnog prijevoza',
            leaderboardTitle: '{city} — Ljestvica projekata',
            projectLoaded: 'Projekt „{name}” učitan.',
            loadingProject: 'Učitavam projekt…',
            exportProject: 'Izvezi projekt',
            importProject: 'Učitaj iz datoteke',
            importProjectHint: 'Učitaj projekt planera ili tračničku mrežu iz plana UGT-a (.ugt.json).',
            noRailInPlan: 'U ovom planu nema željezničkih ni tramvajskih trasa.',
            openUgt: 'Otvori u UGT-u',
            openUgtHint: 'Otvori kopiju trenutačnog prijedloga u novoj kartici aplikacije Urban Game Theory.',
            ugtBlocked: 'Dopustite skočne prozore za otvaranje prijedloga u UGT-u.',
            ugtTimeout: 'UGT nije primio prijedlog. Pokušajte ponovno ili izvezite projekt u datoteku.',
            confirm: 'Potvrdi',
            cancel: 'Odustani',
            close: 'Zatvori',
            undoneStep: "Poništeno: {step}.",
            stepNodeHeight: "visina čvora",
            stepStationHeight: "visina stanice",
            stepRemoveHeightNode: "uklanjanje visinskog čvora",
            stepStraightenProfile: "izravnavanje profila",
            stepAutomaticProfile: "vraćanje automatskog profila",
            crossingsUnchecked: "križanja s cestama i prugama nisu provjerena",
            workUndo: "↶ Poništi",
            workRedo: "↷ Ponovi",
            workUndoVerb: "Poništi",
            workRedoVerb: "Ponovi",
            workHintDrawPaused: "Crtanje je zastalo, točke su sačuvane. Kliknite kartu za nastavak; Esc još jednom nudi završetak ili odbacivanje.",
            workHintDrawTargetFirst: "Pomaknite kartu da križić bude na početku trase i dodirnite „Dodaj točku”.",
            workHintDrawTargetNext: "Pomaknite kartu do sljedeće točke i dodirnite „Dodaj točku”. Na postojećoj trasi iste širine točka je skretnica.",
            workHintDrawFirst: "Kliknite početnu točku. Klik na postojeću trasu iste širine spaja novu trasu skretnicom.",
            workHintDrawNext: "Kliknite sljedeću točku ili postojeću trasu za skretnicu. Točke možete povući; dvoklik ili „Završi” završava trasu.",
            workHintNodeMovableToTarget: "Čvor možete pomaknuti na križić.",
            workHintNodeTarget: "Pomaknite kartu da križić bude na novom mjestu čvora i dodirnite „Pomakni ovdje”, ili čvor uklonite.",
            workHintNode: "Povucite čvor na novo mjesto ili ga uklonite. Visinu uređujete u visinskom profilu ispod karte.",
            workHintEditFocused: "Povucite čvor ili ＋ između čvorova za novi čvor. Krajnji ⊕ nastavlja trasu. Njezine visine su u profilu ispod.",
            workHintEditPick: "Dodirnite trasu da biste je uređivali. Krajnji ⊕ nastavlja trasu.",
            workHintProblems: "Crveno označenih problema: {count} — dodirnite crveni dio za opis.",
            workHintHiddenNodes: "Skriveno čvorova: {count} — približite kartu da ih vidite.",
            electrificationChoiceContactLine: "Kontaktni vod",
            electrificationChoiceNone: "Bez elektrifikacije",
            electrificationChoiceUnknown: "Nepoznato",
            workTitleElectrification: "Elektrifikacija · {track}",
            workHintElectrification: "Odaberite stanje pa kliknite dionicu da ga primijenite, ili početni i završni čvor za dulji raspon.",
            workHintElectrificationRange: "Početni čvor: {node}. Kliknite završni čvor.",
            workDone: "✓ Gotovo",
            workJoinAndFinish: "✓ Spoji i završi",
            workAddPoint: "＋ Dodaj točku",
            workFinish: "✓ Završi",
            workFinishTitle: "Završi trasu (Enter)",
            workFinishNeedsTwo: "Trasa treba barem dvije točke.",
            workCancel: "Odustani",
            workTitleExtend: "Nastavak trase",
            workTitleNewTrack: "Nova trasa",
            workHeights: "▤ Visine",
            workHeightsHide: "Sakrij visinski profil",
            workHeightsShow: "Prikaži visinski profil",
            workGauge1000Title: "Uskotračni kolosijek (1000 mm)",
            workGauge1435Title: "Normalni kolosijek (1435 mm)",
            workGaugeLocked: "Širina kolosijeka prati trasu koja se produžuje.",
            workMoveNodeHere: "⌖ Pomakni ovdje",
            workRemoveNode: "Ukloni čvor",
            workRemoveNodeTitle: "Ukloni čvor (Delete)",
            workTitleSelectedNode: "Odabrani čvor",
            workTitleEditTrack: "Uređivanje · {track}",
            workTitleEditNetwork: "Uređivanje mreže",
            workTitleNewStation: "Nova stanica",
            workHintStation: "Kliknite mjesto na trasi gdje želite stanicu.",
            toolReasonLocked: "Ovaj projekt nije moguće uređivati.",
            toolReasonNeedsTrack: "Nacrtajte prvo trasu.",
            toolElectrification: "⚡ Elektrifikacija",
            toolElectrificationLabel: "Elektrifikacija",
            toolReasonSelectTrack: "Prvo odaberite trasu na karti.",
            snapConnectToRailNamed: "Spoj na {target}",
            snapConnectToRail: "Spoj na postojeću prugu",
            snapConnectToTramNamed: "Spoj na tramvaj ({target})",
            snapConnectToTram: "Spoj na postojeći tramvaj",
            turnoutTooTight: "Premalo mjesta za spojni luk (treba {meters} m)",
            turnoutTargetTooShort: "Ciljna pruga je prekratka za spojni luk (treba {meters} m)",
            tramConnectionApplied: "Spojeno na postojeći tramvaj sa spojnim lukom.",
            tramConnectionAppliedNamed: "Spojeno na tramvaj ({target}) sa spojnim lukom.",
            turnoutConnectionWarning: "Spojni luk ne stane na ovom mjestu (treba {meters} m). Pomaknite prethodni čvor dalje ili spojite pod blažim kutom.",
            railConnectionPrepared: "Kraj trase pripremljen je za spoj na {target}. Spremite projekt za potvrdu veze.",
            railConnectionPreparedGeneric: "Kraj trase pripremljen je za spoj na postojeću prugu. Spremite projekt za potvrdu veze.",
            railConnectionRemoved: "Spoj s postojećom prugom uklonjen.",
            trackName: "Trasa {id}",
            workAtGradeCost: "≈ {cost} na razini tla",
            workTightBends: "⚠ preoštrih zavoja: {count}",
            electrificationDone: "Uređivanje elektrifikacije završeno.",
            electrificationChosen: "Odabrano: {choice}. Kliknite dionicu ili dva čvora.",
            redoneStep: "Ponovljeno: {step}.",
            stepMoveNode: "pomicanje čvora",
            undoneMoveNode: "Pomicanje čvora je poništeno.",
            stepRemoveNode: "uklanjanje čvora",
            stepRemoveNodes: "uklanjanje čvorova",
            undoneRemoveNode: "Čvor je vraćen.",
            undoneRemoveNodes: "Vraćeno čvorova: {count}.",
            stepAddNode: "dodavanje čvora",
            undoneAddNode: "Dodavanje čvora je poništeno.",
            stepMoveStation: "pomicanje stanice {station}",
            undoneMoveStation: "{station} vraćena je na prethodno mjesto.",
            stepMovePoint: "pomicanje točke",
            stepAddPoint: "dodavanje točke",
            stepExtendTrack: "produženje trase",
            stepTrackWithSwitch: "trasa sa skretnicom",
            stepNewTrack: "nova trasa",
            stepExtendToRail: "produženje do postojeće pruge",
            stepTrackToRail: "trasa do postojeće pruge",
            stepExtendWithSwitch: "produženje sa skretnicom",
            trackEdit: "✎ Uredi",
            trackExtendStart: "Nastavi od početka",
            trackExtendEnd: "Nastavi od kraja",
            pickGaugePrompt: "Odaberite širinu kolosijeka, zatim kliknite početak nove trase.",
            discardDraftTitle: "Odbaciti nedovršenu trasu?",
            discardDraftMessage: "Točke ove trase još nisu dio mreže. Ako ih odbacite, trasa se gubi.",
            keepDrawing: "Nastavi crtati",
            discardTrack: "Odbaci trasu",
            unfinishedDraftTitle: "Što s nedovršenom trasom?",
            unfinishedDraftMessage: "Trasu možete završiti, nastaviti crtati ili odbaciti.",
            finishTrack: "Završi trasu",
            nodeIsJunction: "Čvor je spoj s drugom trasom.",
            nodeIsEnd: "Krajnji čvor trase ne može se ukloniti.",
            addNodeHere: "Dodaj čvor",
            editingThisTrack: "Uređujete ovu trasu: ＋ između čvorova dodaje novi čvor.",
            editingNetworkStatus: "Uređivanje mreže: povucite čvorove ili stanice. Poništi, Ponovi i Gotovo su u traci pri dnu karte.",
            profileFailedMessage: "Visinski profil nije izračunan. Svaka promjena trase pokušava ponovno.",
            profileFailedTitle: "Trasa {id} — profil nije izračunan",
            profileComputingTitle: "Trasa {id} — računanje profila…",
            profileFailedShort: "Nije izračunan",
            profileComputingShort: "Računa se…",
            lineName: "Linija {number}",
            deleteTrackTitle: "Obrisati trasu?",
            deleteTrackMessage: "{name} ({length} km) bit će obrisana.",
            deleteTrackStations: "Obrisat će se i stanice na njoj: {count}.",
            deleteTrackConfirm: "Obriši trasu",
            deleteStationTitle: "Obrisati stanicu?",
            deleteStationMessage: "Stanica „{name}” bit će obrisana.",
            deleteStationConfirm: "Obriši stanicu",
            deleteDepotTitle: "Obrisati remizu?",
            deleteDepotMessage: "Remiza „{name}” bit će obrisana.",
            deleteDepotConfirm: "Obriši remizu",
            deleteLineTitle: "Obrisati liniju?",
            deleteLineMessage: "{name} bit će obrisana.",
            deleteLineTrains: "Uklonit će se i vlakovi na njoj: {count}.",
            deleteLineKeeps: "Stanice i trase ostaju.",
            deleteIrreversible: "Brisanje se ne može poništiti.",
            panelMinimize: "Sažmi panel",
            panelClose: "Zatvori",
            electrificationAssumed: "pretpostavka za mrežu",
            electrificationSource: "izvor: {source}",
            electrificationMixedSources: "više izvora",
            remove: "Ukloni",
            deleteLineConfirm: "Obriši liniju",
            discardChangesTitle: "Odbaciti izmjene?",
            discardChangesSavedMessage: "Sve izmjene od zadnjeg spremanja bit će odbačene i vratit će se spremljena verzija. Ovo se ne može poništiti.",
            discardChangesUnsavedMessage: "Projekt nije spremljen, pa će sve trase, stanice i linije biti uklonjene. Ovo se ne može poništiti.",
            discardChangesConfirm: "Odbaci izmjene",
            discardAllConfirm: "Odbaci sve",
            profileInspectorNode: "Visinski čvor",
            profileInspectorStation: "Stanica",
            profileInspectorTerrain: "Teren {value} m",
            profileInspectorAbove: "{value} m iznad terena",
            profileInspectorBelow: "{value} m ispod terena",
            profileInspectorAtGrade: "u razini terena",
            profileInspectorLower: "Spusti za 0,1 m (Shift: 0,5 m)",
            profileInspectorRaise: "Podigni za 0,1 m (Shift: 0,5 m)",
            profileInspectorElevation: "Visina u metrima nad morem",
            profileInspectorRemoveNode: "Ukloni visinski čvor",
            profileInspectorRemoveNodeTitle: "Ukloni ovaj čvor; linija spaja susjedne",
            profileInspectorRemoveNodeFixed: "Krajnji čvorovi trase ostaju",
            profileInspectorStationMoves: "Cijeli peron pomiče se kao jedna razina",
            profileExpand: "Povećaj profil",
            profileCollapse: "Smanji profil",
        }),
    });

    // Compatibility catalogue for the current extracted UI. New code should
    // call t() or use data-i18n instead of adding another source-language
    // literal. Exact matching prevents project names and imported data from
    // being translated accidentally.
    const ENGLISH_TEXT = Object.freeze({
        'Projekt nema valjane podatke.': 'The project has no valid data.',
        'Projekt nema valjanih trasa.': 'The project has no valid tracks.',
        'Datoteka je prevelika za ovaj ZIP izvoz.': 'The file is too large for this ZIP export.',
        'Neispravan datum izvoza.': 'The export date is not valid.',
        'Ljestvica': 'Leaderboard',
        'Planer': 'Planner',
        'Info i upute': 'Help',
        'Dnevnik': 'Activity log',
        'Dnevnik sesije': 'Session log',
        'Podijeli projekt': 'Share project',
        'Odbaci izmjene': 'Discard changes',
        'Ukloni visinski čvor': 'Remove height node',
        'm n. m.': 'm a.s.l.',
        'Lijepljenje visina': 'Height snapping',
        'Završi liniju': 'Finish the line',
        'Stanovnici': 'Population',
        'Radna mjesta': 'Jobs',
        'Ostale pruge': 'Other railways',
        'Vlak': 'Rail',
        'Tramvaj': 'Tram',
        'Reljef': 'Terrain',
        'Reljef nije dostupan': 'Terrain unavailable',
        '3D preglednik': '3D viewer',
        'Protok vremena': 'Time simulation',
        'Razmaci stanica (plan)': 'Station spacing',
        'Brojke nad stanicama': 'Station demand labels',
        'Vrijeme hodanja:': 'Walking time:',
        'isklj.': 'off',
        'Širina kolosijeka:': 'Track gauge:',
        '🚝 Jednotračna željeznica': '🚝 Monorail',
        '🚊 Uskotračna (1000 mm)': '🚊 Metre gauge (1000 mm)',
        '🚇 Normalna (1435 mm)': '🚇 Standard gauge (1435 mm)',
        'Cijena za površinu; visinu trase uređujete u visinskom profilu odabrane trase.': 'Surface alignment price; edit the track\'s height in the selected track\'s elevation profile.',
        'Obriši': 'Delete',
        'Zatvori': 'Close',
        'Doseg pjesaka': 'Walking catchment',
        'Doseg pješaka': 'Walking catchment',
        'Stanovnika u dosegu': 'Population reached',
        'Radnih mjesta u dosegu': 'Jobs reached',
        'Trase': 'Tracks',
        'Linije': 'Lines',
        'Sazetak': 'Summary',
        'Sažetak': 'Summary',
        'Ukupna duljina:': 'Total length:',
        'Ukupna cijena:': 'Total cost:',
        'Stanica:': 'Stations:',
        'Stanica': 'Stations',
        'Stanovnika u dosegu:': 'Population reached:',
        'Stan. s više stanica:': 'Population served by multiple stations:',
        'Radnih mjesta u dosegu:': 'Jobs reached:',
        'Rad. mj. s više stanica:': 'Jobs served by multiple stations:',
        'Cijena/stanovnik:': 'Cost/person:',
        'Cijena/radno mj.:': 'Cost/job:',
        'Spremi': 'Save',
        'Podijeli': 'Share',
        'Link na projekt:': 'Project link:',
        'Kopiraj': 'Copy',
        'Kopirano!': 'Copied!',
        'Slika za dijeljenje:': 'Share image:',
        'Preuzmi screenshot': 'Download screenshot',
        'Kopiraj screenshot': 'Copy screenshot',
        'Screenshot hvata trenutno vidljiv prikaz projekta, za dijeljenje po forumima i porukama.': 'The screenshot captures the currently visible project view for sharing in messages and discussions.',
        'Računam...': 'Calculating…',
        'Računam…': 'Calculating…',
        'Učitavanje...': 'Loading…',
        'Učitavam...': 'Loading…',
        'Učitavam…': 'Loading…',
        'Spremi projekt': 'Save project',
        'Naziv projekta:': 'Project name:',
        'Odustani': 'Cancel',
        'Potvrdi': 'Confirm',
        'Očisti': 'Clear',
        'Objekti na mreži': 'Structures on the network',
        'Prikaz trase': 'Track display',
        'Promijeni smjer čitanja': 'Reverse grade direction',
        'Kopiraj poveznicu na objekte i visinski profil': 'Copy link to structures and elevation profile',
        'Vrsta:': 'Type:',
        'Trasa:': 'Track:',
        'Građevina:': 'Structure:',
        'Linije:': 'Lines:',
        'Cijena:': 'Cost:',
        'Duljina:': 'Length:',
        'Visinski profil:': 'Elevation profile:',
        'Elektrifikacija:': 'Electrification:',
        'Hodanje:': 'Walking time:',
        'Stanovnika:': 'Residents:',
        'Radnih mjesta:': 'Jobs:',
        'Čeka:': 'Waiting:',
        'Opslužen:': 'Served:',
        'Vidi': 'View',
        'Dodaj liniju': 'Add line',
        'Stanica na terenu': 'At-grade station',
        'Podzemna stanica': 'Underground station',
        'Kompaktna natkrivena stanica': 'Compact covered station',
        'Stanica u otvorenom usjeku': 'Open-cut station',
        'Nadzemna stanica na vijaduktu': 'Elevated station on a viaduct',
        'Potvrda': 'Confirmation',
        'Reljef · m n. m.': 'Terrain · m above sea level',
        'Izravnaj između čvorova': 'Recalculate between nodes',
        'Vrati automatski profil': 'Restore the automatic profile',
        'Uredi visine': 'Edit heights',
        'Objekti': 'Structures',
        '3D pregled': '3D view',
        '3D pregled trase': '3D view of the route',
        'Povećaj': 'Enlarge',
        'Smanji': 'Shrink',
        'Vijadukt:': 'Viaduct:',
        'Tunel:': 'Tunnel:',
        'm iznad terena': 'm above ground',
        'm ispod terena': 'm below ground',
        'Računam visinski profil…': 'Calculating elevation profile…',
        '＋ Nova trasa': '＋ New track',
        '＋ Nova stanica': '＋ New station',
        '✎ Uredi mrežu': '✎ Edit network',
        '⚡ Uredi elektrifikaciju': '⚡ Edit electrification',
        '✓ Završi': '✓ Finish',
        '3D prikaz stanice': '3D station view',
        'Kraj linije': 'End of line',
        'Odaberite nastavak vožnje.': 'Choose where to continue.',
        'Okreni se i vrati': 'Turn around and return',
        'Nema zapisa.': 'No entries yet.',
        'Nema linija': 'No lines',
        'Doseg isključen.': 'Catchment disabled.',
        'Visina nedostupna': 'Elevation unavailable',
        'Pokušajte ponovno': 'Try again',
        'Prikaži kartu': 'Show map',
        'Učitavam okolinu…': 'Loading surroundings…',
        'Postavi cijene': 'Set prices',
        'Lokalne cijene gradnje': 'Local construction prices',
        'Vrati zadano': 'Restore defaults',
        'Spremi cijene': 'Save prices',
        'Rangirani': 'Ranked',
        'Nerangirani': 'Unranked',
        'Postojeće': 'Existing',
        'Nema projekata.': 'No projects.',
        'Mreža': 'Network',
        'Autor': 'Author',
        'Duljina': 'Length',
        'Cijena': 'Cost',
        'Broj veza': 'Transfers',
        'Stan.': 'Pop.',
        'Radna mj.': 'Jobs',
        'EUR/stan.': 'EUR/person',
        'EUR/r.mj.': 'EUR/job',
        'Popularnost': 'Popularity',
        'Dodano': 'Added',
        'Podaci': 'Data',
        'Pruga': 'Railway',
        'Oznaka': 'Code',
        'Lokacija': 'Location',
        'Stanje': 'Status',
        'Izvoz': 'Export',
        'Popis objekata': 'Structure list',
        'Računam…': 'Calculating…',
        'Bez podataka o dosegu': 'No catchment data',
        'Čeka izračun': 'Waiting for calculation',
        'Objekt': 'Structure',
        'Vrsta': 'Type',
        'Visina': 'Height',
        'Stanice': 'Stations',
        'Ravni teren': 'At grade',
        '🛤️ Ravni teren': '🛤️ At grade',
        '🏘️ Stanica': '🏘️ Station',
        'Uskotračna (1000 mm)': 'Metre gauge (1000 mm)',
        'objekata': 'structures',
        'Nema objekata.': 'No structures.',
        'Mreža još nema nijednu trasu.': 'The network does not have any tracks yet.',
        'Modul objekata nije učitan.': 'The structures module is not loaded.',
        'Nema rekonstruiranih postojećih pruga.': 'No reconstructed existing railways.',
        'Nema nerangiranih projekata.': 'No unranked projects.',
        'Kreirajte prvi!': 'Create the first one!',
        'Površinska': 'Surface',
        'površinska': '· surface',
        'podzemna': '· underground',
        'natkrivena': '· covered',
        'u usjeku': '· in cutting',
        'nadzemna': '· elevated',
        'nadzemno': 'overground',
        'podzemno': 'underground',
        'površina': 'surface',
        'nadvožnjak': 'elevated',
        'Tunel': 'Tunnel',
        'Usjek': 'Cutting',
        'Nasip': 'Embankment',
        'Vijadukt': 'Viaduct',
        'Presjedanje': 'Transfer',
        'Remiza': 'Depot',
        'dubina': 'depth',
        'visina': 'height',
        'Stacionaža': 'Chainage',
        'Duljina / količina': 'Length / quantity',
        'Jedinična cijena': 'Unit price',
        'Ukupno': 'Total',
        'Sažetak po vrsti': 'Summary by type',
        'Službeno': 'Official',
        'Vožnja km/h': 'Operating speed km/h',
        'Građevine': 'Structures',
        'Nagib': 'Grade',
        'Ovaj projekt nije moguće uređivati.': 'This project cannot be edited.',
        'Ovaj projekt nije moguće uređivati ni spremati.': 'This project cannot be edited or saved.',
        'Ne mogu dohvatiti teren za uređivanje visine.': 'Terrain could not be loaded for elevation editing.',
        'Ne mogu dohvatiti teren za preračun visine.': 'Terrain could not be loaded to recalculate the profile.',
        'Visinski profil preračunat automatski.': 'Elevation profile recalculated automatically.',
        'Prvo odaberite trasu na karti.': 'Select a track on the map first.',
        'Uređivanje elektrifikacije završeno.': 'Electrification editing finished.',
        'Linija otkazana — potrebne su barem 2 stanice.': 'Line cancelled — at least two stations are required.',
        'Linija otkazana.': 'Line cancelled.',
        'Ime stanice spremljeno.': 'Station name saved.',
        'Ime stanice uklonjeno.': 'Station name removed.',
        'Učitavanje reljefne podloge nije uspjelo.': 'Terrain layer could not be loaded.',
        'Reljefna podloga uključena — klik na kartu prikazuje nadmorsku visinu.': 'Terrain layer enabled — click the map to inspect elevation.',
        'Učitavanje željezničkih stanica nije uspjelo.': 'Railway stations could not be loaded.',
        'Ostale pruge su skrivene na karti i u 3D prikazu.': 'Other railways are hidden on the map and in 3D.',
        'Učitavanje drugih željezničkih projekata nije uspjelo.': 'Other railway projects could not be loaded.',
        'Učitavanje tramvajskih stanica nije uspjelo.': 'Tram stops could not be loaded.',
        'Odabir raspona je poništen.': 'Range selection cancelled.',
        'Otvaranje kabine nije uspjelo.': 'The cab could not be opened.',
        'Otvaranje 3D prikaza stanice nije uspjelo.': 'The station 3D view could not be opened.',
        'Otvaranje 3D šetnje nije uspjelo.': 'The 3D walk could not be opened.',
        'Kliknite bliže trasi na kojoj želite postaviti stanicu.': 'Click closer to the track where you want to place the station.',
        'Postavljam stanicu...': 'Placing station…',
        'Pričekajte prije ponovnog spremanja.': 'Please wait before saving again.',
        'Pokretanje nove trase otkazano.': 'New track cancelled.',
        'Crtanje trase isključeno.': 'Track drawing disabled.',
        'Postavljanje stanica isključeno.': 'Station placement disabled.',
        'Nema vlaka za kabinu — dodajte vlak na liniju.': 'No vehicle is available for the cab — add one to the line.',
        'Spremam projekt...': 'Saving project…',
        'Spremanje nije uspjelo.': 'Saving failed.',
        'Nespremljene promjene — spremi projekt za dijeljenje.': 'There are unsaved changes — save the project before sharing.',
        'Link kopiran u međuspremnik.': 'Link copied to the clipboard.',
        'Kopiranje linka nije uspjelo.': 'The link could not be copied.',
        'Učitavam projekt...': 'Loading project…',
        'Učitavam projekt i ponovno računam doseg stanica...': 'Loading project and recalculating station catchments…',
    });

    const ENGLISH_ATTRIBUTES = Object.freeze({
        'Crtanje i uređivanje mreže': 'Drawing and editing the network',
        'Uredi visine ove trase: povlačenje čvorova i stanica u profilu': 'Edit this track\'s heights: drag nodes and stations in the profile',
        'Ukloni sve ručno postavljene visine; korak se može poništiti': 'Remove every height set by hand; the step can be undone',
        'Otvori/zatvori izbornik': 'Open/close menu',
        'Spremite projekt da biste ga otvorili u 3D pregledniku': 'Save the project before opening it in the 3D viewer',
        'Zatvori info prozor': 'Close help',
        'Odabrani objekt': 'Selected object',
        'Zatvori dnevnik': 'Close activity log',
        'Zatvori popis objekata': 'Close structures list',
        'Popis objekata na mreži': 'List structures on the network',
        'Postavke lijepljenja visina': 'Elevation snapping settings',
        'Zatvori postavke': 'Close settings',
        'Povećaj profil': 'Enlarge the profile',
        'Spusti za 0,1 m (Shift: 0,5 m)': 'Lower by 0.1 m (Shift: 0.5 m)',
        'Podigni za 0,1 m (Shift: 0,5 m)': 'Raise by 0.1 m (Shift: 0.5 m)',
        'Visina u metrima nad morem': 'Height in metres above sea level',
        'Zatvori: okreni se i vrati': 'Close: turn back',
        'Postojeća željeznička stanica': 'Existing railway station',
        'Postojeća tramvajska stanica': 'Existing tram stop',
        'Alati za uređivanje mreže': 'Network editing tools',
        'Dodavanje': 'Add',
        'Uređivanje': 'Edit',
        'Odaberite širinu kolosijeka': 'Choose track gauge',
        'Uskotračna (1000 mm)': 'Metre gauge (1000 mm)',
        'Normalna (1435 mm)': 'Standard gauge (1435 mm)',
        'Nova uskotračna trasa, 1000 milimetara': 'New metre-gauge track, 1000 millimetres',
        'Nova trasa normalne širine, 1435 milimetara': 'New standard-gauge track, 1435 millimetres',
        'Zatvori 3D prikaz': 'Close 3D view',
        'Ljestvica projekata': 'Project leaderboard',
        'Postojeće pruge': 'Existing railways',
        'Vrati na cijenu iz modela': 'Restore model price',
        'Ručno upisana cijena — klik za izmjenu': 'Manual price — click to edit',
        'Klik za ručni upis cijene': 'Click to enter a manual price',
        'Prikaži na karti': 'Show on map',
    });

    const ENGLISH_INFO_HTML = `
        <section>
            <h4>Design a network</h4>
            <ol>
                <li>Click the map to inspect the <strong>walking catchment</strong> from a location.</li>
                <li>Open the editing tools and start a <strong>new track</strong>.</li>
                <li>Add alignment nodes; the <strong>work bar</strong> at the bottom undoes, redoes and finishes, as does a double click. On a phone, move the map under the cross and tap “Add point”.</li>
                <li>Click near a track to <strong>place a station</strong>; drag it along the alignment to reposition it.</li>
                <li>Select a track to see its height profile; “Edit” opens its nodes on the map and its heights in the profile together, with one undo history and one “Done”.</li>
                <li>Create a <strong>service line</strong> at a depot and select the stations it serves.</li>
                <li>Add vehicles from the line popup to put more trains on it.</li>
            </ol>
        </section>
        <section>
            <h4>Terrain and civil engineering</h4>
            <p>The map is a 2D editing surface backed by 3D terrain and vertical alignment data. The profile editor shows chainage, ground elevation, designed grade, tunnels, cuttings, embankments and viaducts.</p>
            <p>Terrain quality depends on the selected city provider. Global DEM results are preliminary; local LiDAR or bare-earth DTM sources can provide engineering-grade detail where available.</p>
        </section>
        <section id="parcelHelp" hidden>
            <h4>Walking catchment and parcels</h4>
            <p>Residents include registered voters and estimated children. Jobs are estimated from building use and floor area.</p>
            <p data-coverage hidden></p>
            <p>Each owner is counted once across the walking area. ≈ means that records without a tax ID were matched by name. When names coincide the count can be approximate.</p>
            <h5>How parcels are counted</h5>
            <p>Count includes every parcel with any area inside the boundary. Area includes only the part inside. The owner-count bands overlap. Only parcels owned entirely by individuals, companies or public bodies count in the corresponding ownership category.</p>
            <p>Parcels with missing ownership records still count in the total. Sources include the cadastre and land register.</p>
        </section>
        <section>
            <h4>Trains and 3D</h4>
            <p>Service begins automatically when a line has vehicles. Passenger demand follows the time of day and the population and jobs reached by each station.</p>
            <ul>
                <li>The <strong>play button</strong> in the upper left corner starts and stops time. The slower speeds are for watching trains; at the faster ones years pass.</li>
                <li><strong>Station demand labels</strong> compare offered capacity with waiting passengers.</li>
                <li><strong>3D view</strong> opens the same designed network in Station3D for walking, riding and infrastructure inspection.</li>
            </ul>
        </section>
        <section>
            <h4>Build it with a budget</h4>
            <p>In the <strong>Play</strong> tab you can start a game with a city budget. What you drew becomes a plan, dashed on the map. Click the stations of a section and build it; fares, loans and city land pay for the next one. Draw more whenever you like.</p>
            <p><strong>Section cost</strong> in the Draw tab shows what any part of the network costs, with or without a game.</p>
        </section>
        <section>
            <h4>Data and availability</h4>
            <p>Each city manifest declares its routing, terrain, demand, reference-transit, persistence and 3D providers. Controls are hidden when the selected deployment does not provide the underlying data or service.</p>
            <ul>
                <li><a href="https://www.openstreetmap.org/" target="_blank" rel="noopener"><strong>OpenStreetMap</strong></a> provides the base map and open geographic data.</li>
                <li><a href="https://github.com/valhalla/valhalla" target="_blank" rel="noopener"><strong>Valhalla</strong></a> can provide walking catchments.</li>
                <li><a href="https://leafletjs.com/" target="_blank" rel="noopener"><strong>Leaflet</strong></a> powers the map editor.</li>
                <li><a href="https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM" target="_blank" rel="noopener"><strong>Copernicus DEM</strong></a> provides the default global terrain baseline.</li>
            </ul>
        </section>
        <section>
            <h4>Save and share</h4>
            <p>When persistence is available, save a proposal, compare it on the leaderboard, and share a direct project link or screenshot.</p>
        </section>`;

    const CROATIAN_INFO_HTML = `
        <section>
            <h4>Projektiranje mreže</h4>
            <ol>
                <li>Kliknite kartu za provjeru <strong>pješačkog dosega</strong> lokacije.</li>
                <li>Otvorite alate za uređivanje i započnite <strong>novu trasu</strong>.</li>
                <li>Dodajte čvorove trase; <strong>radna traka</strong> pri dnu poništava, ponavlja i završava, kao i dvostruki klik. Na mobitelu pomaknite kartu pod križić i dodirnite „Dodaj točku”.</li>
                <li>Kliknite blizu trase za <strong>postavljanje stanice</strong>; povlačenjem je pomičete po trasi.</li>
                <li>Odaberite trasu za pregled visinskog profila; „Uredi” otvara njezine čvorove na karti i visine u profilu zajedno, s jednim poništavanjem i jednim „Gotovo”.</li>
                <li>Na remizi izradite <strong>liniju</strong> i odaberite stanice koje poslužuje.</li>
                <li>Dodajte vozila kroz prozor linije ako želite više vlakova.</li>
            </ol>
        </section>
        <section>
            <h4>Teren i građevinski objekti</h4>
            <p>Karta je 2D radna površina oslonjena na 3D teren i podatke o visinskom vođenju. Uređivač profila prikazuje stacionažu, visinu terena, projektirani nagib, tunele, usjeke, nasipe i vijadukte.</p>
            <p>Kvaliteta terena ovisi o pružatelju odabranog grada. Rezultati globalnog DEM-a preliminarni su; lokalni LiDAR ili DTM mogu dati detaljnije rezultate gdje su dostupni.</p>
        </section>
        <section id="parcelHelp" hidden>
            <h4>Pješački doseg i parcele</h4>
            <p>Broj stanovnika obuhvaća birače i procijenjeni broj djece. Broj radnih mjesta procjenjuje se prema namjeni i površini prostora u zgradama.</p>
            <p data-coverage hidden></p>
            <p>Svakog vlasnika brojimo jednom na cijelom području dosega. Znak ≈ označava procjenu. Bez OIB-a vlasnike razlikujemo po imenu pa su moguća odstupanja.</p>
            <h5>Kako se računaju parcele</h5>
            <p>Broji se svaka parcela koja je barem dijelom u dosegu hodanja. Površina obuhvaća samo dio u dosegu. Skupine prema broju vlasnika preklapaju se. U skupine prema vrsti vlasnika ulaze samo parcele koje su u cijelosti u vlasništvu fizičkih osoba, tvrtki ili javnih tijela.</p>
            <p>Parcele bez podataka o vlasništvu ulaze u ukupan broj i površinu. Izvori su katastar i zemljišne knjige.</p>
        </section>
        <section>
            <h4>Vlakovi i 3D</h4>
            <p>Promet počinje automatski kada linija ima vozila. Potražnja ovisi o dobu dana te broju stanovnika i radnih mjesta u dosegu stanica.</p>
            <ul>
                <li><strong>Tipka za pokretanje</strong> gore lijevo pokreće i zaustavlja vrijeme. Sporije brzine služe za gledanje vlakova, a pri bržima prolaze godine.</li>
                <li><strong>Brojke nad stanicama</strong> uspoređuju ponuđeni kapacitet s putnicima koji čekaju.</li>
                <li><strong>3D prikaz</strong> otvara istu projektiranu mrežu u Station3D-u za šetnju, vožnju i pregled infrastrukture.</li>
            </ul>
        </section>
        <section>
            <h4>Gradnja s proračunom</h4>
            <p>U kartici <strong>Igra</strong> možete početi igru s gradskim proračunom. Nacrtano postaje plan, na karti isprekidan. Kliknite stanice jedne dionice i izgradite je; sljedeću plaćaju karte, krediti i gradsko zemljište. Crtati možete u svakom trenutku.</p>
            <p><strong>Cijena dionice</strong> u kartici Crtanje pokazuje koliko stoji bilo koji dio mreže, s igrom ili bez nje.</p>
        </section>
        <section>
            <h4>Podaci i dostupnost</h4>
            <p>Manifest grada određuje pružatelje usmjeravanja, terena, potražnje, referentnog prijevoza, spremanja i 3D prikaza. Kontrole su skrivene kada odabrana instalacija nema potrebne podatke ili uslugu.</p>
            <ul>
                <li><a href="https://www.openstreetmap.org/" target="_blank" rel="noopener"><strong>OpenStreetMap</strong></a> pruža osnovnu kartu i otvorene geografske podatke.</li>
                <li><a href="https://github.com/valhalla/valhalla" target="_blank" rel="noopener"><strong>Valhalla</strong></a> može računati pješačke dosege.</li>
                <li><a href="https://leafletjs.com/" target="_blank" rel="noopener"><strong>Leaflet</strong></a> pokreće uređivač karte.</li>
                <li><a href="https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM" target="_blank" rel="noopener"><strong>Copernicus DEM</strong></a> pruža zadanu globalnu terensku podlogu.</li>
            </ul>
        </section>
        <section>
            <h4>Spremanje i dijeljenje</h4>
            <p>Kada je spremanje dostupno, spremite prijedlog, usporedite ga na ljestvici i podijelite izravnu poveznicu ili snimku zaslona.</p>
        </section>`;

    const ENGLISH_LEADERBOARD_NOTE = `Click a column heading to sort and click again to reverse the order.
        Lower cost metrics rank better, while popularity is the difference between positive and negative votes.
        Click a row to open the project on the map. Download ZIP exports tracks and stations as 3D GeoJSON,
        with service lines and connections as JSON.
        When resident or job estimates change, the leaderboard updates in the background.
        The previous results stay visible until the calculation finishes. By default, every ranked project is
        calculated for a 10-minute walk; use the slider to recalculate the whole leaderboard for another walking
        time. Catchment on the map uses the selected walking time. Both views count overlaps only once.`;

    function normalizeLanguage(value) {
        const language = String(value || '').trim().toLowerCase().split('-')[0];
        return SUPPORTED_LANGUAGES.includes(language) ? language : null;
    }

    function detectLanguage({ search = '', stored = null, languages = [] } = {}) {
        const queryLanguage = normalizeLanguage(new URLSearchParams(String(search)).get('lang'));
        if (queryLanguage) return queryLanguage;
        const storedLanguage = normalizeLanguage(stored);
        if (storedLanguage) return storedLanguage;
        return Array.from(languages || []).some(language => normalizeLanguage(language) === 'hr') ? 'hr' : 'en';
    }

    function interpolate(template, variables = {}) {
        return String(template).replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key) => (
            Object.prototype.hasOwnProperty.call(variables, key) ? String(variables[key]) : match
        ));
    }

    function safeStoredLanguage() {
        try {
            return root.localStorage?.getItem(STORAGE_KEY) || null;
        } catch {
            return null;
        }
    }

    const currentLanguage = detectLanguage({
        search: root.location?.search || '',
        stored: safeStoredLanguage(),
        languages: root.navigator?.languages || [root.navigator?.language].filter(Boolean),
    });

    function t(key, variables) {
        const template = MESSAGES[currentLanguage]?.[key] || MESSAGES.en[key] || key;
        return interpolate(template, variables);
    }

    function formatDecimal(value, digits, language = currentLanguage) {
        const fixed = Number(value).toFixed(digits);
        return language === 'hr' ? fixed.replace('.', ',') : fixed;
    }

    function translateText(value, language = currentLanguage) {
        if (language !== 'en') return String(value ?? '');
        const input = String(value ?? '');
        const match = input.match(/^(\s*)([\s\S]*?)(\s*)$/);
        const leading = match?.[1] || '';
        const text = match?.[2] || input;
        const trailing = match?.[3] || '';
        let translated = ENGLISH_TEXT[text];
        if (!translated) {
            translated = text
                .replace(/^← Planer$/, '← Planner')
                .replace(/^Ljestvica \((\d+)\)$/, 'Leaderboard ($1)')
                .replace(/^(Stanica na terenu|Podzemna stanica|Kompaktna natkrivena stanica|Stanica u otvorenom usjeku|Nadzemna stanica na vijaduktu)(?= · )/, label => ENGLISH_TEXT[label])
                .replace(/^Trasa (\d+)/, 'Track $1')
                .replace(/^Linija (\d+)/, 'Line $1')
                .replace(/^Stanica (\d+)/, 'Station $1')
                .replace(/^Objekti — (.+)$/, 'Structures — $1')
                .replace(/^Ukupno (\d+) objek(?:t|ta|ata)$/, 'Total $1 structures')
                .replace(/^(\d+) objek(?:t|ta|ata)$/, '$1 structures')
                .replace(/^\((\d+) dionic(?:a|e)\)$/, (_, count) => `(${count} ${Number(count) === 1 ? 'segment' : 'segments'})`)
                .replace(/^(🛤️ )?Ravni teren \((\d+) dionic(?:a|e)\)$/, '$1At grade ($2 segments)')
                .replace(/^(🏘️ )?Stanica ×(\d+)$/, '$1Stations ×$2')
                .replace(/^(🏘️ )?Stanica surface$/, '$1Station · surface')
                .replace(/Uskotračna \(1000 mm\)/g, 'Metre gauge (1000 mm)')
                .replace(/\(bez uzdužnog profila — samo tunel\/teren\/vijadukt\)/g, '(no vertical profile — tunnel/surface/viaduct only)')
                .replace(/^Cijene su izvedene iz cjenika:[\s\S]*$/, 'Costs are derived from the price model: base surface-track cost × structure-type multiplier. Stations are counted in addition to the structure beneath them, so total structure length can exceed network length.')
                .replace(/^Cijenu svakog objekta možete kliknuti[\s\S]*$/, 'Click any structure cost to enter it manually — not every viaduct costs the same. Manual prices are stored only in this browser (localStorage) and are not sent to the server.')
                .replace(/^Nastavi: /, 'Continue: ')
                .replace(/^Računam doseg za (\d+) min hodanja\.\.\.$/, 'Calculating a $1-minute walking catchment…')
                .replace(/^Doseg prikazan: (\d+) min hodanja\.$/, '$1-minute walking catchment shown.')
                .replace(/^Trasa produžena: ([\d.,]+ km)$/, 'Track extended: $1')
                .replace(/^Trasa spojena skretnicom: ([\d.,]+ km)$/, 'Track connected with a switch: $1')
                .replace(/^Otvorena kabina na liniji (.+)\.$/, 'Cab opened on line $1.')
                .replace(/^Prikazano (.+) postojećih tramvajskih stanica\.$/, '$1 existing tram stops shown.')
                .replace(/^Projekt ["“](.+)["”] učitan\.$/, 'Project “$1” loaded.')
                .replace(/^Glasaj pozitivno za (.+)$/, 'Upvote $1')
                .replace(/^Glasaj negativno za (.+)$/, 'Downvote $1')
                .replace(/^Preuzmi podatke projekta (.+)$/, 'Download project data for $1')
                .replace(/^(\d+)\. mjesto$/, 'Rank $1');
        }
        return `${leading}${translated}${trailing}`;
    }

    function translateElement(element) {
        if (!element || currentLanguage !== 'en' || element.closest?.('[data-i18n-skip]')) return;
        for (const attribute of ['title', 'aria-label', 'placeholder']) {
            const value = element.getAttribute?.(attribute);
            if (!value) continue;
            const translated = ENGLISH_ATTRIBUTES[value] || translateText(value, 'en');
            if (translated !== value) element.setAttribute(attribute, translated);
        }
    }

    function translateSpecialContent(element) {
        if (!element?.matches?.('.civil-objects-disclaimer')) return;
        const text = element.textContent.trim();
        if (text.startsWith('Cijene su izvedene iz cjenika:')) {
            element.textContent = 'Costs are derived from the price model: base surface-track cost × structure-type multiplier. '
                + 'Stations are counted in addition to the structure beneath them, so total structure length can exceed network length.';
        } else if (text.startsWith('Cijenu svakog objekta možete kliknuti')) {
            element.textContent = 'Click any structure cost to enter it manually — not every viaduct costs the same. '
                + 'Manual prices are stored only in this browser (localStorage) and are not sent to the server.';
        }
    }

    function translateTree(node, documentRef) {
        if (!node || currentLanguage !== 'en') return;
        if (node.nodeType === 3) {
            if (node.parentElement?.closest('script, style, template, [data-i18n-skip]')) return;
            const translated = translateText(node.nodeValue, 'en');
            if (translated !== node.nodeValue) node.nodeValue = translated;
            return;
        }
        if (node.nodeType !== 1 && node.nodeType !== 9 && node.nodeType !== 11) return;
        if (node.nodeType === 1) {
            translateSpecialContent(node);
            translateElement(node);
        }
        for (const element of node.querySelectorAll?.('.civil-objects-disclaimer') || []) {
            translateSpecialContent(element);
        }
        const walker = documentRef.createTreeWalker(node, root.NodeFilter?.SHOW_TEXT || 4);
        const textNodes = [];
        while (walker.nextNode()) textNodes.push(walker.currentNode);
        for (const textNode of textNodes) translateTree(textNode, documentRef);
        for (const element of node.querySelectorAll?.('[title], [aria-label], [placeholder]') || []) {
            translateElement(element);
        }
    }

    function withLanguage(href, language = currentLanguage, base = root.location?.href || 'http://localhost/') {
        const url = new URL(href, base);
        url.searchParams.set('lang', normalizeLanguage(language) || 'en');
        return url.href;
    }

    function decorateInternalLinks(documentRef) {
        for (const link of documentRef.querySelectorAll('a[href]')) {
            const raw = link.getAttribute('href');
            if (!raw || raw.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(raw)) continue;
            const url = new URL(raw, root.location?.href || 'http://localhost/');
            url.searchParams.set('lang', currentLanguage);
            const next = `${url.pathname.split('/').pop() || ''}${url.search}${url.hash}`;
            if (next !== raw) link.setAttribute('href', next);
        }
    }

    function renderLanguageControls(documentRef) {
        for (const control of documentRef.querySelectorAll('[data-language]')) {
            const language = normalizeLanguage(control.dataset.language);
            const active = language === currentLanguage;
            const labels = currentLanguage === 'hr'
                ? { en: 'Koristi engleski', hr: 'Koristi hrvatski' }
                : { en: 'Use English', hr: 'Switch to Croatian' };
            control.classList.toggle('active', active);
            control.setAttribute('aria-pressed', String(active));
            control.setAttribute('aria-label', labels[language] || language);
            control.addEventListener('click', () => {
                if (!language || active) return;
                try {
                    root.localStorage?.setItem(STORAGE_KEY, language);
                } catch {
                    // The URL remains a complete, shareable override when storage is unavailable.
                }
                root.location.assign(withLanguage(root.location.href, language));
            });
        }
    }

    function applyDocument(documentRef = root.document) {
        if (!documentRef) return;
        documentRef.documentElement.lang = currentLanguage;
        const info = documentRef.querySelector('.info-modal-content');
        if (info) info.innerHTML = currentLanguage === 'hr' ? CROATIAN_INFO_HTML : ENGLISH_INFO_HTML;
        if (currentLanguage === 'en') {
            const note = documentRef.querySelector('.methodology-note');
            if (note) note.textContent = ENGLISH_LEADERBOARD_NOTE;
            const profileHint = documentRef.querySelector('.elevation-dock-settings-hint');
            if (profileHint) {
                profileHint.textContent = 'Typical values: viaduct +6 m (road clearance plus structure). '
                    + 'Tunnel −8 m allows for the tunnel envelope and cover. Shallower alignments are '
                    + 'treated as open cuttings. Hold Shift while dragging to bypass snapping.';
            }
            const objectsHint = documentRef.querySelector('.civil-objects-hint');
            if (objectsHint) {
                objectsHint.textContent = 'Click a column heading to sort, or a row to locate the structure on the map.';
            }
            const pricesNote = documentRef.querySelector('#pricesModalTitle + p');
            if (pricesNote) {
                pricesNote.textContent = 'These prices apply only in this browser. Saving recalculates the leaderboard '
                    + 'locally without changing server data.';
            }
            translateTree(documentRef.body, documentRef);
        }
        for (const element of documentRef.querySelectorAll('[data-i18n]')) {
            element.textContent = t(element.dataset.i18n);
        }
        decorateInternalLinks(documentRef);
        renderLanguageControls(documentRef);
        documentRef.documentElement.classList.remove('i18n-pending');
    }

    function observe(documentRef = root.document) {
        if (!documentRef || !root.MutationObserver) return null;
        const observer = new root.MutationObserver(records => {
            for (const record of records) {
                for (const node of record.addedNodes || []) translateTree(node, documentRef);
            }
        });
        observer.observe(documentRef.body, {
            subtree: true,
            childList: true,
        });
        return observer;
    }

    function boot(documentRef = root.document) {
        applyDocument(documentRef);
        return observe(documentRef);
    }

    return Object.freeze({
        STORAGE_KEY,
        SUPPORTED_LANGUAGES,
        currentLanguage,
        locale: currentLanguage === 'hr' ? 'hr-HR' : 'en',
        boot,
        detectLanguage,
        formatDecimal,
        interpolate,
        normalizeLanguage,
        t,
        translateText,
        withLanguage,
    });
});
