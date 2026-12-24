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

The Zagreb pack ships no datasets. Today's trams and trains come from the
planner API ([provider-contracts.md](docs/provider-contracts.md#todays-trams-and-trains)),
whose operator must keep these terms:

| Endpoint | Source | Terms |
| --- | --- | --- |
| `/api/transit/tram-tracks`, `/api/transit/rail-tracks` | OpenStreetMap | ODbL 1.0; © OpenStreetMap contributors |
| `/api/transit/tram-stops` | ZET GTFS static feed | [Open Licence – The Republic of Croatia](https://data.gov.hr/otvorena-dozvola); source notice at [ZET](https://www.zet.hr/preuzimanja/odredbe/datoteke-u-gtfs-formatu/669) |
| `/api/transit/tram-paths` | Derived from OSM track geometry and ZET stops and timetable | ODbL 1.0 plus the ZET Open Licence notice above |
| `/api/transit/tram-switch-rules` | Project-authored routing decisions keyed to OSM track geometry | ODbL 1.0, as part of the derived track database |
| `/api/transit/rail-trips` | HŽPP GTFS timetable | [HŽPP publishes the feed](https://hzpp.hr/hr/vozni-red); free reuse permission was confirmed directly with HŽPP and the correspondence is retained privately by the project maintainer |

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
