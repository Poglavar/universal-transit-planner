# Third-party notices and data provenance

The repository's MIT licence covers the project code, documentation and
project-authored documentation media. It does not replace the licences of
dependencies, provider data or city-pack datasets listed below.

## Browser and server dependencies

The build copies browser distributions from installed packages. Their package
versions are pinned in `package-lock.json` and retain their own licences.

| Package | Licence |
| --- | --- |
| Leaflet | BSD-2-Clause |
| Leaflet.heat | BSD-2-Clause |
| Turf | MIT |
| html2canvas | MIT |
| GeoTIFF.js | MIT |
| Station3D | MIT; packaged media retain the terms in Station3D's own `THIRD_PARTY_NOTICES.md` |

## Global providers

| Provider | Use | Terms and attribution |
| --- | --- | --- |
| OpenStreetMap | Default basemap and geographic source data | © OpenStreetMap contributors, [ODbL 1.0](https://www.openstreetmap.org/copyright). |
| Copernicus DEM GLO-30/GLO-90 | Default global surface-height provider | Copernicus WorldDEM free licence and the product notice linked from `config/cities/example.json`; see `docs/terrain-providers.md`. |

## Zagreb compatibility data

The following datasets are compatibility-pack inputs, not MIT-licensed project
code. The repository itself is the machine-readable offer for the checked-in
derived extracts.

| Files | Source | Terms | Release status |
| --- | --- | --- | --- |
| `city-packs/zagreb/data/zagreb_rail_tracks.geojson` | OpenStreetMap rail ways | ODbL 1.0; © OpenStreetMap contributors | Cleared with attribution |
| `city-packs/zagreb/data/zagreb_tram_segments_osm.json` | Derived from OSM track geometry and ZET stop/schedule inputs | ODbL 1.0 plus the ZET Open Licence notice below | Cleared with attribution |
| `city-packs/zagreb/data/zagreb_tram_switch_rules.json` | Project-authored routing decisions keyed to OSM track geometry | Distributed as part of the ODbL-derived Zagreb track database | Cleared with attribution |
| `city-packs/zagreb/data/zagreb_tram_stops.json` | ZET GTFS static feed | [Open Licence – The Republic of Croatia](https://data.gov.hr/otvorena-dozvola); source notice at [ZET](https://www.zet.hr/preuzimanja/odredbe/datoteke-u-gtfs-formatu/669) | Cleared with attribution |
| `city-packs/zagreb/data/zagreb_rail_schedule.json` | HŽPP GTFS timetable | [HŽPP publishes the feed](https://hzpp.hr/hr/vozni-red); free reuse permission was confirmed directly with HŽPP and the correspondence is retained privately by the project maintainer | Cleared by direct permission |
| `city-packs/zagreb/data/zagreb_demand_cells.json` | Project-made estimates of residents and jobs per building (cadastre-data), summed to 500 m squares by `city-packs/zagreb/build-demand-cells.mjs`; squares with fewer than 100 are left out, and no building, address or person is in the file | Project-authored aggregate | Cleared |

Five of these files are the ones the pack's simulators request: the rail tracks,
the tram stops, the OSM tram segments, the switch rules and the rail schedule
(OSM tram tracks are served from the PostgreSQL-backed `/api/transit/tram-tracks`
endpoint). They are byte copies of the files the
zagreb-isochrone repository builds and publishes (its `website/` and
`website/json/` folders); `city-packs/zagreb/refresh-data.mjs` holds the
mapping. To refresh them from a checkout such as `../zagreb-isochrone`, run
`node city-packs/zagreb/refresh-data.mjs --from ../zagreb-isochrone --check`
to see which differ, then the same with `--write` to copy them and record the
source commit and each file's sha256 and size in
`city-packs/zagreb/data-source.json`. `--write` refuses when the source has
uncommitted changes in those files. `test/city-pack-data-receipt.test.mjs`
fails when a bundled file no longer matches that receipt, so a hand edit is
caught. On the production site these five files are served by the web server
straight from zagreb-isochrone's published files, not from this
planner's copies: rolling the planner back does not roll the production data
back, and a change to the format of any of the five needs both repositories
changed and released together. The two `_gtfs` files are not refreshed by the
script, and neither is `zagreb_demand_cells.json`, which the planner serves
itself.

The MIT-licensed railway object-browser implementation lives under
`city-packs/zagreb/object-browser/`. Its HŽ/OSM comparison extracts and
saved-project reconstruction export are deployment-supplied and are not
redistributed by this repository. A deployment must configure cleared dataset
URLs in `objectBrowser.datasets`.

Zagreb's DGU terrain data is accessed only by the maintainer's existing
deployment and is not redistributed by this repository. DGU approved that
deployment separately. The approval does not make the terrain data reusable:
every other use or deployment must obtain its own approval from DGU. The
planner, terrain-provider interfaces and integration code are project-authored
MIT code and may be reused independently of the DGU data.

Station details in the Zagreb deployment use parcel outlines and land-register
ownership records from [Uređena zemlja](https://oss.uredjenazemlja.hr/). The
planner receives only totals for the walking area. It does not redistribute
parcel records or owner identities.

Zagreb's planned buildings (`station3d.worldProfile.plannedBuildings`, shown by
a `?future=1` walk) are requested at run time from the maintainer's deployment
and are not redistributed by this repository. Their outlines are the building
outlines of permits published in ISPU by the Ministry of Physical Planning,
Construction and State Assets. Their heights are estimates made by that
deployment from the storeys or floor area the permit states, or from published
renders.

`city-packs/zagreb/zagreb-logo.svg` and
`city-packs/zagreb/zagreb-prijevoz-logo.svg` are project-authored media created
by the project maintainer and released under the repository's MIT licence. The
first brands the planner shell; the second brands its Station3D loading screen.

## Documentation media

The screenshots and Šibenik animation under `docs/images/` were captured by
the project maintainer from the planner and Station3D. They are project-authored
documentation media under MIT. Visible or rendered OpenStreetMap-derived
content retains the attribution above. Capture details and reproducible links
are in `docs/images/README.md`.
