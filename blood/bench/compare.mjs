#!/usr/bin/env node
// Runs this library and the C and Rust reference tools on the same jobs, in turns, and prints one row per job.
//
//   node blood/bench/compare.mjs [NAME...] [--rounds 3] [--budget 400] [--json FILE]
//
// NAME picks jobs whose name contains it. Environment: IFX_TOOL (this library's `imagefast.bench` program), IFX_REFC and
// IFX_REFRS (the reference tools, see reference/), IFX_CORPUS (the test files).
//
// The rival of a job is the fastest of all libraries that can do it: each gets a short run, then the best two and this
// library take turns. Every round goes through all jobs, so that each job meets the machine at several moments, and every
// number is the best of all rounds. "all cores" gives both sides every core they can use.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, loadavg } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { rounds: { type: 'string', default: '3' }, budget: { type: 'string', default: '400' }, json: { type: 'string' } },
});
const { IFX_TOOL, IFX_REFC, IFX_REFRS, IFX_CORPUS } = process.env;
if (!IFX_TOOL || !IFX_CORPUS || !(IFX_REFC || IFX_REFRS)) throw new Error('set IFX_TOOL, IFX_CORPUS and IFX_REFC or IFX_REFRS');

const jobs = JSON.parse(readFileSync(new URL('./jobs.json', import.meta.url), 'utf8')).filter(
  (j) => !positionals.length || positionals.some((p) => j.name.includes(p)),
);

// jobs.json: `args` as the reference tools take them (`@` is IFX_CORPUS), `ours` where this library's differ, `skip` for
// libraries that would do another job under the same name.

/** One run; undefined when the library refuses the job. */
function run(tool, lib, job, threads, budget) {
  const args = [
    lib,
    ...job.args.map((a) => (a.startsWith('@') ? join(IFX_CORPUS, a.slice(1)) : a)),
    '--budget',
    String(budget),
    '--threads',
    threads === 1 ? '1' : '0',
  ];
  const env = threads === 1 ? { ...process.env, BLOOD_THREADS: '1', RAYON_NUM_THREADS: '1', OMP_NUM_THREADS: '1' } : process.env;
  const r = spawnSync(tool, args, { env, encoding: 'utf8', timeout: 60_000 });
  const line = r.stdout?.trim().split('\n').at(-1);
  return r.status === 0 && line?.startsWith('{') ? JSON.parse(line) : undefined;
}

/** `[tool, library]` pairs that say they can do `op` on `format`. */
function rivals(op, format) {
  return [IFX_REFC, IFX_REFRS]
    .filter((t) => t && existsSync(t))
    .flatMap((tool) =>
      spawnSync(tool, ['list'], { encoding: 'utf8' })
        .stdout.split('\n')
        .map((l) => l.trim().split(/\s+/))
        .filter(([, o, f]) => o === op && (!f || f === format || op === 'resize'))
        .map(([lib]) => [tool, lib]),
    );
}

/** The faster of two runs, with the lesser cycles of both. */
const best = (a, b) => (a && b ? { ...(b.best_ns < a.best_ns ? b : a), cycles: Math.min(a.cycles, b.cycles) } : (a ?? b));
const ms = (r) => (r ? `${(r.best_ns / 1e6).toFixed(r.best_ns < 1e7 ? 2 : 1)} ms` : '-');
const times = (a, b) => (a && b ? `${(a / b).toFixed(1)}x` : '-');
const size = (r) => (r ? (r.bytes_out < 1e6 ? `${(r.bytes_out / 1e3).toFixed(0)} KB` : `${(r.bytes_out / 1e6).toFixed(2)} MB`) : '-');

/** What to measure for a job. The fastest library on one core need not be the fastest on all. */
function entry(job) {
  const field = rivals(job.op, job.format).filter(([, lib]) => !job.skip?.includes(lib));
  const shortlist = (threads, by) =>
    field
      .map(([tool, lib]) => ({ tool, lib, r: run(tool, lib, job, threads, 60) }))
      .filter((x) => x.r)
      .sort((a, b) => a.r[by] - b.r[by])
      .slice(0, 2);
  // Other programs on the machine change the time of a run, but hardly its cycles.
  return { job, field: { 1: shortlist(1, 'cycles'), 0: shortlist(0, 'best_ns') }, ours: {}, rival: {} };
}

console.log(`${cpus()[0].model}, ${cpus().length} cores, load ${loadavg()[0].toFixed(0)}\n`);
const rows = jobs.map(entry);
for (let round = 1; round <= Number(values.rounds); round++) {
  console.error(`round ${round} of ${values.rounds}`);
  for (const { job, field, ours, rival } of rows) {
    for (const threads of [1, 0]) {
      for (const x of field[threads]) {
        const r = run(x.tool, x.lib, job, threads, values.budget);
        rival[threads] = best(rival[threads], r && { ...r, lib: `${x.lib} ${r.version}` });
      }
      ours[threads] = best(ours[threads], run(IFX_TOOL, 'imagefast', { args: job.ours ?? job.args }, threads, values.budget));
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
