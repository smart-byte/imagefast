#!/usr/bin/env node
// The library's WebAssembly modules against libheif-js, UTIF, and the PSD reader and LibRaw module of this package.
// Everything runs in this process on one thread, as it would in one worker.
//
//   node js/bench/web.mjs [NAME...] [--rounds 5]
//
// Needs `bun install` and `npm run build` in js/ (the download sizes are read from dist/). Environment: IFX_WEB (folder
// with heic.wasm, tiff.wasm, psd.wasm and raw.wasm, built from imagefast.web.*) and IFX_CORPUS (the test files, see
// ../../bench/README.md).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import { createServer } from 'vite';
import { load } from '../../imagefast/web/loader.js';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { rounds: { type: 'string', default: '5' } } });
const { IFX_WEB, IFX_CORPUS } = process.env;
if (!IFX_WEB || !IFX_CORPUS) throw new Error('set IFX_WEB and IFX_CORPUS');
const root = new URL('../', import.meta.url).pathname;
const vite = await createServer({
  root,
  configFile: false,
  appType: 'custom',
  logLevel: 'error',
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
});

/** The emitted worker chunks of the package that start with `prefix`: what a page downloads for that decoder. */
const emitted = (prefix) =>
  readdirSync(join(root, 'dist/assets'))
    .filter((f) => f.startsWith(prefix) && f.endsWith('.js'))
    .map((f) => `dist/assets/${f}`);

/** The other side: file bytes to pixels at the size that each decoder produces, and what a page has to load for it. */
const theirs = {
  heic: async () => {
    const { default: factory } = await import('libheif-js/libheif-wasm/libheif-bundle.mjs');
    const heif = await factory();
    return {
      files: [...emitted('worker-heic-'), 'dist/libheif.js'],
      decode: async (bytes) => {
        const images = new heif.HeifDecoder().decode(bytes);
        const image = images.find((i) => i.is_primary()) ?? images[0];
        const [width, height] = [image.get_width(), image.get_height()];
        const data = new Uint8ClampedArray(width * height * 4);
        await new Promise((done, fail) => image.display({ data, width, height }, (r) => (r ? done() : fail(new Error('libheif')))));
        for (const i of images) i.free();
        return { width, height };
      },
    };
  },
  tiff: async () => {
    const { default: UTIF } = await import('utif');
    return {
      files: emitted('worker-tiff-'),
      decode: (bytes) => {
        const pages = UTIF.decode(bytes.buffer);
        UTIF.decodeImage(bytes.buffer, pages[0], pages);
        UTIF.toRGBA8(pages[0]);
        return pages[0];
      },
    };
  },
  psd: async () => {
    const { decodePsd } = await vite.ssrLoadModule('/src/psddecode.ts');
    return { files: emitted('worker-psd-'), decode: (bytes) => decodePsd(bytes) };
  },
  raw: async () => {
    const { default: factory } = await vite.ssrLoadModule('/src/libraw.js');
    const url = `data:application/wasm;base64,${readFileSync(join(root, 'src/libraw.wasm')).toString('base64')}`;
    const m = await factory({ locateFile: () => url });
    return {
      files: [...emitted('worker-raw-'), 'dist/libraw.wasm'],
      // Half size, as the package does for files without a preview.
      decode: (bytes) => {
        const at = m._malloc(bytes.length);
        const p = m._lr_new();
        try {
          m.HEAPU8.set(bytes, at);
          if (m._lr_open(p, at, bytes.length) || m._lr_process(p, 1, 1, 0, 0, 0)) throw new Error('LibRaw');
          const image = m._lr_make_image(p);
          const [width, height] = [m._lr_img_width(image), m._lr_img_height(image)];
          const rgb = m.HEAPU8.slice(m._lr_img_data(image), m._lr_img_data(image) + m._lr_img_size(image));
          m._lr_free_image(image);
          return { width, height, rgb };
        } finally {
          m._lr_free(p);
          m._free(at);
        }
      },
    };
  },
};

const jobs = [
  ['HEIC, 12 MP in 48 tiles', 'heic', 'photo/photo-12mp-ebisu.heic'],
  ['HEIC, 1280x720', 'heic', 'heic/conformance-nokia/C001.heic'],
  ['TIFF, 12 MP LZW', 'tiff', 'tiff/photo-12mp-ebisu_lzw_predictor2.tif'],
  ['TIFF, 1080p Deflate', 'tiff', 'tiff/photo-1080p_deflate_predictor2.tif'],
  ['PSD, 1080p', 'psd', 'psd/photo-1080p_rgb_rle.psd'],
  ['RAW, CR2, half size', 'raw', 'raw/cr2/EOS_80D_1294.CR2'],
  ['RAW, NEF, half size', 'raw', 'raw/nef/DSC_0757.NEF'],
  ['RAW, ARW, half size', 'raw', 'raw/arw/DSC02484.ARW'],
].filter(([name]) => !positionals.length || positionals.some((p) => name.includes(p)));

async function timed(f) {
  const start = performance.now();
  const result = await f();
  return { ms: performance.now() - start, result };
}

const kb = (parts) => `${Math.round(parts.reduce((sum, p) => sum + gzipSync(p).length, 0) / 1000)} KB`;
const cache = {};
console.log('| File | npm package | Library | Speedup | Library, 1024 px | Speedup | To load, gzip: package / library |');
console.log('|---|---|---|---|---|---|---|');
for (const [name, kind, path] of jobs) {
  const module = join(IFX_WEB, `${kind}.wasm`);
  if (!existsSync(module)) continue;
  const wasm = readFileSync(module);
  const { old, ours } = (cache[kind] ??= { old: await theirs[kind](), ours: await load(wasm) });
  const file = readFileSync(join(IFX_CORPUS, path));
  const bytes = new Uint8Array(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
  const best = { old: Infinity, full: Infinity, small: Infinity };
  let width = 65535;
  for (let i = 0; i < Number(values.rounds); i++) {
    const a = await timed(() => old.decode(bytes));
    if (kind === 'raw') width = a.result.width;
    // Both sides develop the sensor of a RAW file.
    const b = await timed(() => ours.thumbnail(bytes, { width, cameraJpeg: false }));
    const c = await timed(() => ours.thumbnail(bytes, { width: 1024, cameraJpeg: false }));
    best.old = Math.min(best.old, a.ms);
    best.full = Math.min(best.full, b.ms);
    best.small = Math.min(best.small, c.ms);
  }
  const loads = `${kb(old.files.map((f) => readFileSync(join(root, f))))} / ${kb([wasm])}`;
  console.log(
    `| ${name} | ${best.old.toFixed(0)} ms | ${best.full.toFixed(0)} ms | ${(best.old / best.full).toFixed(1)}x | ` +
      `${best.small.toFixed(0)} ms | ${(best.old / best.small).toFixed(1)}x | ${loads} |`,
  );
}
await vite.close();
