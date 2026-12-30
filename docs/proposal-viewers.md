# 3D viewers of a proposal

The planner shows the city in 3D inside its own page, in a 3D viewer embedded in
a frame (`web/view-3d.js`). It is one view at two sizes:

- **2D | 3D** above the map, or the `3` key, lays it over the whole map: the same
  place at the same scale. A click on a station, track, line or train opens it in the
  side panel, as on the flat map, and what is selected in the panel is marked in 3D.
  Drawing and editing go back to the flat map; only heights can be edited beside it,
  in the height profile. The address holds the mode and the camera (`view=3d`,
  `bearing`, `tilt`), so a link opens it.
- **⛰ 3D pregled**, beside the height profile, opens it as a small window that
  follows the spot being edited. Its ⤢ makes it the 3D mode.

Both show the unsaved work. The viewers are providers like terrain: described
once, chosen per city.

## The catalog: `config/proposal-viewers.json`

Each viewer is described once:

| Field | Meaning |
| --- | --- |
| `id` | Stable kebab-case id that cities refer to. |
| `label` | The viewer's name per language (`hr`, `en`; `en` is required). Shown when pointing at **3D**. |
| `adapter` | The contract the viewer speaks. `planner-embed-v1` or `planner-embed-v2` (below). |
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
3. Otherwise none. **3D** and ⛰ 3D pregled stay greyed until a viewer is configured, and
   where the city has the planner's own 3D (Station3D) the tooltip points to it
   ("Vidi" on a station, "U kabinu" on a train).

For each proposal the planner takes the first of the city's viewers whose
`bounds` hold it, and in the 3D mode also the place looked at. When an edit takes
the line out of the viewer's area, the view moves on to the next viewer that
covers it.

Today Zagreb lists the city map (`zagreb-city-map`), then the relief viewer
(`hr-reljef`). The relief viewer is also the default for every other city in
Croatia (`HR`). Its bounds are Croatia's bounding box, which also takes in edges
of the neighbouring countries, where it has no terrain of its own.

## Contract `planner-embed-v1`

A viewer that speaks it:

- **Can be embedded** at `<viewer>/?embed=1&lang=<hr|en>` (plus `embedQuery`) in an iframe on
  the planner's origin, so it must not forbid framing by that origin.
- **Exchanges these messages** with its parent by `postMessage`:

  | Direction | Message |
  | --- | --- |
  | viewer → planner | `{ type: 'reljef:ready' }`, once it can take the others |
  | planner → viewer | `{ type: 'reljef:project', payload }`: the working proposal, as `GET <api>/transit/projects/<id>` answers: `{ id, author_name, project_data: { tracks: [{ latlngs, verticalProfile, … }], stations, … } }`, with `id: 'draft'`. Its `tracks` are empty when nothing is drawn |
  | planner → viewer | `{ type: 'reljef:focus', lon, lat, distanceM }`: look here, the spot just pointed at or edited |

  The viewer accepts messages only from origins it trusts (the planner's host
  and localhost) and ignores anything it does not recognise. It sends nothing
  else back: the embedded view is read-only.

The message names carry the relief viewer's prefix because it defined them. In the
3D mode such a viewer gets only the part of the map that no panel covers, is
told a place and a distance, and the flat map stays where it was left.

## Contract `planner-embed-v2`

All of the first contract, and:

| Direction | Message |
| --- | --- |
| planner → viewer | `{ type: 'viewer:state', view, cut, insets, clock, vehicles, marks, selected, whenDrawn, whenThere }`, each part optional |
| viewer → planner | `{ type: 'viewer:drawn', whenDrawn }`: the view that was asked for is on the screen |
| viewer → planner | `{ type: 'viewer:coming', whenDrawn, share }`: another piece of that view has come; `share` is how much is there, 0 to 1 |
| viewer → planner | `{ type: 'viewer:stuck', whenDrawn }`: nothing more of that view arrives; without `whenDrawn`, the viewer could not start |
| viewer → planner | `{ type: 'viewer:there', whenThere }`: the camera has got to the view it was sent to |
| viewer → planner | `{ type: 'viewer:view', view }`: the camera is no longer where the planner sent it |
| viewer → planner | `{ type: 'viewer:pick', picked }`: this was clicked, or nothing of the proposal (`null`) |
| viewer → planner | `{ type: 'viewer:leave' }`: `3` was pressed inside the viewer, back to the flat map |

