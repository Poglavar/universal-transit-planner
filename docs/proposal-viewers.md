# 3D viewers of a proposal

A proposal can be looked at in 3D in two ways from the planner. The side menu's
button opens the saved proposal in a new tab, under the viewer's name ("Grad u
3D", "Reljef u 3D"). **⛰ 3D pregled**, beside the height profile, embeds the
viewer and keeps it in step with the unsaved edits. Both use the same viewers,
which are providers like terrain: described once, chosen per city.

## The catalog: `config/proposal-viewers.json`

Each viewer is described once:

| Field | Meaning |
| --- | --- |
| `id` | Stable kebab-case id that cities refer to. |
| `label` | The viewer's name per language (`hr`, `en`; `en` is required). The button shows it. |
| `adapter` | The contract the viewer speaks. Only `planner-embed-v1` exists (below). |
| `path` | The viewer's address from the site root on the deployed host (`/reljef`). A viewer is a sibling of the planner, not something under its base path. |
| `localUrl` | Its own development server, used only when the planner runs on localhost. |
| `embedQuery` | Extra `name=value` pairs the embedded view opens with (`basemap=osm`). |
| `bounds` | The area the viewer has ground for (`west`, `south`, `east`, `north`). A viewer is used for a proposal only when every track corner and station is inside. Without `bounds` it covers everything. Keep them in step with the viewer: the Zagreb city map's are the bounds of its building release. |
| `defaultForCountries` | ISO 3166-1 alpha-2 codes of the countries whose cities get this viewer when they name none. |

## Which viewers a city uses

1. The city's own list, `providers.proposalViewers` in `config/cities/<city>.json`:
   catalog ids in priority order. An empty list means none.
2. Without a list, the viewers whose `defaultForCountries` holds the city's
   `country`, in catalog order.
3. Otherwise none. Both 3D buttons stay greyed until a viewer is configured, and
   where the city has the planner's own 3D (Station3D) the tooltip points to it
   ("Vidi" on a station, "U kabinu" on a train).

The side-menu button opens saved proposals, so a city without saving
(`features.persistence`) does not show it; ⛰ 3D pregled needs no saving.

For each proposal the planner takes the first of the city's viewers whose
`bounds` hold it. When an edit takes the line out of the embedded viewer's area,
⛰ 3D pregled moves on to the next viewer that covers it.

Today Zagreb lists the city map (`zagreb-city-map`), then the relief viewer
(`hr-reljef`). The relief viewer is also the default for every other city in
Croatia (`HR`). Its bounds are Croatia's bounding box, which also takes in edges
of the neighbouring countries, where it has no terrain of its own.

## Contract `planner-embed-v1`

A viewer that speaks it:

- **Opens saved proposals** at `<viewer>/?projekt=<id>`, or
  `?projekti=<id>,<id>` for several. It reads each one from the planner API,
  `GET <api>/transit/projects/<id>`, which answers
  `{ id, author_name, project_data: { tracks: [{ latlngs, verticalProfile, … }], stations, … } }`.
  It frames what it loads itself; the link carries no camera.
- **Can be embedded** at `<viewer>/?embed=1` (plus `embedQuery`) in an iframe on
  the planner's origin, so it must not forbid framing by that origin.
- **Exchanges these messages** with its parent by `postMessage`:

  | Direction | Message |
  | --- | --- |
  | viewer → planner | `{ type: 'reljef:ready' }`, once it can take the others |
  | planner → viewer | `{ type: 'reljef:project', payload }`: the working proposal, the same shape as the API's answer, with `id: 'draft'` |
  | planner → viewer | `{ type: 'reljef:focus', lon, lat, distanceM }`: look here, the spot just pointed at or edited |

  The viewer accepts messages only from origins it trusts (the planner's host
  and localhost) and ignores anything it does not recognise. It sends nothing
  else back: the embedded view is read-only.

The message names carry the relief viewer's prefix because it defined them. The
city map speaks the same contract.

## Adding a viewer

1. Make the viewer speak a contract the planner knows (`planner-embed-v1`). A
   new contract also needs an adapter in `web/relief-viewer-link.js`
   (`ADAPTERS`), plus its id in `PROPOSAL_VIEWER_ADAPTERS` in
   `scripts/lib/proposal-viewers.mjs`; a test keeps the two lists equal.
2. Add it to `config/proposal-viewers.json` with its area.
3. Name it in the city's `providers.proposalViewers`, or add the country to
   `defaultForCountries`.
4. `npm run build:<city>` checks the catalog and resolves the city's choice.
