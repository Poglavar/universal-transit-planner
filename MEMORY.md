# Project memory

- The portable default uses the server-side Copernicus GLO-30 COG adapter with GLO-90 fallback because the public AWS buckets do not expose browser CORS.
- Planned buildings in a `future=1` walk (2026-11-11) come from the city's world profile (`station3d.worldProfile.plannedBuildings`, an endpoint below the planner API) and are fetched by Station3D itself, so the planner only passes the request on and holds no building data.
- The 3D viewers a proposal opens in (2026-12-17) are the city's, listed in its manifest as `proposalViewers` in order of preference and picked by where the whole proposal lies: Zagreb lists its 3D city map (inside that map's area) before the relief viewer (everywhere else). Both the saved-proposal button and the live panel use the one list, and every viewer speaks the relief viewer's embed messages, so the planner has one preview and no viewer address in core code.
