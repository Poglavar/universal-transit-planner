# City manifest

`config/cities/<id>.json` selects the deployment’s city and provider stack.
`TRANSIT_CITY=<id> npm run build` validates the manifest and capability/provider
relationships, then emits a single-city `dist/` build and its generated runtime
configuration. With no `TRANSIT_CITY`, the portable `example` manifest is used.

Its stable core is:

- `id`, `name`, `center`, `bounds`;
- `locale`, `timezone`, `currency`, `units`;
- `providers` and `features`;
- visible `attributions`, each with a `name` and optional source/licence links;
- `dataRevision`;
- optional Station3D world profile and static compatibility datasets.

`station3d.loadingScreen` may provide a product-owned logo and colour palette
for the engine's shared loading layout. Logo paths resolve from the built page,
so city-pack assets must ship with the selected deployment.

A feature flag describes honest availability, not UI preference. If `jobs` is
false, the interface must hide or mark job metrics unavailable. A provider must
not return zero to make a feature appear supported.

Every manifest declares all capability flags: `routing`, `terrain`,
`terrainTiles`, `population`, `jobs`, `referenceTransit`, `referenceRail`,
`station3d`, `persistence` and `campaigns`. The last is always `false`.
`terrainTiles` describes the optional rendered Leaflet overlay and may remain
false while point/profile/grid terrain is fully available. Enabling a
capability without its provider, static dataset or world profile fails the
build.

`config/cities/example.json` is the minimal portable fixture. It enables the
implemented Copernicus GLO-30 provider through `/api`, with GLO-90 fallback.
Its `providerOperations.terrain` declaration makes the required five
operations explicit and leaves optional rendered tiles disabled.
`terrainReference` declares the canonical horizontal/vertical reference,
surface type, unit and revision used to invalidate saved derived profiles.

## Provider families

| Provider | Core operation |
| --- | --- |
| routing | walking/transit isochrone for an origin and duration |
| terrain | metadata, coverage, point, profile, grid and optional tiles |
| population | aggregate a versioned population surface inside a polygon |
| jobs/activity | optional aggregate; never inferred from population |
| reference transit | GTFS stops, routes and shapes; optional realtime |
| world | roads, buildings, water and decoration for Station3D |
| persistence | save, load, list and compare versioned projects |

The Zagreb manifest is the compatibility reference, not the universal default.
See [provider-contracts.md](provider-contracts.md) for operation and result
requirements.

## Optional city pack

`cityPack.prePlanner` and `cityPack.simulation` list safe relative JavaScript
paths inside `city-packs/<city-id>/`. The build copies only the selected pack to
`dist/city-pack/`. Pre-planner scripts may install a richer prepared-area
registry before the generic manifest registry runs; simulation scripts load
after the planner composition root. Core HTML must never name a pack script or
dataset directly.

`cityPack.publicAssets` can expose optional city-pack pages and their code at
safe relative output paths. It is intended for small companion tools such as
the Zagreb railway object browser. Dataset URLs remain manifest configuration;
the build does not imply permission to redistribute a deployment's source data.

`proposalViewers` optionally lists the 3D viewers a proposal can be opened in,
in order of preference: `{ "id", "path", "localUrl", "bounds", "embedQuery" }`.
The planner uses the first whose `bounds` hold every track corner and station
of the proposal; a viewer without `bounds` covers everything, so it goes last.
The 3D button of a saved proposal opens `<viewer>/?projekt=<id>`, and the live
3D panel beside the elevation stripe frames `<viewer>/?embed=1` (plus
`embedQuery`) and drives it with the messages of the relief viewer's embed
contract (`reljef:project`, `reljef:focus`, answered by `reljef:ready`).
`path` is the viewer's address from the site root, since a viewer is a sibling
of the planner on the deployed host and not something under its base path;
`localUrl` is its own development server, used only from a localhost page.
`bounds` restate the area the viewer has ground for and must be kept in step
with it: the Zagreb 3D city map's are the bounds of its building release. A
city that lists no viewer shows neither control. A proposal that no listed
viewer holds has none: both controls are disabled, with a tooltip pointing to
the planner's own 3D (Zagreb lists only its city map, so a line leaving the
city cannot be opened there).

Deployment builds can set `TRANSIT_ASSET_BASE_PATH`, `TRANSIT_PUBLIC_URL`,
`TRANSIT_API_BASE_URL`, `TRANSIT_VALHALLA_ISOCHRONE_URL` and
`TRANSIT_EXTERNAL_EXPLORER_URL`. The generated deployment config keeps an
artifact's asset namespace separate from sibling products and lets legacy
explorer links hand off without embedding campaign code in the planner.

Local static-data URLs in the manifest point at `city-pack/data/...`. Network
defaults such as electrification, API compatibility field names and provider
labels are manifest data rather than branches on `city.id`.

`station3d.loadingScreen` optionally gives the shared Station3D loading page a
city/product `logoUrl` and three palette values: `background`, `foreground` and
`accent`. The engine keeps a neutral unbranded default. A local logo belongs in
the selected city pack and is copied with that pack; other consumers should
supply their own identity rather than modifying the shared Station3D shell.

`station3d.worldProfile.plannedBuildings` optionally offers buildings that will
be built: `{ "endpoint": "<path below the planner API base>", "radiusM": 1500 }`.
A walk link with `future=1` then shows those around its start in place of what
stands on their plots. The endpoint answers `?bbox=…` with a GeoJSON
`FeatureCollection` of building outlines carrying `properties.height_m`; see
Station3D's provider contract. Without the field, `future=1` changes nothing.
