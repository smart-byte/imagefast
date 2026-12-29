# Changelog

What changed in the library. The npm package has [a changelog of its own](js/CHANGELOG.md). The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [0.1.0] - unreleased

The first release, an alpha: it is tested, but new, and names can still change.

- Reads camera RAW, JPEG, PNG, WebP, HEIC, AVIF, JPEG XL, TIFF, PSD, GIF, BMP, ICO, QOI, PNM and TGA.
- Writes JPEG, WebP, AVIF, JPEG XL, PNG, GIF, BMP, QOI, PNM and TGA.
- Finds out the format, turns pictures upright, converts them to sRGB and scales them, on all cores.
- For Blood, for C and all languages that can call it, for the shell, and as WebAssembly for browsers, Node, Deno and Bun.

Ready built, with nothing else to install:

| File | For | Contains |
|---|---|---|
| `imagefast-macos-arm64.tar.gz` | macOS 15 or later on Apple silicon | the program `imagefast`, `libimagefast.dylib` and its header |
| `imagefast-linux-x64.tar.gz` | Linux with glibc 2.34 or later, on processors with AVX2 and FMA | the program `imagefast`, `libimagefast.so` and its header |
| `imagefast-linux-arm64.tar.gz` | the same on processors with ARMv8.2 and dot product | the same |
| `imagefast-web.tar.gz` | browsers, Node, Deno and Bun | `imagefast.wasm`, one module each for RAW, AVIF, JPEG XL, TIFF and PSD, and `loader.js` |

They tell the size of HEIC files but do not decode them, because that may need a patent licence. The
[README](https://github.com/smart-byte/imagefast#heic-files) says how to build them with HEIC.

`gh attestation verify FILE --repo smart-byte/imagefast` proves that a file was built from this repository.
