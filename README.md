# imagefast

One library that turns images of 15 formats into smaller ones. It reads camera RAW, JPEG, PNG, WebP, HEIC, AVIF, JPEG
XL, TIFF, PSD, GIF, BMP, ICO, QOI, PNM and TGA, and writes JPEG, WebP, AVIF, JPEG XL, PNG, GIF, BMP, QOI, PNM and TGA.
Written in [Blood](https://github.com/anomalyco/blood) without C code and without dependencies, for desktops, servers
and, as WebAssembly, for browsers. HEIC is [an option](#heic-files), because its decoder may need a patent licence.

```blood
let picture = imagefast.thumbnail(bytes, imagefast.Box { width: 1024 })?
let file = imagefast.encode(picture.pixels, .Webp { quality: 80 })?
```

The library is new: this is an alpha, and names can still change. For web pages there is the npm package
[`imagefast`](js/README.md), which leaves most of the work to the browser.

## Use it

**Ready built.** A [release](https://github.com/smart-byte/imagefast/releases) has the program for the shell, the library for C
and the WebAssembly modules, all without HEIC. `macos-arm64` needs macOS 15, `linux-x64` and `linux-arm64` need glibc 2.34, and
`web` has the modules.

```bash
curl -L https://github.com/smart-byte/imagefast/releases/latest/download/imagefast-macos-arm64.tar.gz | tar xz
./imagefast-macos-arm64/imagefast convert photo.nef small.webp --width 1024 --quality 80
```

Use `curl` for it: macOS refuses to start a program that a browser fetched and Apple has not checked.

Everything else needs [Blood](https://github.com/anomalyco/blood) 0.0.26 and Clang. Apart from the first, all commands run here.

**From Blood.** Add the shared types, the conversion to RGBA and the library to your project, in this order:

```bash
blood pkg add github:smart-byte/imagefast@v0.1.0 --path pix
blood pkg add github:smart-byte/imagefast@v0.1.0 --path pix/color --name pix.color --caps Scheduler
blood pkg add github:smart-byte/imagefast@v0.1.0 --path imagefast --caps Scheduler
```

Blood lets fetched packages use several threads only if you allow it, one by one. The last command prints a `Grant` line for
each: put them into `grants: [...]` of your `workspace.blood`, or of `package.blood` if there is no workspace, and run it again.
`imagefast` has every format but HEIC. Each one is also a package of its own, so a program that only reads JPEG files takes
`--path pix/jpeg --name pix.jpeg` instead of `imagefast` and links nothing else.

The work runs on all cores through `std.tasks.Tasks`, which `main` provides:

```blood
provide { std.tasks.PoolTasks } {
    let info = imagefast.probe(bytes)?                             // size and orientation from the header
    let image = imagefast.decode(bytes, pix.Options {})?           // every pixel, as stored
    let tile = imagefast.thumbnail(bytes, imagefast.Box { width: 256, height: 256, fit: .Cover })?  // upright, sRGB
    let rgba = pix.color.into_rgba(move tile.pixels)               // for a screen; encoders take `tile.pixels` as they are
}
```

`probe` nearly always gets by with the first 64 KB of a file, so it can run while the rest is still arriving. TIFF and RAW
files have to be complete, and so do WebP and PNG files that carry their orientation behind the image data.

Everything fails with a `pix.Error`: `Malformed` for a broken file, `Unsupported` for one that the library does not read, and
`TooLarge` for more than `max_pixels` or for sides that the format to write has no room for.

**From the shell.**

```bash
blood build imagefast.cli.main -o imagefast-cli --opt 3 --lto thin
./imagefast-cli info photo.nef
./imagefast-cli convert photo.nef small.webp --width 1024 --quality 80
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
int64_t size = imagefast_transcode(bytes, length, 1024, 1024, 0 /* flags */, 1 /* WebP */, 80, out, room, info, 6);
if (size <= 0) { /* -1 malformed, -2 unsupported, -3 too large, -4 `out` is too small, 0 a wrong pointer or a defect */ }
```

[imagefast/cabi/cabi.blood](imagefast/cabi/cabi.blood) lists the flags and encodings, [imagefast/abi.blood](imagefast/abi.blood)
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
const bytes = await (await fetch('photo.nef')).arrayBuffer();
const { file, width, height } = await images.transcode(bytes, { width: 1024, type: 'image/webp', quality: 80 });
const { data } = await images.thumbnail(bytes, { width: 256, height: 256, cover: true }); // RGBA, also in the small modules
```

For RAW files, `cameraJpeg(bytes, 1600)` gives the JPEG that the camera left in the file, its picture untouched and its
orientation set right, and `cameraName(bytes)` the camera. If that was set to Adobe RGB, browsers show the JPEG a little
dull; `thumbnail` converts it.

`transcode` writes `image/jpeg`, `image/webp`, `image/webp;lossless`, `image/avif`, `image/jxl`, `image/jxl;lossless`,
`image/png`, `image/png;fast`, `image/gif`, `image/bmp`, `image/qoi`, `image/x-portable-anymap` and `image/x-tga`. Errors
have a `code` such as `malformed` or `unsupported`. A call keeps its thread busy until it is done, so pages use a worker.

### HEIC files

Every build recognises them and tells their size, but only packages with `heic` in their name decode them, because you may
need a licence for the patents on HEVC: see [PATENTS.md](PATENTS.md). Everything else is the same with them, down to the names
of the functions, and all other files give the same pictures.

| Without HEIC | With HEIC |
|---|---|
| `imagefast.decode`, `imagefast.thumbnail` | `imagefast.heic.decode`, `imagefast.heic.thumbnail` |
| `blood build imagefast.cli.main` | `blood build imagefast.heic.cli.main` |
| `blood build imagefast.cabi`, for C and for WebAssembly | `blood build imagefast.heic.cabi` |

A page that has the module without HEIC can load the small one, `imagefast.web.heic`, once `probe` says `heic`.

### RAW files

They hold what the sensor saw and nearly always a JPEG that the camera made of it. As usual, decoders and converters
develop the sensor (`decode`, `convert` in the shell), while thumbnails take the camera's JPEG if it is large enough
(`thumbnail`, `transcode`), which is two to five times faster. `camera_jpeg` in `pix.Options` and in `imagefast.Box` changes that,
`--camera-jpeg` in the shell, `cameraJpeg: false` in JavaScript, and 2 among the flags in C.

### Build options

Build native code with `--lto thin`: without it the compiler cannot inline across object files, which costs up to 40 % of the
speed.

## Platforms

Tested on Apple silicon, on Linux for ARM with glibc and with musl, on macOS and Linux for Intel under Rosetta, and as
WebAssembly. All write the same bytes, with three exceptions in WebAssembly: developed RAW files, lossy JPEG XL and a few AVIF
files. It cannot multiply and add without rounding in between, so single samples differ slightly there. Static libraries for
iOS build and link but have not been run, and Windows is untested.

Intel builds need a processor with AVX2 and FMA, builds for Linux on ARM one with ARMv8.2 and dot product, and browsers need
SIMD: Chrome 91, Firefox 89, Safari 16.4 or later. With musl, as on Alpine, a picture takes about twice as long as with glibc.

## Speed

Each row names the fastest of 44 other libraries for that job, with its best time on one core or all. "Ours" uses all cores.
"On one core" compares processor cycles and so leaves out what threads gain. Decoding ends in RGBA pixels. Measured on an
Apple M3 Max: [bench/RESULTS.md](bench/RESULTS.md) has all jobs, [bench/README.md](bench/README.md) the libraries and rules.

| Job | Fastest other library | Its time | Ours | Faster | On one core |
|---|---|--:|--:|--:|--:|
| JPEG decode, 12 MP | ImageIO, with the chip's JPEG decoder | 25.6 ms | 3.42 ms | 7.5x | 1.3x |
| JPEG decode, 24 MP for 512 px | ImageIO, with the chip's JPEG decoder | 35.9 ms | 1.64 ms | 22x | 3.0x |
| JPEG encode, 12 MP | libjpeg-turbo | 23.7 ms | 1.64 ms | 14x | 1.3x |
| PNG decode, 12 MP photo | zune-png | 86.2 ms | 15.2 ms | 5.7x | 1.5x |
| PNG encode, 12 MP, fastest level | png | 54.1 ms | 4.38 ms | 12x | 1.6x |
| PNG encode, 12 MP, level 6 | mtpng, level 6 | 307 ms | 46.1 ms | 6.7x | 0.9x |
| WebP decode, 12 MP lossy | libwebp | 116 ms | 96.2 ms | 1.2x | 1.1x |
| WebP encode, 12 MP lossy | libwebp, method 4 | 817 ms | 21.1 ms | 39x | 4.1x |
| AVIF decode, 12 MP | libavif with dav1d | 28.4 ms | 20.9 ms | 1.4x | 0.8x |
| AVIF decode, 12 MP in 48 tiles | libheif with dav1d | 46.8 ms | 24.8 ms | 1.9x | 0.9x |
| AVIF encode, 12 MP | libaom, speed 9 | 51.8 ms | 33.1 ms | 1.6x | 1.0x |
| HEIC decode, 12 MP in 48 tiles | heic-rs | 29.6 ms | 14.1 ms | 2.1x | 1.9x |
| JPEG XL decode, 12 MP lossy | libjxl | 27.1 ms | 22.6 ms | 1.2x | 1.2x |
| JPEG XL encode, 12 MP lossless | libjxl, effort 1 | 6.21 ms | 10.5 ms | 0.6x | 0.4x |
| JPEG XL encode, 12 MP lossless, small files | libjxl, effort 3 | 95.6 ms | 18.2 ms | 5.3x | 11x |
| GIF decode, 12 MP | wuffs | 34.0 ms | 2.05 ms | 17x | 2.6x |
| TIFF decode, 12 MP LZW | ImageIO | 105 ms | 11.1 ms | 9.4x | 3.4x |
| RAW to RGB, CR2, 24 MP | Core Image, with the GPU | 113 ms | 18.7 ms | 6.0x | 6.5x |
| RAW to RGB, CR3, 32 MP | rawler | 247 ms | 40.3 ms | 6.1x | 3.4x |
| RAW to RGB, RW2, 20 MP | rawler | 79.7 ms | 8.41 ms | 9.5x | 5.2x |
| RAW for 1024 px, CR2, from the sensor | Core Image, with the GPU | 85.9 ms | 6.41 ms | 13x | 10x |
| RAW for 1024 px, CR2, the camera's JPEG | ImageIO | 32.9 ms | 2.42 ms | 14x | 1.9x |
| Resize 12 MP to 1024 px, Lanczos3 | pic-scale | 2.29 ms | 0.59 ms | 3.9x | 2.6x |
| 12 MP JPEG to 1024 px JPEG | ImageIO + libjpeg-turbo | 28.0 ms | 2.67 ms | 10x | 1.6x |
| 24 MP JPEG to 512 px WebP | ImageIO + libwebp | 49.4 ms | 3.70 ms | 13x | 3.1x |

16 of 54 jobs run at least ten times as fast as with the best other library. Most of that comes from using every core
for one image, where most libraries use one. On one core the lead is mostly 1.1 to 3 times, and 3 to 10 times for
developing RAW files and for writing lossy WebP; in seven jobs, reading AVIF among them, another library needs fewer cycles.
A server that keeps every core busy with a file of its own gains that much and no more.

Not every row is a clear win. Reading ordinary WebP photos, JPEG XL and AVIF is less than twice as fast, and libjxl at effort 1
writes lossless JPEG XL 1.7 times as fast as this library, in files that are 18 % larger. ImageIO reads large JPEG files with
a decoder in the chip. Against libjpeg-turbo, the fastest one in software, the lead is 11 times. libwebp is set to its
default method 4. With its fastest, method 0, it needs 315 ms, for files that are 9 % larger than ours.

Sixty files in twelve formats, in random order, become JPEGs of 1024 pixels in 372 ms with the same call for all. The fastest
library for each step of each file, fourteen in all, takes 1451 ms, although choosing them and handing pixels from one to the
next costs nothing there. On one core that is 2.3 times as much.

WebAssembly runs on one thread. Against version 0.1.0 of the npm package, in Node:

| File | npm package | These modules | Faster | Resized to 1024 px | To load, gzip: package / module |
|---|--:|--:|--:|--:|--:|
| HEIC, 12 MP in 48 tiles | 594 ms | 257 ms | 2.3x | 217 ms | 715 KB / 246 KB |
| HEIC, 1280x720 | 33 ms | 13 ms | 2.6x | 15 ms | 715 KB / 246 KB |
| TIFF, 12 MP LZW | 446 ms | 99 ms | 4.5x | 114 ms | 30 KB / 357 KB |
| TIFF, 1080p Deflate | 97 ms | 16 ms | 6.1x | 24 ms | 30 KB / 357 KB |
| PSD, 1080p | 28 ms | 6 ms | 4.9x | 13 ms | 1 KB / 198 KB |
| RAW, CR2, half size | 598 ms | 97 ms | 6.2x | 86 ms | 410 KB / 976 KB |
| RAW, NEF, half size | 222 ms | 35 ms | 6.3x | 33 ms | 410 KB / 976 KB |
| RAW, ARW, half size | 112 ms | 33 ms | 3.3x | 30 ms | 410 KB / 976 KB |

## Size

The library for C is one file of 5.4 MB for Apple silicon after `strip -x`, or 2.8 MB with gzip; with HEIC it is 5.6 MB.
It needs nothing but the system's C library. Seventeen libraries that are usual for the same formats, trimmed to this job and
linked into one file, take 7.5 MB against 5.6 MB for this library, both with HEIC. Compiled for size, with `--opt s`, it is
5.7 MB against 4.0 MB ([bench/README.md](bench/README.md#size)). The full WebAssembly module is 5.2 MB, or 2.0 MB with gzip.

## Limits

- Pictures have 8 bits per channel. High dynamic range is toned down to sRGB, deeper samples are rounded.
- Of an animation or a file with several pages, only the first picture counts. Of an icon it is the largest.
- Written files carry no metadata: thumbnails are upright and in sRGB, so they need none.
- Developed RAW files get the camera's white balance and one tone curve for all makers, not the camera's own style. Only
  the tone maps and tone curves that phones store in their DNG files are applied.
- RAW files that are not developed give the JPEG inside, which can be small: Nikon's High Efficiency files, compressed files
  of the Sony A7 V, Hasselblad multi-shot files, and files of the Nikon E5700 and the Sony F828.
- Not read: video frames in HEIC, PSD files without a merged picture (they give the small preview inside), and TIFF with
  LogLuv, ThunderScan, LZMA, or arithmetic-coded JPEG in several strips or tiles.
- JPEG files whose height comes from a DNL marker (zero lines in the frame header) are refused.
- Not written: HEIC, TIFF, PSD, RAW.
- Time and memory depend on the size that a file claims for its picture, not on the size of the file. A few hundred bytes of
  JPEG XL or arithmetic-coded JPEG can take minutes at the limit of 268 million pixels. For files from strangers set a lower
  `max_pixels`, or call `probe` first.

## Test

```bash
blood check && blood test
node --test imagefast/web/loader.test.mjs
```

[DESIGN.md](DESIGN.md) explains the structure and the contracts, [bench/README.md](bench/README.md) the measurements.

## Licence and patents

The code is under the [MIT licence](LICENSE). Parts were adapted from other projects, which
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) lists with their licences.

The MIT licence gives no rights under patents of third parties, and that matters for HEIC: its pictures are compressed with
HEVC, which is covered by patents of many companies. If you distribute a product with the HEIC decoder, or offer it as a
service, you may need a licence from them. That is why the decoder is [an option](#heic-files). [PATENTS.md](PATENTS.md) says
which packages contain it, and holds the patent licence for AV1. Pass on these three files with every build.

This product includes DNG technology under license by Adobe.