- `view`: `{ lat, lon, metresPerPixel, bearing, tilt }`, any of them from the
  planner, all of them from the viewer. The scale is metres of ground per pixel at
  the place looked at, which stands in the middle of the part nothing covers
  (`web/map-camera.js` converts it to the flat map's centre and zoom). Tilt is
  degrees from straight down. `cut: true` goes there at once, else the viewer flies.
- `insets`: `{ left, top, right, bottom }`, pixels that the planner's panels cover.
- `clock`: `{ seconds, speed }`, the second of the day and how many times as fast
  as real time it runs; 0 stands still.
- `vehicles`: `{ designs, existing }`, whether the proposal's trains run, and which of
  `tram`, `bus` and `train` of today's do.
- `marks`: `{ stationNames, lines }`, whether the proposal's stations have their names over them
  and its tracks their coloured lines. Both are switched under **Map symbols** while 3D is open.
- `selected`: `{ kind, index, train }`, what the viewer marks, or `null` for nothing. `kind` is
  `station`, `track`, `line` or `train`; `index` is its place in the `stations`, `tracks` or
  `lines` of the project that was sent last, for a train that of its line, and `train` is its
  number on that line, from 0.
- `picked`: the same, with `lat` and `lon` of the place clicked and `x` and `y`, where on the
  screen that was. The viewer never names a `line`:
  it says which `track` was met and where, and the planner opens the line if just one runs there.
- `whenDrawn`: a number. The viewer sends the last one back once everything its view
  calls for is drawn: ground, buildings, the proposal, and detailed models, trees and
  timetables unless they take over 15 seconds longer.
- `whenThere`: a number, sent back when the camera's flight to `view` ends, whether or not
  everything there is drawn. A newer `view` calls it off.

The viewer loads unseen, at its real size, under the flat map, which stays in use with
a spinner on **3D**; it is swapped in when it says the view is drawn. Moving the flat
map meanwhile asks again; drawing, or pressing **2D** or `3`, calls it off. When the
viewer says it is stuck (the city map does after 20 seconds in which nothing at all
arrived), the planner stops waiting and says that the data is not arriving.
`viewer:coming` keeps it waiting, however slow the connection, and its `share` stands in
the spinner as a percentage; after 90 seconds without any word the planner gives up. A
viewer of the first contract cannot say when it is done and is shown as soon as it runs.

The way back is the way in, reversed. The page is the flat map's from the moment 3D is
left, and that map already lies underneath at the place 3D shows; the viewer is sent
to look straight down on it, north up, and fades once it says that it is there (or
after 3 seconds). Pressing **3D** meanwhile rises again; a click on the map, or a move
of it by the planner, ends the flight at once. A viewer of the first contract only fades.

The spot being pointed at comes as a `view` too, so a viewer of this contract gets no
`reljef:focus`. The Zagreb city map speaks it; the relief viewer speaks the first.

## Adding a viewer

1. Make the viewer speak a contract the planner knows (`planner-embed-v2`, or
   the simpler first one). A new contract also needs an adapter in `web/viewer-link.js`
   (`ADAPTERS`), plus its id in `PROPOSAL_VIEWER_ADAPTERS` in
   `scripts/lib/proposal-viewers.mjs`; a test keeps the two lists equal.
2. Add it to `config/proposal-viewers.json` with its area.
3. Name it in the city's `providers.proposalViewers`, or add the country to
   `defaultForCountries`.
4. `npm run build:<city>` checks the catalog and resolves the city's choice.
