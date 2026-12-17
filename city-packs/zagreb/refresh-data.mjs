// Refreshes the six Zagreb city-pack data files the simulators request from a zagreb-isochrone
// checkout, byte for byte, and records the source commit and hashes in data-source.json.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const packDir = dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = resolve(packDir, 'data');
export const RECEIPT_PATH = resolve(packDir, 'data-source.json');
export const SOURCE_REPO = 'zagreb-isochrone';

// Bundled file name (in data/) -> path of the published file in a zagreb-isochrone checkout.
export const DATA_FILES = Object.freeze({
    'zagreb_tram_tracks_osm.geojson': 'website/zagreb_tram_tracks_osm.geojson',
    'zagreb_rail_tracks.geojson': 'website/zagreb_rail_tracks.geojson',
    'zagreb_tram_stops.json': 'website/json/zagreb_tram_stops.json',
    'zagreb_tram_segments_osm.json': 'website/json/zagreb_tram_segments_osm.json',
    'zagreb_tram_switch_rules.json': 'website/json/zagreb_tram_switch_rules.json',
    'zagreb_rail_schedule.json': 'website/json/zagreb_rail_schedule.json',
});

const USAGE = `Usage:
  node city-packs/zagreb/refresh-data.mjs --from <zagreb-isochrone checkout> --check
      Compare the six bundled data files with the source (sha256). Writes nothing;
      exits 1 if any differs.
  node city-packs/zagreb/refresh-data.mjs --from <zagreb-isochrone checkout> --write
      Copy the six files byte for byte and write city-packs/zagreb/data-source.json.
      Refuses if the source checkout has uncommitted changes in any of them.
  node city-packs/zagreb/refresh-data.mjs --help`;

const log = message => console.log(`[${new Date().toISOString()}] [refresh-data] ${message}`);
const sha256 = buffer => createHash('sha256').update(buffer).digest('hex');

function readSource(from, relativePath) {
    const path = resolve(from, relativePath);
    if (!existsSync(path)) throw new Error(`Missing source file: ${relativePath} in ${from}`);
    return readFileSync(path);
}

function check(from) {
    let differing = 0;
    for (const [name, relativePath] of Object.entries(DATA_FILES)) {
        const source = readSource(from, relativePath);
        const bundledPath = resolve(DATA_DIR, name);
        const bundled = existsSync(bundledPath) ? readFileSync(bundledPath) : null;
        const same = bundled !== null && sha256(bundled) === sha256(source);
        if (!same) differing += 1;
        log(`${same ? 'same   ' : 'differs'} ${name} <- ${relativePath}`);
    }
    log(differing ? `${differing} of 6 files differ` : 'all 6 files are the same');
    return differing === 0;
}

function write(from) {
    const sourcePaths = Object.values(DATA_FILES);
    const dirty = execFileSync('git', ['-C', from, 'status', '--porcelain', '--', ...sourcePaths], { encoding: 'utf8' }).trim();
    if (dirty) {
        throw new Error(`Source checkout has uncommitted changes in the data files; commit them first:\n${dirty}`);
    }
    const commit = execFileSync('git', ['-C', from, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    const sources = Object.entries(DATA_FILES).map(([name, relativePath]) => [name, relativePath, readSource(from, relativePath)]);
    const files = {};
    for (const [name, relativePath, buffer] of sources) {
        writeFileSync(resolve(DATA_DIR, name), buffer);
        files[name] = { from: relativePath, sha256: sha256(buffer), bytes: buffer.length };
        log(`copied ${name} <- ${relativePath} (${buffer.length} bytes)`);
    }
    writeFileSync(RECEIPT_PATH, `${JSON.stringify({ source: SOURCE_REPO, commit, files }, null, 2)}\n`);
    log(`wrote data-source.json for ${SOURCE_REPO}@${commit}`);
}

function main(argv) {
    if (argv.includes('--help')) { console.log(USAGE); return 0; }
    const fromIndex = argv.indexOf('--from');
    const from = fromIndex >= 0 ? argv[fromIndex + 1] : null;
    const mode = argv.includes('--write') ? 'write' : argv.includes('--check') ? 'check' : null;
    if (!from || !mode || (argv.includes('--write') && argv.includes('--check'))) {
        console.error(USAGE);
        return 1;
    }
    const source = resolve(from);
    if (!existsSync(source)) throw new Error(`Source checkout not found: ${from}`);
    if (mode === 'check') return check(source) ? 0 : 1;
    write(source);
    return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    try {
        process.exitCode = main(process.argv.slice(2));
    } catch (error) {
        console.error(`[${new Date().toISOString()}] [refresh-data] ERROR ${error.message}`);
        process.exitCode = 1;
    }
}
