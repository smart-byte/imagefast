# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Changed

- The core and its worker grew from 11 to 13 KB gzipped, for the fixes below.
- A decoder plugin is imported with the first file that needs it, no longer by every worker before its first call. Own plugins that replace a built-in decoder can ask for the same with `container`.
- `width` and `height` are rounded to whole pixels, so the reported size is that of the image.
- TIFF files that were read wrongly now fail with `decode-failed`: separate planes, samples that are not unsigned integers of 1, 2, 4, 8 or 16 bits, old-style JPEG data in parts, JPEG data with 4 × 2 sampling at the widths that UTIF reads wrongly, and compressions that the plugin does not know. ThunderScan data, from scanners of the 1980s, is no longer read.
- TIFF: the plugin reads the file itself and uses UTIF only for JPEG data and for the tables of the fax codes. Fax data decodes several times faster, also in tiles.
- `probeDimensions` needs a PNG up to its image data, because an orientation can stand there. Give it the first 64 KB of a file.

### Fixed

- `dimensions` reads the size of the main picture of HEIC and AVIF files, not of a larger gain map or thumbnail, and gives up (decodes) for a cropped one.
- `dimensions` applies the EXIF orientation of PNG files, and of TIFF files whose directory is cut by the header read.
- `dimensions` and `thumbnail` no longer report a size of zero or less for a broken header, and no longer read the orientation of a JPEG XL codestream split over several boxes from the wrong bytes.
- `thumbnail` re-encodes a source whose type label is not its real format, and sees EXIF or XMP between the scans of a progressive JPEG, so such a file is not returned as it is.
- `resampling` is used for the plugins' own downscale too, not only for the final draw.
- `thumbnail()` frees its canvas as soon as the thumbnail is encoded instead of leaving it to the garbage collector, so canvas memory no longer piles up across many thumbnails. RAW files without an embedded preview free their demosaic canvas the same way.
- A custom plugin can no longer take JPEG, PNG, GIF, WebP, BMP or AVIF files from the built-in decoders.
- With `workers: 0`, `terminate()` rejects the calls that are still pending. A worker that the browser refuses to start no longer leaves its job queued.
- A deeply nested HEIC or AVIF box tree no longer overflows the stack; `dimensions` then reads the size from the decoder.
- TIFF: LZW files with large plain areas no longer turn partly black, and strips without an end code are read. Blocks that the file leaves out because they are empty (GDAL) are read as zeros.
- TIFF: RGB and gray with alpha or other extra samples, 16-bit WhiteIsZero, 2-bit and 4-bit gray, packed palettes and palettes of 8 bits per channel, the last pixel of CMYK, tiles with horizontal prediction, JPEG strips that hold RGB, files with the lowest bit first, and one-dimensional fax data whose first row looks two-dimensional. Deflate under the older tag 32946 decodes.
- TIFF: a file that was cut off before its directory fails at once. With the directory in front, the missing part of a compressed picture stays empty. JPEG data and pictures that are not compressed fail. Directories that loop, strips that share their data, damaged fax data, and tiles or JPEG data far larger than the picture no longer take minutes or gigabytes of memory. Damage behind the first page does no harm to it.
- TIFF and PSD: a thumbnail is scaled once to the requested size, without the second rounding that could make it one pixel too small.
- PSD: a file that was cut off inside its layers gives its JPEG thumbnail. Transparency is read from the merged-transparency blocks and from an unnamed extra channel of a file without layers, and colours that are stored on white are returned in full. A file that says its composite is only a placeholder gives its JPEG thumbnail. The size reported for a thumbnail is the document's size. A damaged layer section no longer takes seconds to read.
- HEIC: the decoder no longer leaks memory across a batch of files. A file whose primary picture cannot be opened fails, instead of returning another picture. Pictures larger than 16384 × 16384 are refused before they are allocated.
- RAW: an embedded preview, LibRaw's default one included, is chosen only when its proportions match the picture, so a square photo is not stretched and a preview without black borders is picked. Where a camera stored no such preview, the picture is developed, which can take seconds. When a preview cannot be read, such as the HEVC ones of Canon's HDR files, the next larger one is used. `raw.width` alone chooses the preview, so a short `height` no longer picks a smaller one. Monochrome files decode. Orientations 2, 4, 5 and 7 are applied, the size of a transposed picture is right, and a preview that is already upright is not turned again.
- RAW: Samsung `.srw` files are recognised, and so are the MIME types `image/x-canon-cr3`, `image/x-panasonic-rw2` and `image/x-samsung-srw`.
- The type declarations work with `"moduleResolution": "nodenext"`.
- `dist/libraw.LICENSE.txt` has the licence texts of the DCB demosaic, the FBDD denoise, Emscripten's runtime and musl, which are parts of `libraw.wasm`.

## [0.1.0] - 2026-11-10

First public release.

### Added

- `createImageFast()`: a pool of workers that start on demand and exit when idle. `dimensions`, `thumbnail`, `bitmap` and `decodeRaw` return promises, take an `AbortSignal`, and fail with an `ImageFastError` that carries a `code`. `workers: 0` runs everything on the calling thread instead.
- `dimensions(file)`: oriented width and height plus the format, read from the file header for JPEG, PNG, GIF, WebP, AVIF, HEIC, JPEG XL, BMP, TIFF and PSD. Pixels are decoded only as a fallback.
- `thumbnail(file, options)`: a JPEG, WebP or PNG that fits a `width` × `height` box, or fills it with `fit: 'cover'`. Never upscaled, EXIF orientation applied, no metadata in the output.
- `bitmap(file, options)`: the same pixels as a transferred `ImageBitmap`, without an encode.
- `decodeRaw(file, options)`: the smallest embedded JPEG preview of a RAW file that covers the requested size, or a half-size demosaic when there is none.
- Opt-in decoder plugins, each fetched when the first matching file arrives: `imagefast/raw` (LibRaw 0.22.1 as WebAssembly), `imagefast/heic` (libheif), `imagefast/tiff` (UTIF) and `imagefast/psd`.
- Custom plugins: a module that exports `{ container, decoder, matches?, configure? }`.
- Helpers for building your own pipeline: `isRawFile`, `probeDimensions`, `jpegOrientation`, `hasMetadata` and `fitSize`.
