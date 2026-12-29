// What compare.mjs and mixed.mjs share: the programs of both sides and how to run them.
//
// Environment: IFX_TOOL (this library's `imagefast.bench` program), IFX_REFC and IFX_REFRS (the reference tools, see
// reference/), IFX_CORPUS (the test files that `@` stands for in jobs.json).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { IFX_TOOL, IFX_REFC, IFX_REFRS, IFX_CORPUS = '' } = process.env;
if (!IFX_TOOL || !(IFX_REFC || IFX_REFRS)) throw new Error('set IFX_TOOL, and IFX_REFC or IFX_REFRS');
export const OURS = IFX_TOOL;

/** One run on `threads` cores, 0 for all; undefined when the library refuses the job. */
export function run(tool, lib, job, threads, budget) {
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
export function rivals(op, format) {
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

/** Apple's libraries hand these formats to the media engine, the GPU or several cores, so they have no number for one core. */
export const onCores = (lib, format) => !/^(imageio|coreimage)/.test(lib) || !['jpeg', 'raw', 'heic', 'avif', 'jxl'].includes(format);

/** The faster of two runs, with the lesser cycles of both. */
export const best = (a, b) => (a && b ? { ...(b.best_ns < a.best_ns ? b : a), cycles: Math.min(a.cycles, b.cycles) } : (a ?? b));

/** Entries that do another job under the same name: samples instead of a picture. */
const SAMPLES = ['libraw-unpack', 'rawler-unpack', 'rawloader'];

const pixels = mkdtempSync(join(tmpdir(), 'steps-'));
process.on('exit', () => rmSync(pixels, { recursive: true }));
const pixelsOf = (lib) => join(pixels, lib);

/**
 * The other side of a job from a file to a smaller one, as strong as it can get: the fastest library to read the file, then
 * the fastest to resize and the fastest to write, as `{ read, resize, write }`. Choosing them, handing pixels from one to the
 * next, turning pictures upright and converting colours cost nothing. On one core cycles decide, which other programs hardly
 * change. `skip` names encoders that would write another kind of file. `field` keeps the best runs so far: the first call with
 * it tries every library, later ones the best two.
 */
export function steps(field, { file, format, w, h, to, quality, skip = [] }, threads, budget) {
  // Runs are kept per input size: a library that reads a smaller picture must not be credited with a time for a bigger one.
  const contest = (step, libraries, args, size = '') => {
    const key = step + threads + size;
    const entrants = (field[key] ??= libraries().map(([tool, lib]) => ({ tool, lib })));
    for (const x of entrants) x.r = best(x.r, run(x.tool, x.lib, { args: [...args, '--dump', pixelsOf(x.lib)] }, threads, budget));
    const by = threads === 1 ? 'cycles' : 'best_ns';
    const left = entrants.filter((x) => x.r).sort((a, b) => a.r[by] - b.r[by]);
    if (!left.length) throw new Error(`no other library for ${file}`);
    field[key] = left.slice(0, 2);
    return left[0];
  };
  const readers = () => rivals('decode', format).filter(([, lib]) => !SAMPLES.includes(lib) && (threads === 0 || onCores(lib, format)));
  const read = contest('read', readers, ['decode', file, '--want', String(Math.max(w, h))]);
  // Their pictures lie as they are stored.
  const target = (read.r.w > read.r.h === w > h ? [w, h] : [h, w]).map(String);
  const same = read.r.w === Number(target[0]) && read.r.h === Number(target[1]);
  const resize = same
    ? undefined
    : contest(
        'resize',
        () => rivals('resize', 'rgba'),
        ['resize', pixelsOf(read.lib), String(read.r.w), String(read.r.h), ...target],
        `${read.r.w}x${read.r.h}`,
      );
  const writers = () => rivals('encode', to).filter(([, lib]) => !skip.includes(lib));
  const source = resize ? target.join('x') : `${read.r.w}x${read.r.h}`;
  const write = contest('write', writers, ['encode', to, pixelsOf((resize ?? read).lib), ...target, '--quality', quality], source);
  return Object.fromEntries(Object.entries({ read, resize, write }).filter(([, x]) => x));
}
