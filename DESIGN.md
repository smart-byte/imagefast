# Design

One library that decodes, resizes and encodes every common image format, written in Blood, built from packages that work
alone. `imagefast` is the front door; `pix.*` are the parts.

## Goals

1. **Fast.** The target is ten times the fastest C, C++ or Rust library for the same job: file to pixels at the size
   asked for, and pixels to file. Where a format's structure rules that out, the benchmark table shows how far it gets.
2. **Small and portable.** No C, no runtime dependencies, bounded memory. The same source builds for native targets and
   WebAssembly.
3. **Safe on hostile input.** A broken file ends in `pix.Error`, never in a trap.

## Where the speed comes from

- **Decode only what the target size needs.** `pix.Options.long_edge` reaches every decoder. JPEG transforms at reduced
  size and skips the coefficients and scans that this size cannot show, RAW bins photosites, everything else averages rows
  while they are in cache.
- **Use every core for one image.** Most rivals use one. Formats with strips, tiles or groups split along them; a single
  Huffman stream is split speculatively, because such codes fall back into step after a few symbols. The scans of a
  progressive JPEG run as a pipeline, each a few rows behind the one it refines.
- **Stay in the file's colour space.** JPEG, WebP, HEIC and AVIF decode to planes (`pix.Yuv`). Planes are resized as they
  are and go straight into an encoder, or become RGB once, at the final size.
- **SIMD** through `std.simd`, in kernels that have a scalar reference and a test comparing the two.

## Packages

| Package | Job |
|---|---|
| `pix` | pixels, options, errors, orientation; TIFF directories (`pix.ifd`), ISO boxes (`pix.bmff`), rows that wait for others (`pix.track`) |
| `pix.simd` | vector operations that `std.simd` lacks |
| `pix.color`, `pix.icc` | planes to RGB; ICC profiles to sRGB, and profiles for colours that a file only names |
| `pix.resize` | resampling, averages of whole squares for the decoders, orientation |
| `pix.flate` | zlib streams, both ways, in parallel |
| `pix.jpeg`, `pix.jpeg.encode` | JPEG; `pix.jpeg.tables` has the Huffman tables that both know |
| `pix.png`, `pix.png.encode` | PNG |
| `pix.webp`, `pix.webp.encode` | WebP, lossy and lossless |
| `pix.gif`, `pix.basic` | GIF; BMP, ICO, QOI, PNM, TGA |
| `pix.tiff`, `pix.psd` | TIFF; Photoshop |
| `pix.heif`, `pix.hevc`, `pix.heic` | the HEIF container; HEVC still pictures; both together |
| `pix.av1`, `pix.avif` | AV1 still pictures; AVIF |
| `pix.av1.encode`, `pix.avif.encode` | AV1 still pictures, with the contexts, predictors and inverse transforms of `pix.av1`; AVIF files around them |
| `pix.jxl`, `pix.jxl.encode` | JPEG XL, lossy and lossless |
| `pix.ljpeg` | lossless JPEG, as RAW files have it |
| `pix.raw.*` | one reader per maker, `sensor` (what they return), `packed` (samples that are not compressed), `stream` (bits and Huffman codes), `matrix` (colours by camera), `develop` (sensor to RGB) |
| `pix.raw` | ties those together, finds the camera's own JPEGs and its name |
| `imagefast` | finds the format and calls the right package; `imagefast.abi` is what the modules for C and WebAssembly share |
| `imagefast.cabi`, `imagefast.web.*` | the C interface; WebAssembly modules for one format each, and `loader.js` |
| `imagefast.shell`, `imagefast.cli` | the program for the shell, and its start |
| `imagefast.heic`, `.heic.cabi`, `.heic.cli` | the same with HEIC files, which `imagefast` only recognises and measures |
| `pix.harness`, `*.bench` | benchmark programs, not part of the library |

A package depends on the ones it needs and on nothing else, so a program that only reads JPEG links only JPEG.

## Contracts

Every decoder package has these functions:

```blood
pub fn sniff(bytes: [u8]) -> bool
pub fn probe(bytes: [u8]) -> pix.Info fails { pix.Error }
pub fn decode(bytes: [u8], options: pix.Options) -> pix.Image needs { std.tasks.Tasks } fails { pix.Error }
```

