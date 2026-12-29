#!/usr/bin/env node
// Turns a folder of files in all kinds of formats into small JPEGs: always the same call of this library, against the
// fastest other library for each file.
//
//   node bench/mixed.mjs FOLDER [--width 1024] [--quality 80] [--rounds 3] [--json FILE]
//
// tools.mjs says what the environment has to name and how the other side is put together. Both sides may shrink while they
// decode and may take the JPEG that a camera left in a RAW file. With --rounds 0 it only prints the table of FILE.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { best, OURS, run, steps } from './tools.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    width: { type: 'string', default: '1024' },
    quality: { type: 'string', default: '80' },
    rounds: { type: 'string', default: '3' },
    json: { type: 'string' },
  },
});
const { width, quality } = values;
const [folder] = positionals;

const FORMATS = ['jpeg', 'png', 'gif', 'webp', 'bmp', 'qoi', 'tiff', 'psd', 'heic', 'avif', 'jxl'];
const ALIASES = { jpg: 'jpeg', tif: 'tiff' };
/** Every other name counts as one of the many for RAW files. */
function formatOf(file) {
  const extension = extname(file).slice(1).toLowerCase();
  const format = ALIASES[extension] ?? extension;
  return FORMATS.includes(format) ? format : 'raw';
}

function measure(row, threads) {
  const file = join(folder, row.name);
  const args = ['thumb', file, width, '--to', 'jpeg', '--quality', quality, '--camera-jpeg'];
  const ours = (row.ours[threads] = best(row.ours[threads], run(OURS, 'imagefast', { args }, threads, 1)));
  const others = steps(row.field, { file, format: row.format, w: ours.w, h: ours.h, to: 'jpeg', quality }, threads, 1);
  row.rival[threads] = Object.fromEntries(
    Object.entries(others).map(([step, x]) => [step, { lib: x.lib, version: x.r.version, best_ns: x.r.best_ns, cycles: x.r.cycles }]),
  );
}

const rows =
  values.rounds === '0'
    ? JSON.parse(readFileSync(values.json))
    : readdirSync(folder)
        .filter((name) => !name.startsWith('.'))
        .sort()
        .map((name) => ({ name, format: formatOf(name), field: {}, ours: {}, rival: {} }));
for (let round = 1; round <= Number(values.rounds); round++) {
  for (const row of rows) for (const threads of [1, 0]) measure(row, threads);
  if (values.json)
    writeFileSync(
      values.json,
      JSON.stringify(
        rows.map(({ field: _, ...row }) => row),
        null,
        1,
      ),
    );
  console.error(`round ${round} of ${values.rounds}`);
}

/** Some libraries have several entries, one for each setting. */
const library = (entry) => entry.replace(/-(opt|prog|preview|half|full|full-linear|scalar|draft|ll|m0|[esz]\d)$|(?<=libheif|rav1d)-avif$/, '');
const total = (some, of) => some.reduce((sum, row) => sum + of(row), 0);
const cost = (steps, of) => Object.values(steps).reduce((sum, x) => sum + x[of], 0);
/** The other side's steps at the thread count that is faster for this file: its time and its libraries come from the same run. */
const winner = (row) => (cost(row.rival[0], 'best_ns') <= cost(row.rival[1], 'best_ns') ? row.rival[0] : row.rival[1]);
const theirs = (row) => cost(winner(row), 'best_ns');
const mine = (row) => Math.min(row.ours[0].best_ns, row.ours[1].best_ns);
const ms = (ns) => `${(ns / 1e6).toFixed(ns < 1e7 ? 2 : ns < 1e8 ? 1 : 0)} ms`;
function line(name, some) {
  const libraries = [...new Set(some.map((row) => library(winner(row).read.lib)))];
  const [a, b] = [total(some, theirs), total(some, mine)];
  const core = total(some, (row) => cost(row.rival[1], 'cycles')) / total(some, (row) => row.ours[1].cycles);
  return `| ${name} | ${some.length} | ${libraries.length > 3 ? `${libraries.length} libraries` : libraries.join(', ')} | ${ms(a)} | ${ms(b)} | ${(a / b).toFixed(1)}x | ${core.toFixed(1)}x |`;
}
console.log('| Format | Files | Fastest to read them | Their time | Ours | Faster | On one core |');
console.log('|---|--:|---|--:|--:|--:|--:|');
for (const format of [...FORMATS, 'raw']) {
  const some = rows.filter((row) => row.format === format);
  if (some.length) console.log(line(format, some));
}
console.log(line('all', rows));
const others = new Set(rows.flatMap((row) => Object.values(winner(row)).map((x) => library(x.lib))));
console.log(`\nThe other side takes ${others.size} libraries: ${[...others].sort().join(', ')}.`);
