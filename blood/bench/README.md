# Benchmarks

`compare.mjs` runs `jobs.json` through this library and through every C, C++ and Rust library that can do the same job,
and prints one row per job. [RESULTS.md](RESULTS.md) has the last results.

```bash
export IFX_TOOL=...    # `imagefast.bench`, built as below
export IFX_REFC=...    # reference/c
export IFX_REFRS=...   # reference/rust
export IFX_CORPUS=...  # folder with the test files that jobs.json names
node blood/bench/compare.mjs [NAME...] [--rounds 3] [--budget 400] [--json FILE]
```

```bash
cd blood && blood build imagefast.bench.main -o imagefast-bench --opt 3 --lto thin
IFX_REF=/path/to/libraries sh bench/reference/c/build.sh
cd bench/reference/rust && RUSTFLAGS="-C target-cpu=native" cargo build --release
```

`reference/c/build.sh` says which libraries it expects where. All three programs take the same commands and print the same
JSON; `pix/harness/harness.blood` lists them.

`web.mjs` compares the browser modules with what imagefast ships today, in Node on one thread: libheif-js, UTIF, the PSD
reader and the LibRaw module against `heic.wasm`, `tiff.wasm`, `psd.wasm` and `raw.wasm`, built as in
[../README.md](../README.md).

```bash
IFX_WEB=/folder/with/modules IFX_CORPUS=... node blood/bench/web.mjs
```

`threads.c` is a check, not a benchmark. It calls the C library, built as in [../README.md](../README.md), from several
threads with little stack and compares the results. Threads have 512 KB on macOS and 128 KB on Alpine Linux unless a program
asks for more, and a call should stay below 100 KB.

```bash
cc -O2 -I. bench/threads.c -L. -limagefast -o threads && ./threads 128 8 FILE...
```

## Rules

- The rival is the fastest library for that job and that number of cores, found anew in each run, in its fastest build: `-O3`
  or `opt-level = 3` for this very processor, with its SIMD code and threads on. `skip` in `jobs.json` leaves out libraries
  that do another job under the same name, for instance the raw unpack step without the development.
- This library is built as in [../README.md](../README.md), for any Apple silicon. `BLOOD_CPU=native` made no difference.
- The two sides take turns, so that both see the same load. A number is the best run of all rounds.
- Every decode ends in RGBA in memory, every encode starts from it. Reading the file is not timed.
- "1 core" compares processor cycles, which barely move with the load on the machine. "All cores" is wall time.
- Reduced sizes: a library may use any shortcut that it offers for a picture at least as large as asked for.
- Encoders are compared at the same quality setting; `jobs.json` pairs only those whose settings mean about the same.
  Jobs called "small files" leave out lossless encoders whose files are more than 5 % larger than ours.

## Libraries

C and C++, compiled with Apple clang 21 and `-O3 -mcpu=apple-m3`: libjpeg-turbo 3.2.1, libpng 1.6.59 and libspng 0.7.4
(both on zlib-ng 2.3.3), fpng, wuffs 0.4.0, libwebp 1.6.0, LibRaw 0.22.1 with OpenMP, libheif 1.20.2 with libde265
1.0.16, libavif 1.4.2 with dav1d 1.5.1 for reading, libaom 3.14.1 and SVT-AV1 4.3.0 for writing, libjxl 0.13.0. From
Homebrew: libtiff 4.7.2, giflib 6.1.3. From macOS: vImage, and ImageIO, except for HEIC and AVIF, which it hands to the
media engine, and for RAW, where it gave a full picture for only one of three files.

Rust 1.98 with fat LTO: zune-jpeg, jpeg-decoder, jpeg-encoder, png, zune-png, mtpng, image-webp, fast_image_resize,
pic-scale, rawler, jxl-oxide, jxl-rs, jixel, zune-jpegxl, rav1d, ravif, gamut-avif, heic, heic-rs, heif-oxide,
tiff, gif, qoi, psd, image; versions in `reference/rust/Cargo.lock`. heif-oxide always uses every core, so it has no number
for one.

No library does all steps from one file to a smaller one, so for these jobs the fastest ones are combined: in C libjpeg-turbo,
libwebp or libspng to read, vImage to resize, libjpeg-turbo or libwebp to write; in Rust zune-jpeg, png or image-webp to read,
fast_image_resize, and jpeg-encoder or image-webp to write.
