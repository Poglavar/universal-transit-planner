# Architecture

## Runtime layers

1. **City manifest** — identity, locale, bounds, providers, capabilities,
   attribution and data revision.
   Optional city-pack scripts and static datasets are copied only for the
   selected manifest; the generic source does not load them directly.
2. **Planner domain** — projects, topology, pricing, vertical alignment and
   metrics. This layer is being extracted from `web/transit.js`.
3. **Provider adapters** — routing, terrain, demand, reference transit,
   buildings, roads, water and persistence.
4. **Map host** — Leaflet editing and product UI.
5. **Station3D host adapter** — sends the selected world and host configuration
   into the independently versioned engine.

UI language is a reader preference independent of the city manifest's data
locale. Detection, persistence and URL propagation are described in
[internationalization.md](internationalization.md).

The manifest validator prevents capabilities from being enabled without a
corresponding provider or dataset. Terrain additionally declares its required
operation matrix, and the optional `terrainTiles` capability is independent of
point/profile/grid availability. The browser resolves the same capability set
and removes unavailable controls before feature modules initialize. Provider
operation/result contracts are documented in
[provider-contracts.md](provider-contracts.md).

`npm run build` produces `dist/` for the portable example. A named build such
as `npm run build:zagreb` starts from the same generic `web/` source, copies the
selected pack to `dist/city-pack/`, and rewrites only its declared phase paths.
The development server serves `dist/`, never the mixed source tree.

The map and immersive world are two views of the same proposed network. Terrain
is therefore not a visual extra: the profile solver, map relief, Station3D
ground, formations and collision must consume the same resolved surface and
provenance.

## Repository boundary

Station3D remains an external dependency. This repository calls its public
`planning.js`, `debug.js` and browser facade entries. It must not reach into
`station3d/website/station-3d/core` or carry a copied engine tree.


The application currently talks to a compatible HTTP API. The API extraction
will introduce neutral endpoints and shared project/schema packages before the
Zagreb deployment switches consumers.

## Portable corridor projects

The planner's **Load from file** and **Export project** actions use the
versioned `web/corridor-format.js` boundary. The browser runtime remains the
normal v15 project view; downloaded JSON is the canonical v16 stored record.
Imports are validated and converted before the existing saved-project hydration
path runs, so a malformed file cannot replace an unsaved draft. An imported
record with no service lines is valid when it contains rail geometry, and
relative track levels, elevations, monorail gauge and corridor lineage are
preserved through load and a subsequent save. The API continues to receive the
v15 view and performs canonical storage encoding server-side.

**Load from file** also reads the rail and tram tracks of an editable UGT
plan (`.ugt.json`). Other designs stay in UGT. **Open in UGT** passes the
current project file, including unsaved edits, to the new tab over a one-use
message port. UGT imports the tracks as local designs. The two tabs then
work independently.

**Neighbourhood plan** in the Fund tab reads one published UGT plan.
UGT's `GET /plans/<cid>/effects` gives its buildings, residents, jobs and
cleared buildings by month; `web/ugt-plan.js` runs them along the budget
calendar, and finished buildings add to the demand of the stations that
reach them. The project saves only the plan's id and the days passed.
Where the plan prices its plots (Zagreb), the city sells its own part of
each at the value the plan gives it; nothing is built or cleared on that
plot before the sale, while other owners build when the plan says. A plot
pays its development charge when its first building starts. The city pays for
each street, park and square when work on it starts, and never before the
plan's first building. With the works it buys the private land under them, at
today's assessed value, and the buildings cleared there, except on parcels it
already expropriated. The budget keeps the sold plots, the charges received,
the works paid for and the property bought (`web/city-finance.js`).
Expropriating a single parcel also pays for its buildings, while the city
sells its own land without counting any.
Saved totals and the main ranking keep counting today's residents and jobs.
A project whose budget paid for at least 90 % of it leaves that ranking for
the "With a budget" tab, where the plan's residents and jobs count too.

The first standalone provider slice lives in `server/terrain/`: a reusable
Copernicus COG reader and HTTP handler. The development server mounts it under
`/api/terrain`; `npm run terrain:serve` runs the same handler independently.
Remote raster access stays server-side because the public AWS Open Data buckets
support byte ranges but do not enable browser CORS.

## Migration strategy

Use a strangler extraction:

1. lock current Zagreb behavior with fixtures;
2. extract pure planner modules;
3. replace a hard-coded source with a manifest capability/provider;
4. prove the same module with Zagreb and one non-Croatian fixture;
5. remove the legacy path.

No compatibility branch should silently calculate different costs or metrics.
