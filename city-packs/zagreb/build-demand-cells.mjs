#!/usr/bin/env node
// Residents and jobs of Zagreb in squares of 500 m with at least 100 of them, for the ridership model, with the constants that make the model
// repeat how the city travels today. Reads the building estimates of the shared geodata database (cadastre-data).
//   DATABASE_URL=… node city-packs/zagreb/build-demand-cells.mjs --write
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import '../../web/demand-models.js';

const { calibrate } = globalThis.DemandModels;
const TARGET = new URL('./data/zagreb_demand_cells.json', import.meta.url);

// How trips were made in Zagreb in 2017: "Greenway" SEA study, November 2023, page 25 of the text on cycling.
const SHARES = { car: 0.46, transit: 0.40, bike: 0.03, walk: 0.11 };
// ZET, annual report 2024: passengers carried. One trip takes 1.3 vehicles, an assumption.
const BOARDINGS_PER_YEAR = 179_095_000, BOARDINGS_PER_TRIP = 1.3;
const FARE_EUR = 0.2;

if (!process.argv.includes('--write') || !process.env.DATABASE_URL) {
    console.log('Usage: DATABASE_URL=… node city-packs/zagreb/build-demand-cells.mjs --write');
    process.exit(process.argv.includes('--help') ? 0 : 1);
}
const SQL = `
WITH item AS (
    SELECT ST_PointOnSurface(b.geom) AS pt, e.residents, e.jobs
      FROM buildings.building_estimate e JOIN public.dgu_building b ON b.zgrada_id = e.zgrada_id AND b.current
    UNION ALL
    SELECT ST_PointOnSurface(ST_Force2D(g3.footprint_geom)), 0, e.jobs
      FROM buildings.gdi_building_estimate e JOIN public.gdi_building_3d g3 ON g3.object_id = e.object_id WHERE e.in_zagreb
), cell AS (
    SELECT ST_Collect(pt) AS pts, sum(residents) AS residents, sum(jobs) AS jobs,
           sum(ST_X(pt) * (residents + jobs)) / sum(residents + jobs) AS x, sum(ST_Y(pt) * (residents + jobs)) / sum(residents + jobs) AS y
      FROM item WHERE residents + jobs > 0 GROUP BY floor(ST_X(pt) / 500), floor(ST_Y(pt) / 500)
)
SELECT json_agg(json_build_array(round(ST_Y(p)::numeric, 5), round(ST_X(p)::numeric, 5), round(residents::numeric), round(jobs::numeric)) ORDER BY x, y)
  FROM (SELECT *, ST_Transform(ST_SetSRID(ST_MakePoint(x, y), 3765), 4326) AS p FROM cell WHERE residents + jobs >= 100) q`;
const cells = JSON.parse(execFileSync('psql', [process.env.DATABASE_URL, '-X', '-q', '-At', '-c', SQL], { maxBuffer: 1 << 26 }));

const residents = cells.reduce((sum, cell) => sum + cell[2], 0), jobs = cells.reduce((sum, cell) => sum + cell[3], 0);
const tripsPerResident = Math.round(BOARDINGS_PER_YEAR / 365 / BOARDINGS_PER_TRIP / SHARES.transit / residents * 1000) / 1000;
const { constants, shares } = calibrate(cells, { shares: SHARES, tripsPerResident, fareEur: FARE_EUR });
const rounded = Object.fromEntries(Object.entries(constants).map(([mode, value]) => [mode, Math.round(value * 1000) / 1000]));
writeFileSync(TARGET, `${JSON.stringify({ calibration: { tripsPerResident, fareEur: FARE_EUR, shares: SHARES, constants: rounded }, cells })}\n`);
console.log({ cells: cells.length, residents, jobs, tripsPerResident, constants: rounded, shares });
