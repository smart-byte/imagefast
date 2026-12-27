#!/usr/bin/env node
// Runs this library and the C and Rust reference tools on the same jobs, in turns, and prints one row per job.
//
//   node blood/bench/compare.mjs [NAME...] [--rounds 3] [--budget 400] [--json FILE]
//
// NAME picks jobs whose name contains it. tools.mjs says what the environment has to name.
//
// The rival of a job is the fastest of all libraries that can do it: each gets a short run, then the best two and this
// library take turns. From a file to a smaller one it can also be the fastest library for each step, one after the other.
// Every round goes through all jobs, so that each job meets the machine at several moments, and every number is the best of
// all rounds. "all cores" gives both sides every core they can use.
import { readFileSync, writeFileSync } from 'node:fs';
import { cpus, loadavg } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { best, onCores, OURS, rivals, run, steps } from './tools.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { rounds: { type: 'string', default: '3' }, budget: { type: 'string', default: '400' }, json: { type: 'string' } },
});
const jobs = JSON.parse(readFileSync(new URL('./jobs.json', import.meta.url), 'utf8')).filter(
  (j) => !positionals.length || positionals.some((p) => j.name.includes(p)),
);

// jobs.json: `args` as the reference tools take them (`@` is IFX_CORPUS), `ours` where this library's differ, `skip` for
// libraries that would do another job under the same name.

const ms = (r) => (r ? `${(r.best_ns / 1e6).toFixed(r.best_ns < 1e7 ? 2 : 1)} ms` : '-');
const times = (a, b) => (a && b ? `${(a / b).toFixed(1)}x` : '-');
const size = (r) => (r ? (r.bytes_out < 1e6 ? `${(r.bytes_out / 1e3).toFixed(0)} KB` : `${(r.bytes_out / 1e6).toFixed(2)} MB`) : '-');

/** What to measure for a job. The fastest library on one core need not be the fastest on all. */
function entry(job) {
  const field = rivals(job.op, job.format).filter(([, lib]) => !job.skip?.includes(lib));
  const shortlist = (threads, by, some = field) =>
    some
      .map(([tool, lib]) => ({ tool, lib, r: run(tool, lib, job, threads, 60) }))
      .filter((x) => x.r)
      .sort((a, b) => a.r[by] - b.r[by])
      .slice(0, 2);
  // Other programs on the machine change the time of a run, but hardly its cycles.
  const processors = field.filter(([, lib]) => onCores(lib, job.format));
  return { job, field: { 1: shortlist(1, 'cycles', processors), 0: shortlist(0, 'best_ns') }, steps: {}, ours: {}, rival: {} };
}

/** A job from a file to a smaller one, by the fastest library for each step, as one run. */
function combined({ job, steps: field, ours }, threads) {
  const [, file, , , to, , quality] = job.args;
  const { w, h } = ours[threads];
  const picture = { file: join(process.env.IFX_CORPUS, file.slice(1)), format: job.format, w, h, to, quality, skip: job.skip };
  const all = Object.values(steps(field, picture, threads, values.budget));
  const sum = (of) => all.reduce((total, x) => total + x.r[of], 0);
  return { lib: all.map((x) => `${x.lib} ${x.r.version}`).join(' + '), best_ns: sum('best_ns'), cycles: sum('cycles'), bytes_out: all.at(-1).r.bytes_out };
}

console.log(`${cpus()[0].model}, ${cpus().length} cores, load ${loadavg()[0].toFixed(0)}\n`);
const rows = jobs.map(entry);
for (let round = 1; round <= Number(values.rounds); round++) {
  console.error(`round ${round} of ${values.rounds}`);
  for (const row of rows) {
    const { job, field, ours, rival } = row;
    for (const threads of [1, 0]) {
      for (const x of field[threads]) {
        const r = run(x.tool, x.lib, job, threads, values.budget);
        rival[threads] = best(rival[threads], r && { ...r, lib: `${x.lib} ${r.version}` });
      }
      ours[threads] = best(ours[threads], run(OURS, 'imagefast', { args: job.ours ?? job.args }, threads, values.budget));
      if (job.op === 'thumb') rival[threads] = best(rival[threads], combined(row, threads));
    }
  }
  const numbers = rows.map(({ job, ours, rival }) => ({ name: job.name, ours, rival }));
  if (values.json) writeFileSync(values.json, JSON.stringify(numbers, null, 1));
}

console.log(
  '| Job | Fastest rival | Rival, 1 core | Rival, all cores | Ours, 1 core | Ours, all cores | Speedup, all cores | Speedup, 1 core (cycles) | File, rival / ours |',
);
console.log('|---|---|--:|--:|--:|--:|--:|--:|--:|');
for (const { job, ours, rival } of rows) {
  const fastest = rival[0]?.best_ns < rival[1]?.best_ns ? rival[0] : (rival[1] ?? rival[0]);
  console.log(
    `| ${job.name} | ${fastest?.lib ?? 'none'} | ${ms(rival[1])} | ${ms(rival[0])} | ${ms(ours[1])} | ${ms(ours[0])} | ` +
      `${times(fastest?.best_ns, ours[0]?.best_ns)} | ${times(rival[1]?.cycles, ours[1]?.cycles)} | ` +
      `${job.op === 'encode' || job.op === 'thumb' ? `${size(fastest)} / ${size(ours[0])}` : ''} |`,
  );
}
