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

An optional `branding.feedback` supplies HTTPS links to the issue form (`form`)
and its JSON endpoint (`api` with link relation `rel`). The help dialog can
also link to a separate `cabForm` for direct cab rides.

`station3d.loadingScreen` may provide a product-owned logo and colour palette
for the engine's shared loading layout. Logo paths resolve from the built page,
so city-pack assets must ship with the selected deployment.

A feature flag describes honest availability, not UI preference. If `jobs` is
false, the interface must hide or mark job metrics unavailable. A provider must
not return zero to make a feature appear supported.

Every manifest declares all capability flags: `routing`, `terrain`,
`terrainTiles`, `population`, `jobs`, `stationParcels`, `referenceTransit`, `referenceRail`,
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
| stationParcels | `POST /transit/station-parcels` with the selected walking polygon returns distinct owner count, coverage, parcel counts and clipped areas in m². Results are transient and do not affect scoring. |
| reference transit | GTFS stops, routes and shapes; optional realtime |
| world | roads, buildings, water and decoration for Station3D |
| persistence | save, load, list and compare versioned projects |

The Zagreb manifest is the compatibility reference, not the universal default.
See [provider-contracts.md](provider-contracts.md) for operation and result
requirements.

## Ridership

`demand.model` names the ridership model: `four-step` or `reach` ([ridership-model.md](ridership-model.md)).
`four-step` also needs `demand.today`, how the city travels now: `shares` of trips by `car`, `transit`, `bike` and
`walk`, which add up to 1, `boardingsPerYear` on its transit and `boardingsPerTrip`; what a ride brings is `budget.fareEur`. The residents and
jobs of the whole city come from the planner's own API, `GET /buildings/estimate-cells`
([provider-contracts.md](provider-contracts.md)). Without `demand` riders come from the walking areas of the
stations alone.

## Costs

`budget` says what things cost in the city, for the budget game ([city-budget.md](city-budget.md)). Every city gives
its own; those of the example city are invented.

| Field | Meaning |
| --- | --- |
| `fareEur` | what one ride brings, after discounts and passes; the slider starts here |
| `trainHourEur`, `placeKmEur` | running a train for an hour, and one of its places for a kilometre |
| `trackKmYearEur`, `stationYearEur`, `depotYearEur` | upkeep a year, for `g1000`, `g1435` and `monorail` |
| `trainEur` | a new train, for the same three |
| `developmentChargeEurM3` | what builders pay the city per m³; the slider starts here |
| `expropriationDays` | from the request to a final decision |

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

`country` is the city's ISO 3166-1 alpha-2 code (`HR`). It picks the default
providers where the city names none; today that is only the 3D viewers.

`providers.proposalViewers` lists, by id and in priority order, the 3D viewers
a proposal can be opened in. The viewers themselves are described once, in
`config/proposal-viewers.json`, with the contract each speaks; see
[proposal-viewers.md](proposal-viewers.md). A city without the list gets the
viewers that are its country's default, and a city with neither has none: its
3D buttons stay greyed until one is configured. An empty list means none,
whatever the country. The build resolves the choice into the generated city
config's `proposalViewers`. Zagreb lists its 3D city map, then the relief
viewer, which is also the default for every other city in Croatia.

`providers.ugtUrl` enables **Open in UGT** and names the HTTPS site that
can receive the current project. For a local pair of servers, set
`TRANSIT_UGT_URL` at build time to the local UGT address and serve the
planner at the origin UGT configures for it.

`providers.ugtApiUrl` names UGT's API and enables **Neighbourhood plans** in
the Fund tab: the buildings, residents and jobs of published UGT plans join
the stations as the budget calendar passes. `TRANSIT_UGT_API_URL` replaces it
at build time.

`providers.account` makes saving a line for everyone and voting ask for an
account ([contract](provider-contracts.md#accounts)); drawing, opening and
comparing stay open. Without it a city's planner API takes both from anyone.
`TRANSIT_ACCOUNT_ORIGIN` points both addresses at another server at build time.

`providers.landPricesUrl` names another land price service than the planner's
own API, over HTTPS ([contract](provider-contracts.md#land-prices)).

Deployment builds can set `TRANSIT_ASSET_BASE_PATH`, `TRANSIT_PUBLIC_URL`,
`TRANSIT_API_BASE_URL`, `TRANSIT_VALHALLA_ISOCHRONE_URL` and
`TRANSIT_EXTERNAL_EXPLORER_URL`. The generated deployment config keeps an
artifact's asset namespace separate from sibling products and lets legacy
explorer links hand off without embedding campaign code in the planner.

Network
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
