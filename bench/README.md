# Benchmarks

`compare.mjs` runs `jobs.json` through this library and through each of 44 others that can do the same job, and prints one
row per job. [RESULTS.md](RESULTS.md) has the last results.

```bash
export IFX_TOOL=...    # `imagefast.bench`, built as below
export IFX_REFC=...    # reference/c
export IFX_REFRS=...   # reference/rust
export IFX_CORPUS=...  # folder with the test files that jobs.json names
node bench/compare.mjs [NAME...] [--rounds 3] [--budget 400] [--json FILE]
```

```bash
blood build imagefast.bench.main -o imagefast-bench --opt 3 --lto thin
IFX_REF=/path/to/libraries sh bench/reference/c/build.sh
cd bench/reference/rust && CFLAGS="-I/path/to/rav1d" RUSTFLAGS="-C target-cpu=native" cargo build --release
```

`reference/c/build.sh` says which libraries it expects where. The crate rav1d 1.1.0 lacks `src/arm/asm-offsets.h`, which its
assembler code needs: `/path/to/rav1d` is a folder with that file from the project's tag v1.1.0. All three programs take the
same commands and print the same JSON; `pix/harness/harness.blood` lists them.

The test files are not in the repository. The photos are made from
[these](https://commons.wikimedia.org/wiki/File:Landscape_around_Ebisu_3.jpg)
[three](https://commons.wikimedia.org/wiki/File:Landscape_Eretria_Euboea_Greece.jpg)
[pictures](https://commons.wikimedia.org/wiki/File:Lavender_field_at_La_Seigneurie_de_l%27%C3%8Ele_d%27Orl%C3%A9ans_2.jpg) from
Wikimedia Commons, and the RAW files come from [raw.pixls.us](https://raw.pixls.us), all CC0. The screenshot is drawn.
`C001.heic` is one of [Nokia's conformance files](https://github.com/nokiatech/heif_conformance).

`mixed.mjs` turns a folder of files in all kinds of formats into small JPEGs, with one call of this library for each file on
one side and the fastest library for each file on the other. It takes the same environment.

```bash
node bench/mixed.mjs FOLDER [--width 1024] [--rounds 3]
```

`web.mjs` in `js/bench` compares `heic.wasm`, `tiff.wasm`, `psd.wasm` and `raw.wasm`, built as in
[../README.md](../README.md), with libheif-js, UTIF, and the PSD reader and LibRaw module of the npm package, in Node on one
thread.

```bash
IFX_WEB=/folder/with/modules IFX_CORPUS=... node js/bench/web.mjs
```

`threads.c` is a check, not a benchmark. It calls the C library, built as in [../README.md](../README.md), from several
threads with little stack and compares the results. Threads have 512 KB on macOS and 128 KB on Alpine Linux unless a program
asks for more, and a call should stay below 100 KB.

```bash
cc -O2 -I. bench/threads.c -L. -limagefast -o threads && ./threads 128 8 FILE...
```

## Size

`reference/all` puts together what this library covers from other libraries, behind one function, only to weigh them:
libjpeg-turbo, libpng, zlib-ng, libwebp, libheif, libde265, dav1d, SVT-AV1, libjxl, Highway, LibRaw, libtiff, Zstandard,
giflib, Little CMS, stb and qoi. `build.sh` builds them without the parts that this job does not need and links them
into one stripped file. `try` shows that it works: it turns the first file into every format that this library writes
and all others into JPEG.

```bash
IFX_REF=/path/to/libraries SRC=/path/to/headers OUT=/folder/to/build/in sh bench/reference/all/build.sh
OUT=/folder/for/results /folder/to/build/in/try FILE...
```

| Compiled for | The seventeen, with gzip | This library, with gzip | The same without HEIC |
|---|--:|--:|--:|
| speed: `-O3`, `--opt 3` | 7.5 MB, 3.6 MB | 5.6 MB, 2.9 MB | 5.4 MB, 2.8 MB |
| size: `-Os`, `--opt s` | 5.7 MB, 2.8 MB | 4.0 MB, 2.1 MB | 3.9 MB, 2.1 MB |

The seventeen read HEIC with libheif and libde265, so they stand against `imagefast.heic.cabi`.

For the second row all of the seventeen were compiled with `-Os`, not only the five that `build.sh` compiles. They read
a little less: no PAM, no BMP with run lengths or 2 bits, no PSD beyond RGB with 8 or 16 bits, no Sigma X3F.

## Rules

- The rival is the fastest library for that job and that number of cores, found anew in each run, in its fastest build: `-O3`
  or `opt-level = 3` for this very processor, with its SIMD code and threads on. Only what comes from Homebrew is built for
  any Apple silicon, as this library is. `skip` in `jobs.json` leaves out libraries that do another job under the same name,
  for instance lossless WebP writers where lossy files are asked for.
- This library is built as in [../README.md](../README.md). `BLOOD_CPU=native` made no difference.
- The two sides take turns, so that both see the same load. A number is the best run of all rounds. Use a quiet machine all the
  same: at a load of 50 on 16 cores, other RAW libraries with many threads took up to twice as long.
- Every decode ends in RGBA in memory, every encode starts from it. Reading the file is not timed, except for rawler, which
  gets a path here: it finds the file in the system's cache.
- "1 core" compares processor cycles, which barely move with the load on the machine. "All cores" is wall time.
- Reduced sizes: a library may use any shortcut that it offers for a picture at least as large as asked for.
- RAW files are developed from the sensor on both sides. Only where a job says "the camera's JPEG" both sides take that.
- Encoders are compared at the same quality setting; `jobs.json` pairs only those whose settings mean about the same. libwebp
  writes lossy files with its default method 4, whose files are as large as ours, and not with its fastest.
  Jobs called "small files" leave out lossless encoders whose files are more than 5 % larger than ours.

## Libraries

C and C++, compiled with Apple clang 21 and `-O3 -mcpu=apple-m3`: libjpeg-turbo 3.2.1, libpng 1.6.59 and libspng 0.7.4
(both on zlib-ng 2.3.3), fpng, wuffs 0.4.0, stb_image 2.34, qoi.h, libwebp 1.6.0, LibRaw 0.22.1 with OpenMP, libheif
1.20.2 with libde265 1.0.16 for HEIC and dav1d 1.5.1 for AVIF, libavif 1.4.2 with libyuv, dav1d for reading, libaom
3.14.1 and SVT-AV1 4.3.0 for writing, libjxl 0.13.0. From Homebrew: libtiff 4.7.2, giflib 6.1.3, zlib-ng. From macOS:
vImage, ImageIO and Core Image. The latter two develop RAW files on the GPU, and ImageIO hands HEIC, AVIF and JPEG to
decoders in the chip and JPEG XL to several cores, so there they have no number for one core. Run them outside of a
sandbox: it can hide those parts of the chip, and the pictures come out black. For the RAW files of some cameras ImageIO
returns the camera's JPEG although it is asked for the picture itself; `codec_imageio.c` notices that and refuses.

Rust 1.98 with fat LTO: zune-jpeg, jpeg-decoder, jpeg-encoder, png, zune-png, mtpng, image-webp, fast_image_resize,
pic-scale, rawler, jxl-oxide, jxl-rs, jixel, zune-jpegxl, rav1d, ravif, gamut-avif, heic, heic-rs, heif-oxide, tiff,
gif, qoi, psd, image; versions in `reference/rust/Cargo.lock`. heif-oxide always uses every core, and so does libheif
for AVIF: they have no number for one.

For jobs from one file to a smaller one, and for the mixed files, the other side is put together from the fastest library for
each step: reading, for which it may use any shortcut to a smaller picture, resizing and writing. Handing pixels from one to
the next costs nothing there. Libraries that do all steps themselves take part too, ImageIO for instance. ImageMagick and
libvips do as well, but for most formats they call the libraries above, so they are not in the field. Neither is FFmpeg.
