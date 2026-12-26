# imagefast in Blood

One library that turns any image into a smaller one. It reads camera RAW, JPEG, PNG, WebP, HEIC, AVIF, JPEG XL, TIFF, PSD,
GIF, BMP, ICO, QOI, PNM and TGA, and writes JPEG, WebP, AVIF, JPEG XL, PNG, GIF, BMP, QOI, PNM and TGA. Written in
[Blood](https://github.com/anomalyco/blood) without C code and without dependencies, for desktops, servers and, as
WebAssembly, for browsers.

```blood
let picture = imagefast.thumbnail(bytes, imagefast.Box { width: 1024 })?
let file = imagefast.encode(picture.pixels, .Webp { quality: 80 })?
```

## Use it

Needs [Blood](https://github.com/anomalyco/blood) 0.0.23, pinned in `workspace.blood`, and Clang. All commands run here.

**From Blood.** `imagefast` has everything; each format is a package of its own (`pix.jpeg`, `pix.heic`, ...), so a program
links only what it names. Add the folders `imagefast` and `pix` to your workspace, and the packages to your manifest:

```blood
Package {
    name: "app"
    entry: "app.main"
    caps: [.Env, .Fs, .Stdio, .Scheduler]
    deps: [Dep { name: "imagefast" }, Dep { name: "pix" }, Dep { name: "pix.color" }]
}
```

The work runs on all cores through `std.tasks.Tasks`:

```blood
provide { std.tasks.PoolTasks } {
    let info = imagefast.probe(bytes)?                             // size and orientation from the header
    let image = imagefast.decode(bytes, pix.Options {})?           // every pixel, as stored
    let tile = imagefast.thumbnail(bytes, imagefast.Box { width: 256, height: 256, fit: .Cover })?  // upright, sRGB
    let rgba = pix.color.into_rgba(move tile.pixels)               // for a screen; encoders take `tile.pixels` as they are
}
```

`probe` nearly always gets by with the first 64 KB of a file, so it can run while the rest is still arriving. TIFF and RAW
files have to be complete.

Everything fails with a `pix.Error`: `Malformed` for a broken file, `Unsupported` for one that the library does not read, and
`TooLarge` for more than `max_pixels` or for sides that the format to write has no room for.

**From the shell.**

```bash
blood build imagefast.cli.main -o imagefast-cli --opt 3 --lto thin
./imagefast-cli info photo.nef
./imagefast-cli convert photo.heic small.webp --width 1024 --quality 80
```

**From C, Swift, Python and others.** Functions over buffers that the caller owns, to be called from any thread:
`imagefast_probe`, `imagefast_thumbnail` and `imagefast_transcode`, and for RAW files `imagefast_camera_jpeg` and
`imagefast_camera_name`. This writes the library and its header:

```bash
blood build imagefast.cabi -o libimagefast.dylib --emit cdylib --emit-header=imagefast.h --opt 3 --lto thin
```

```c
uint32_t info[6];                                /* width, height, source width and height, orientation, format */
size_t room = 1024 * 1024 * 4 + 65536;           /* for a picture of up to 1024 by 1024 pixels */
uint8_t *out = malloc(room);
int64_t size = imagefast_transcode(bytes, length, 1024, 1024, false, 1 /* WebP */, 80, out, room, info, 6);
if (size <= 0) { /* -1 malformed, -2 unsupported, -3 too large, -4 `out` is too small, 0 a wrong pointer or a defect */ }
```

[imagefast/cabi/cabi.blood](imagefast/cabi/cabi.blood) lists the encodings, [imagefast/abi.blood](imagefast/abi.blood)
describes the buffers and results.

**In the browser, in Node, Deno and Bun.** `imagefast.cabi` is also the full WebAssembly module. `imagefast.web.raw`,
`.heic`, `.avif`, `.jxl`, `.tiff` and `.psd` read one format each, for pages that let the browser do the rest. Apple's Clang
cannot build them: `brew install llvm lld` first.

```bash
blood build imagefast.cabi -o imagefast.wasm --target wasm32-unknown-unknown --emit cdylib --opt 3
```

```js
import { load } from './imagefast/web/loader.js';

const images = await load(fetch('imagefast.wasm')); // or the bytes: `await readFile('imagefast.wasm')` in Node
const bytes = await (await fetch('photo.heic')).arrayBuffer();
const { file, width, height } = await images.transcode(bytes, { width: 1024, type: 'image/webp', quality: 80 });
const { data } = await images.thumbnail(bytes, { width: 256, height: 256, cover: true }); // RGBA, also in the small modules
```

For RAW files, `cameraJpeg(bytes, 1600)` gives the JPEG that the camera left in the file, untouched, and `cameraName(bytes)`
the camera.

`transcode` writes `image/jpeg`, `image/webp`, `image/webp;lossless`, `image/avif`, `image/jxl`, `image/jxl;lossless`,
`image/png`, `image/png;fast`, `image/gif`, `image/bmp`, `image/qoi`, `image/x-portable-anymap` and `image/x-tga`. Errors
have a `code` such as `malformed` or `unsupported`. A call keeps its thread busy until it is done, so pages use a worker.

Build native code with `--lto thin`: without it the compiler cannot inline across object files, which costs up to 40 % of the
speed. On Intel Macs it has to be `--lto full`, because Blood 0.0.23 fails to link anything else for them.

## Platforms

Tested on Apple silicon, on Intel under Rosetta and as WebAssembly. All three write the same bytes, except for developed RAW
files and lossy JPEG XL: WebAssembly cannot multiply and add without rounding in between, so single samples differ by one
level there. Intel builds need a processor with AVX2 and FMA, and browsers need SIMD: Chrome 91, Firefox 89, Safari 16.4 or
later. Static libraries for iOS and Linux build and link but have not been run, and Windows is untested.

## Speed

Each row names the fastest of 41 C, C++ and Rust libraries for that job, with its best time on one core or all. "Ours" uses
all cores. "On one core" compares processor cycles and so leaves out what threads gain. Decoding ends in RGBA pixels.
Measured on an Apple M3 Max that was busy with other work: [bench/RESULTS.md](bench/RESULTS.md) has all jobs,
[bench/README.md](bench/README.md) the rules.

| Job | Fastest other library | Its time | Ours | Faster | On one core |
|---|---|--:|--:|--:|--:|
| JPEG decode, 12 MP | libjpeg-turbo | 39.3 ms | 3.59 ms | 11x | 1.3x |
| JPEG decode, 24 MP for 512 px | ImageIO | 41.7 ms | 1.66 ms | 25x | 2.7x |
| JPEG encode, 12 MP | libjpeg-turbo | 24.6 ms | 1.74 ms | 14x | 1.3x |
| PNG decode, 12 MP photo | zune-png | 91.4 ms | 16.5 ms | 5.6x | 1.5x |
| PNG encode, 12 MP, fastest level | png | 54.5 ms | 4.87 ms | 11x | 1.6x |
| PNG encode, 12 MP, level 6 | mtpng | 151 ms | 118 ms | 1.3x | 0.9x |
| WebP decode, 12 MP lossy | libwebp | 135 ms | 109 ms | 1.2x | 1.1x |
| WebP encode, 12 MP lossy | libwebp | 966 ms | 31.3 ms | 31x | 4.1x |
| AVIF decode, 12 MP in 48 tiles | libavif with dav1d | 364 ms | 38.5 ms | 9.5x | 1.1x |
| AVIF encode, 12 MP | libaom, speed 9 | 144 ms | 42.8 ms | 3.4x | 1.2x |
| HEIC decode, 12 MP in 48 tiles | heic-rs | 36.0 ms | 26.1 ms | 1.4x | 1.9x |
| JPEG XL decode, 12 MP lossy | libjxl | 29.4 ms | 38.2 ms | 0.8x | 1.3x |
| JPEG XL encode, 12 MP lossless | libjxl, effort 1 | 6.70 ms | 13.1 ms | 0.5x | 0.4x |
| JPEG XL encode, 12 MP lossless, small files | libjxl, effort 3 | 116 ms | 18.4 ms | 6.3x | 11x |
| GIF decode, 12 MP | image | 74.4 ms | 2.23 ms | 33x | 5.8x |
| TIFF decode, 12 MP LZW | ImageIO | 120 ms | 12.5 ms | 9.6x | 3.4x |
| RAW to RGB, CR2, 24 MP | rawler | 481 ms | 20.2 ms | 24x | 6.3x |
| RAW to RGB, CR3, 32 MP | rawler | 532 ms | 51.3 ms | 10x | 3.4x |
| RAW to RGB, RW2, 20 MP | rawler | 141 ms | 9.03 ms | 16x | 5.3x |
| Resize 12 MP to 1024 px, Lanczos3 | pic-scale | 2.40 ms | 0.63 ms | 3.8x | 2.6x |
| 12 MP JPEG to 1024 px JPEG | C libraries combined | 39.1 ms | 2.90 ms | 13x | 1.6x |
| 24 MP JPEG to 512 px WebP | C libraries combined | 56.1 ms | 3.94 ms | 14x | 3.1x |

22 of 51 jobs run at least ten times as fast as with the best other library. Most of that comes from using every core
for one image, where most libraries use one. On one core the lead is mostly 1.1 to 3 times, and 3 to 6 times for RAW, for GIF
and for writing lossy WebP. Libraries that use all cores themselves come close, as with HEIC and with PNG at level 6. Slower
than the best are reading JPEG XL on all cores and writing it without loss, there against files that are 18 % larger.

WebAssembly runs on one thread. Against what the imagefast package ships today, in Node:

| File | Today | These modules | Faster | Resized to 1024 px | To load, gzip: today / new |
|---|--:|--:|--:|--:|--:|
| HEIC, 12 MP in 48 tiles | 599 ms | 247 ms | 2.4x | 226 ms | 697 KB / 231 KB |
| HEIC, 1280x720 | 47 ms | 15 ms | 3.1x | 15 ms | 697 KB / 231 KB |
| TIFF, 12 MP LZW | 533 ms | 91 ms | 5.8x | 137 ms | 19 KB / 344 KB |
| TIFF, 1080p Deflate | 142 ms | 23 ms | 6.0x | 30 ms | 19 KB / 344 KB |
| PSD, 1080p | 41 ms | 9 ms | 4.8x | 20 ms | 3 KB / 192 KB |
| RAW, CR2, half size | 658 ms | 94 ms | 7.0x | 67 ms | 398 KB / 957 KB |
| RAW, NEF, half size | 273 ms | 38 ms | 7.1x | 18 ms | 398 KB / 957 KB |
| RAW, ARW, half size | 197 ms | 41 ms | 4.8x | 20 ms | 398 KB / 957 KB |

The module with everything is 5.6 MB, or 2 MB with gzip.

## Limits

- Pictures have 8 bits per channel. High dynamic range is toned down to sRGB, deeper samples are rounded.
- Of an animation or a file with several pages, only the first picture counts. Of an icon it is the largest.
- Written files carry no metadata: thumbnails are upright and in sRGB, so they need none.
- Developed RAW files get the camera's white balance and one tone curve for all makers, not the camera's own style. Only
  the tone maps and tone curves that phones store in their DNG files are applied.
- Not read: Nikon's High Efficiency files, compressed files of the Sony A7 V, Hasselblad multi-shot files, video frames in
  HEIC, PSD files without a merged picture (they give the small preview inside), and TIFF with LogLuv, ThunderScan or LZMA.
- Not written: HEIC, TIFF, PSD, RAW.

## Test

```bash
blood check && blood test
node --test imagefast/web/loader.test.mjs
```

[DESIGN.md](DESIGN.md) explains the structure and the contracts, [bench/README.md](bench/README.md) the measurements,
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) lists the projects that code was adapted from.
