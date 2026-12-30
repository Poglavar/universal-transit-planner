# Provider contracts

Providers turn a city manifest into capabilities. A provider may run in the
browser, behind an HTTP API, or as a preprocessing pipeline, but the planner
must observe the same operation and provenance contract.

## Capability rules

- `features.<name>` is `true` only when the deployment can complete that
  operation with the selected provider and dataset.
- Missing coverage returns an explicit unavailable/NoData result. It is never
  represented as zero population, zero jobs, or zero elevation.
- Every derived value carries provider identity and data revision so cached
  results can be invalidated safely.
- Provider-specific behavior stops at the adapter. The planner domain and
  Station3D engine must not branch on city IDs.
- `campaigns` is permanently `false`; authored campaigns are outside this
  product.

## Provider families

| Capability | Required operations | Result essentials |
| --- | --- | --- |
| `routing` | isochrone(origin, duration, mode) | polygon, duration, mode, provider revision |
| `terrain` | metadata, coverage, point, profile, grid | elevation or NoData, CRS, vertical reference, resolution, surface type, provenance |
| `population` | aggregate(polygon, revision) | count or NoData, source year/revision, coverage |
| `jobs` | aggregate(polygon, revision) | count or NoData, source year/revision, coverage |
| `referenceTransit` | stops, routes, shapes; optional realtime | stable source IDs, geometry, service/data revision |
| `referenceRail` | tracks, stations and optional authored projects | stable source IDs, geometry, data revision |
| `landPrices` | price(shapes) | land price or NoData, how it was found, price of new flats, provider identity |
| `persistence` | save, load, list, compare | city ID, project schema version, immutable project ID/revision |
| `station3d` | world profile plus resolved network handoff | world/source revisions and the same terrain provenance used by the planner |

## Terrain stack

Terrain is a provider stack, not a hard-coded endpoint. The implemented global
default is Copernicus DEM GLO-30 with GLO-90 fallback; a local bare-earth DTM or
LiDAR source can override it where coverage and datum transformation are known.
The resolved surface must be shared by profiles, map relief and Station3D.

The bundled HTTP shape is:

| Method | Path | Result |
| --- | --- | --- |
| `GET` | `/api/terrain/metadata?source=…` | stack metadata and supported operations |
| `GET` | `/api/terrain/coverage?lat=…&lon=…&source=…` | availability and selected source |
| `GET` | `/api/terrain/point?lat=…&lon=…&source=…` | elevation or `null` plus provenance |
| `POST` | `/api/terrain/profile` | `{coordinates, stepM, source}` → chainage samples |
| `POST` | `/api/terrain/grid` | `{bbox, width, height, source}` → row-major values |

`/elevation` is retained as an alias for `/point` because the extracted map
host already uses that URL. Rendered terrain tiles remain optional.
The planner stores the resolved source/revision/datum summary beside each
derived vertical profile and includes the configured terrain revision in its
freshness hash.

See [terrain-providers.md](terrain-providers.md) for the detailed metadata and
vertical-reference requirements.

## Rivers and lakes

Track heights come from the ground, which over a river is the water itself. The planner asks
`GET <planner API base>/water?bbox=west,south,east,north` for a GeoJSON `FeatureCollection` of water
polygons, whole rather than cut at the box, each with a `properties.id`. A track then goes over or under
every water at least 10 m wide, from bank to bank, and pays for that bridge or tunnel. A 404 means the
deployment has no water data, and tracks cross water on the ground. Any other error leaves the track's
crossings marked as not checked. Credit the source in the city manifest's `attributions`.

## Land prices

What land costs is one question asked of one service, so a city can bring its own. The planner posts to
`providers.landPricesUrl`, by default `/land/prices` of its own API:

```json
{ "shapes": [{ "type": "Point", "coordinates": [15.98, 45.8] }] }
```

Shapes are GeoJSON points, polygons or multipolygons in WGS 84. The answer has one price per shape, in
the same order:

```json
{ "provider": { "id": "hr-ppv", "name": "PPV", "url": "https://…" },
  "currency": "EUR", "buildCostEurM2": 1649,
  "prices": [{ "landEurM2": 1100, "basis": "assessed", "year": 2026, "newFlatEurM2": 3171 }] }
```

- `landEurM2`: the land by itself, per m² of plot, under today's rules. Null when there is no price.
- `basis`: `assessed` for the shape's own area, `nearby` when taken from land around it, `estimate` when
  modelled. The planner marks the last two.
- `newFlatEurM2`: what new flats there sell for per m², without VAT; null when unknown.
- `buildCostEurM2`: what an apartment building costs per m² of floor.

`404` means the city has no such service: plans still add residents and jobs, and their land has no
price. Who owns the land is a separate question, `POST /land/holdings`, always asked of the planner's own
API. How the planner turns these prices into plot prices: [city-budget.md](city-budget.md).

## Residents and jobs of the whole city

The four-step ridership model asks once for everybody in the city, `GET <planner API base>/buildings/estimate-cells`:

```json
{ "cell_m": 500, "least": 100, "cells": [[45.81, 15.98, 1200, 3400]] }
```

Each cell is `[latitude, longitude, residents, jobs]`, placed where its people are. Squares with fewer than
`least` of them may be left out. When there is no answer the planner says so and counts riders from the
walking areas of the stations alone.

## Today's trams and trains

With `referenceTransit` and `referenceRail` the planner reads the existing network from its own API. The first two
give a GeoJSON `FeatureCollection` of `LineString`s that share a vertex where tracks join:

| `GET <planner API base>/transit/…` | Answer |
| --- | --- |
| `tram-tracks`, with or without `?bbox=` | today's tram tracks |
| `rail-tracks?bbox=west,south,east,north` | today's railways |
| `tram-stops` | `[{ "stopId", "name", "lat", "lng", "snapped" }]`, one for each platform |
| `tram-paths` | `{ "id:<stopId>__id:<stopId>": { "c": [[lng, lat]], "d": metres } }`, the way from each platform to the next |
| `tram-switch-rules` | `{ "version": 1, "switches": { "<point>": { "<point come from>": ["<point that may follow>"] } } }`, a point being `"lat,lng"` to seven decimals |
| `rail-trips` | `[{ "tripId", "routeId", "routeName", "stops": [{ "stopId", "name", "lat", "lng", "arrivalSec", "departureSec" }] }]` on an ordinary day |

The first is all the map needs to draw trams; the last four are read by the simulators of the Zagreb pack. A table that was
never filled answers 503, and the planner then shows no vehicles rather than an empty timetable.

## Accounts

`providers.account` names two addresses, over HTTPS:

- `statusUrl`: `GET` answers `{ "signed_in": true | false }` for the visitor's own cookies. The planner reads it on its
  own origin only; when it cannot, the planner API's answer decides.
- `pageUrl`: where a visitor signs in. It opens in a new tab with `?lang=en` for English, so that the drawing stays.

The planner API answers a save, a connection or a vote without an account with status 401 and
`{ "error", "reason": "sign_in_required" }`. A project may carry `published_by`, the name its publisher shows.

## Adapter boundary

City manifests select adapters by stable IDs. Credentials, hostnames and
deployment overrides belong in runtime configuration; dataset identity,
coverage and attribution belong in the manifest/provider metadata. A provider
adapter should expose plain data to a pure domain module, leaving DOM, Leaflet
and Three.js concerns in their hosts.
