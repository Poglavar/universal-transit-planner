// Guards the Zagreb city-pack data snapshot: each bundled file must match the hash and size in
// data-source.json, so a hand edit fails here and the refresh script is the only way to change them.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { DATA_DIR, DATA_FILES, RECEIPT_PATH } from '../city-packs/zagreb/refresh-data.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const script = resolve(root, 'city-packs/zagreb/refresh-data.mjs');
const receipt = JSON.parse(readFileSync(RECEIPT_PATH, 'utf8'));

test('the receipt names a source commit and exactly the five mapped files', () => {
    assert.equal(receipt.source, 'zagreb-isochrone');
    assert.match(receipt.commit, /^[0-9a-f]{40}$/);
    assert.deepEqual(Object.keys(receipt.files).sort(), Object.keys(DATA_FILES).sort());
    for (const [name, from] of Object.entries(DATA_FILES)) assert.equal(receipt.files[name].from, from);
});

for (const name of Object.keys(DATA_FILES)) {
    test(`bundled ${name} matches the receipt's hash and size`, () => {
        const bytes = readFileSync(resolve(DATA_DIR, name));
        assert.equal(bytes.length, receipt.files[name].bytes, `${name} size changed; run refresh-data.mjs --write`);
        assert.equal(createHash('sha256').update(bytes).digest('hex'), receipt.files[name].sha256,
            `${name} differs from the receipt; run refresh-data.mjs --write`);
    });
}

test('the refresh script prints usage for --help and refuses to run without arguments', () => {
    const paths = [RECEIPT_PATH, ...Object.keys(DATA_FILES).map(name => resolve(DATA_DIR, name))];
    const status = () => paths.map(path => createHash('sha256').update(readFileSync(path)).digest('hex')).join();
    const before = status();
    const help = spawnSync(process.execPath, [script, '--help'], { encoding: 'utf8' });
    assert.equal(help.status, 0);
    assert.match(help.stdout, /--from <zagreb-isochrone checkout> --check/);
    const bare = spawnSync(process.execPath, [script], { encoding: 'utf8' });
    assert.equal(bare.status, 1);
    assert.match(bare.stderr, /Usage:/);
    assert.equal(status(), before);
});