Every encoder package for files has this one, with its own `Options` that has a default for every field (`pix.av1.encode`
gives the streams for colour and alpha instead, which `pix.avif.encode` puts into a file):

```blood
pub fn encode(pixels: pix.Pixels, options: Options) -> Vec<u8> needs { std.tasks.Tasks } fails { pix.Error }
```

`pix.jpeg` has two more: `decode_with_tables(bytes, tables, rgb, most_scans, reduction, max_pixels)` for the JPEG streams in
TIFF files, and `with_orientation(bytes, orientation)`, which turns a file without decoding it.

The readers for RAW files have `sniff` too. Their `probe` gives a `pix.raw.sensor.Frame` and their `read` a
`pix.raw.sensor.Sensor`, which both name the same crop. `previews` finds the JPEGs that only the maker's notes lead to.
`pix.raw.decode` develops the sensor, or with `options.camera_jpeg` takes the camera's JPEG if it is large enough. Of a sensor
that it cannot read it gives the largest preview, where `pix.raw.decode_sensor` fails. Decoders leave `camera_jpeg` off and
`imagefast.Box` turns it on, as other software does: dcraw, LibRaw and ImageMagick develop unless told otherwise, while the
thumbnail functions of libvips and ImageIO take the camera's JPEG by themselves.

- `probe` reads headers only and gives the stored size plus orientation. It costs microseconds, and the first 64 KB of a file
  nearly always suffice, so a caller can ask before the rest has arrived. TIFF and RAW files are the exception: their
  directories may lie anywhere, and the first one often describes a thumbnail. WebP and PNG files can have their
  orientation at the end. In X3F files the size of the picture is among compressed settings, which take up to 30
  milliseconds.
- `decode` calls `options.admit(w, h)` before it allocates anything that depends on the header, except the stored samples of
  Super CCD files, which are as large as the file's own frame.
- `decode` with `long_edge` returns the whole picture at some size whose longest edge is at least `long_edge` (or full
  size, if the picture is smaller). It takes the cheapest size it can produce, not exactly the one asked for. Some
  files stay whole: lossless WebP, lossy WebP with alpha, because its colours must not be averaged before the alpha is known,
  and HEIC and AVIF pictures with alpha, a crop, an overlay, an identity or turned tiles.
- Reduced JPEG pictures match those of IJG's libjpeg 7 and later: the transform is cut off at the lower frequencies and
  chroma keeps its subsampling. libjpeg-turbo scales chroma up further, which costs time and shows no difference.
- Pixels come back unrotated, with `Image.orientation` telling what is left to do.
- Colours come back as they are, with `Image.icc` telling how they are meant, empty for sRGB. HEIC, AVIF, JPEG XL and PNG
  files can name their colours by numbers; the profile for these comes from `pix.icc`, and one for high dynamic range (PQ
  and HLG) also makes the picture fit an ordinary screen. `imagefast.thumbnail` applies profiles. Lossless JPEG XL files in
  XYB are the exception: they come back as the numbers that they store, without a profile.
- Deeper samples are rounded to 8 bits. Two functions for DNG files keep them: `pix.jxl.samples` with 16 bits and
  `pix.jpeg.samples` with 12.
- The result does not depend on the number of threads. A caller names the layer that runs the tasks: `std.tasks.PoolTasks`
  for all cores, `std.tasks.Tasks.Deterministic` for the calling thread alone. The modules for WebAssembly use the second one,
  which also makes them a tenth smaller.
- `Unsupported` means a valid file; `Malformed` means a broken one. A file that is cut short decodes as far as it goes only
  if the format's usual library does that too.

## Conventions

- Idiomatic Blood as the compiler's guide describes it. Files stay under about 600 lines, a few test files aside, one topic each.
- Overflow checks stay on outside kernels. `@overflow(wrap)` is for arithmetic that is proven or meant to wrap.
- A comment states what the code cannot. Tuned kernels carry the three-line `Kernel / Reference / Test` header.
- Code adapted from a permissively licensed project is listed in `THIRD_PARTY_NOTICES.md`. Nothing is ported from GPL or
  LGPL code.
- Benchmark programs aside, only `pix.heic` uses `pix.hevc`, and only `imagefast.heic` and `imagefast.web.heic` use
  `pix.heic`, because `PATENTS.md` promises that nothing else contains the HEVC decoder. A test in `imagefast` watches over
  that.
