# Results

Measured on 26 December 2026 with Blood 0.0.23 on an Apple M3 Max (12 fast and 4 slow cores, macOS 27.3) by the rules in
[README.md](README.md). Other programs used the machine too, so the rounds were spread over the day, and every number is the
best of them. Libraries that joined the field later had their turns in new rounds together with this library.

16 of 54 jobs reach ten times the speed of the fastest other library. If every library that uses one thread had run
undisturbed at the full 4.05 GHz, it would still be 13.

| Job | Fastest rival | Rival, 1 core | Rival, all cores | Ours, 1 core | Ours, all cores | Speedup, all cores | Speedup, 1 core (cycles) | File, rival / ours |
|---|---|--:|--:|--:|--:|--:|--:|--:|
| JPEG decode, 12 MP | ImageIO 27.3, with the chip's JPEG decoder | 40.8 ms | 25.6 ms | 28.9 ms | 3.42 ms | 7.5x | 1.3x |  |
| JPEG decode, 24 MP | ImageIO 27.3, with the chip's JPEG decoder | 59.0 ms | 45.9 ms | 42.9 ms | 5.10 ms | 9.0x | 1.3x |  |
| JPEG decode, 48 MP | ImageIO 27.3, with the chip's JPEG decoder | 112 ms | 83.6 ms | 82.8 ms | 9.42 ms | 8.9x | 1.3x |  |
| JPEG decode, 1024x768 | image 0.25.10 | 2.36 ms | 2.26 ms | 1.77 ms | 0.49 ms | 4.6x | 1.3x |  |
| JPEG decode, 12 MP progressive | image 0.25.10 | 92.9 ms | 90.8 ms | 55.3 ms | 24.4 ms | 3.7x | 1.6x |  |
| JPEG decode, 12 MP for 1024 px | ImageIO 27.3, with the chip's JPEG decoder | 34.5 ms | 25.6 ms | 21.4 ms | 2.44 ms | 10x | 1.5x |  |
| JPEG decode, 24 MP for 512 px | ImageIO 27.3, with the chip's JPEG decoder | 43.7 ms | 35.9 ms | 13.5 ms | 1.64 ms | 22x | 3.0x |  |
| JPEG encode, 12 MP | libjpeg-turbo 3.2.1 | 24.1 ms | 23.7 ms | 18.0 ms | 1.64 ms | 14x | 1.3x | 3.36 MB / 3.36 MB |
| JPEG encode, 1024x768 | libjpeg-turbo 3.2.1 | 1.77 ms | 1.70 ms | 1.39 ms | 0.18 ms | 9.6x | 1.3x | 299 KB / 299 KB |
| PNG decode, 12 MP photo | zune-png 0.5.4 | 86.2 ms | 89.6 ms | 58.3 ms | 15.2 ms | 5.7x | 1.5x |  |
| PNG decode, 1280x800 screenshot | zune-png 0.5.4 | 1.15 ms | 1.19 ms | 0.83 ms | 0.55 ms | 2.1x | 1.4x |  |
| PNG encode, 12 MP, fastest level | png 0.18.1 | 54.1 ms | 54.4 ms | 31.8 ms | 4.38 ms | 12x | 1.6x | 32.54 MB / 25.16 MB |
| PNG encode, 12 MP, level 6 | mtpng 0.4.1, level 6 | 463 ms | 307 ms | 495 ms | 46.1 ms | 6.7x | 0.9x | 26.25 MB / 23.48 MB |
| WebP decode, 12 MP lossy | libwebp 1.6.0 | 141 ms | 116 ms | 119 ms | 96.2 ms | 1.2x | 1.1x |  |
| WebP decode, 12 MP lossy, 8 partitions | libwebp 1.6.0 | 135 ms | 115 ms | 119 ms | 15.2 ms | 7.6x | 1.1x |  |
| WebP decode, 1080p lossless | libwebp 1.6.0 | 27.9 ms | 29.2 ms | 16.6 ms | 13.4 ms | 2.1x | 1.6x |  |
| WebP encode, 12 MP lossy | libwebp 1.6.0, method 4 | 855 ms | 817 ms | 198 ms | 21.1 ms | 39x | 4.1x | 2.86 MB / 2.89 MB |
| WebP encode, 1080p lossless | image 0.25.10 | 12.3 ms | 12.4 ms | 27.4 ms | 3.26 ms | 3.8x | 0.4x | 3.42 MB / 3.18 MB |
| WebP encode, 1080p lossless, small files | libwebp 1.6.0, level 0 | 55.7 ms | 54.6 ms | 27.6 ms | 3.31 ms | 17x | 2.0x | 3.11 MB / 3.18 MB |
| AVIF encode, 1024x768 | libaom 3.14.1, speed 9 | 27.4 ms | 9.87 ms | 22.9 ms | 2.72 ms | 3.6x | 1.2x | 185 KB / 189 KB |
| AVIF encode, 12 MP | libaom 3.14.1, speed 9 | 304 ms | 51.8 ms | 298 ms | 33.1 ms | 1.6x | 1.0x | 1.98 MB / 1.90 MB |
| JPEG XL encode, 1024x768 lossy | libjxl 0.13.0, effort 1 | 12.8 ms | 6.24 ms | 14.4 ms | 2.69 ms | 2.3x | 1.3x | 262 KB / 237 KB |
| JPEG XL encode, 12 MP lossy | libjxl 0.13.0, effort 1 | 188 ms | 69.4 ms | 119 ms | 19.4 ms | 3.6x | 1.4x | 2.63 MB / 2.41 MB |
| JPEG XL encode, 12 MP lossless | libjxl 0.13.0, effort 1 | 46.0 ms | 6.21 ms | 97.0 ms | 10.5 ms | 0.6x | 0.4x | 17.21 MB / 14.63 MB |
| JPEG XL encode, 12 MP lossless, small files | libjxl 0.13.0, effort 3 | 1074 ms | 95.6 ms | 108 ms | 18.2 ms | 5.3x | 11x | 15.16 MB / 14.63 MB |
| HEIC decode, 12 MP in 48 tiles | heic-rs 0.2.0 | 292 ms | 29.6 ms | 153 ms | 14.1 ms | 2.1x | 1.9x |  |
| AVIF decode, 12 MP | libavif 1.4.2 with dav1d 1.5.1 | 152 ms | 28.4 ms | 186 ms | 20.9 ms | 1.4x | 0.8x |  |
| AVIF decode, 12 MP in 48 tiles | libheif 1.20.2 with dav1d 1.5.1 | 253 ms | 46.8 ms | 274 ms | 24.8 ms | 1.9x | 0.9x |  |
| JPEG XL decode, 12 MP lossy | libjxl 0.13.0 | 216 ms | 27.1 ms | 173 ms | 22.6 ms | 1.2x | 1.2x |  |
| JPEG XL decode, 12 MP lossless | jxl-rs 0.8.0 | 1820 ms | 126 ms | 906 ms | 131 ms | 1.0x | 1.8x |  |
| GIF decode, 12 MP | wuffs 0.4.0 | 34.4 ms | 34.0 ms | 12.7 ms | 2.05 ms | 17x | 2.6x |  |
| TIFF decode, 12 MP LZW | ImageIO 27.3 | 105 ms | 105 ms | 30.7 ms | 11.1 ms | 9.4x | 3.4x |  |
| TIFF decode, 1080p Deflate | ImageIO 27.3 | 14.1 ms | 13.6 ms | 9.49 ms | 1.70 ms | 8.0x | 1.4x |  |
| PSD decode, 1080p | psd 0.3.5 | 8.26 ms | 8.25 ms | 3.54 ms | 0.46 ms | 18x | 2.3x |  |
| BMP decode, 12 MP | wuffs 0.4.0 | 1.53 ms | 1.47 ms | 2.03 ms | 0.82 ms | 1.8x | 0.7x |  |
| QOI decode, 12 MP | image 0.25.10 | 37.0 ms | 36.2 ms | 39.0 ms | 5.78 ms | 6.3x | 0.9x |  |
| RAW to RGB, CR2, 24 MP | Core Image 27.3, with the GPU | 573 ms | 113 ms | 86.9 ms | 18.7 ms | 6.0x | 6.5x |  |
| RAW to RGB, CR3, 32 MP | rawler 0.8.0 | 599 ms | 247 ms | 179 ms | 40.3 ms | 6.1x | 3.4x |  |
| RAW to RGB, NEF, 16 MP | Core Image 27.3, with the GPU | 311 ms | 81.0 ms | 52.1 ms | 7.48 ms | 11x | 6.0x |  |
| RAW to RGB, ARW, 20 MP | rawler 0.8.0 | 265 ms | 100 ms | 55.8 ms | 7.13 ms | 14x | 4.7x |  |
| RAW to RGB, RAF, 24 MP | Core Image 27.3, with the GPU | 878 ms | 164 ms | 199 ms | 28.9 ms | 5.7x | 4.4x |  |
| RAW to RGB, RW2, 20 MP | rawler 0.8.0 | 321 ms | 79.7 ms | 61.6 ms | 8.41 ms | 9.5x | 5.2x |  |
| RAW to RGB, ORF, 20 MP | rawler 0.8.0 | 522 ms | 271 ms | 152 ms | 70.9 ms | 3.8x | 3.4x |  |
| RAW to RGB, CRW, 6 MP | Core Image 27.3, with the GPU | 141 ms | 71.4 ms | 33.2 ms | 5.20 ms | 14x | 4.0x |  |
| RAW to RGB, DNG, 24 MP | rawler 0.8.0 | 519 ms | 285 ms | 85.0 ms | 17.7 ms | 16x | 6.3x |  |
| RAW for 1024 px, CR2, from the sensor | Core Image 27.3, with the GPU | 354 ms | 85.9 ms | 34.2 ms | 6.41 ms | 13x | 10x |  |
| RAW for 1024 px, CR2, the camera's JPEG | ImageIO 27.3 | 38.8 ms | 32.9 ms | 20.6 ms | 2.42 ms | 14x | 1.9x |  |
| Resize 12 MP to 1024 px, Lanczos3 | pic-scale 0.7.18 | 9.19 ms | 2.29 ms | 3.74 ms | 0.59 ms | 3.9x | 2.6x |  |
| Resize 12 MP to 256 px, Lanczos3 | fast_image_resize 6.2.0 | 5.15 ms | 4.34 ms | 2.36 ms | 0.80 ms | 5.4x | 2.4x |  |
| 12 MP JPEG to 1024 px JPEG | ImageIO 27.3 + libjpeg-turbo 3.2.1 | 37.6 ms | 28.0 ms | 23.1 ms | 2.67 ms | 10x | 1.6x | 290 KB / 310 KB |
| 24 MP JPEG to 512 px WebP | ImageIO 27.3 + libwebp 1.6.0 | 56.5 ms | 49.4 ms | 18.0 ms | 3.70 ms | 13x | 3.1x | 38 KB / 40 KB |
| 12 MP PNG to 1024 px JPEG | zune-png 0.5.4 + pic-scale 0.7.18 + libjpeg-turbo 3.2.1 | 102 ms | 95.4 ms | 64.3 ms | 14.5 ms | 6.6x | 1.6x | 309 KB / 295 KB |
| 12 MP WebP to 1024 px JPEG | C libraries combined | 141 ms | 118 ms | 112 ms | 94.8 ms | 1.2x | 1.2x | 298 KB / 295 KB |
| 12 MP HEIC to 1024 px JPEG | ImageIO 27.3 | 334 ms | 53.9 ms | 145 ms | 13.0 ms | 4.2x | 2.1x | 451 KB / 302 KB |

"Speedup, all cores" compares the best time of the fastest library, with one core or all, with ours. "Speedup, 1 core"
compares processor cycles with the library that needs the fewest, which need not be the one named.

## Mixed files

`mixed.mjs` with sixty CC0 photos of raw.pixls.us, drawn at random, five in each format, 1280 to 11608 pixels wide. The RAW
files are the cameras' own, all others were written by libjpeg-turbo, libpng, libwebp, libaom, libjxl, the crate qoi and
macOS. Each file becomes a JPEG of 1024 pixels. Both sides may take the camera's JPEG from a RAW file. One of them, with
101 megapixels, takes 19 % of the other side's time; without it the factor is 3.2.

| Format | Files | Fastest to read them | Their time | Ours | Faster | On one core |
|---|--:|---|--:|--:|--:|--:|
| jpeg | 5 | libjpeg-turbo, ImageIO | 83.2 ms | 8.35 ms | 10.0x | 1.8x |
| png | 5 | zune-png | 162 ms | 31.6 ms | 5.1x | 1.3x |
| gif | 5 | wuffs | 72.9 ms | 6.96 ms | 10.5x | 1.6x |
| webp | 5 | libwebp | 166 ms | 127 ms | 1.3x | 1.3x |
| bmp | 5 | wuffs | 12.6 ms | 3.51 ms | 3.6x | 0.8x |
| qoi | 5 | image | 33.2 ms | 7.53 ms | 4.4x | 0.9x |
| tiff | 5 | libtiff | 107 ms | 9.01 ms | 11.8x | 1.9x |
| psd | 5 | psd | 152 ms | 9.48 ms | 16.0x | 1.9x |
| heic | 5 | heic-rs | 89.6 ms | 34.5 ms | 2.6x | 2.1x |
| avif | 5 | libavif | 126 ms | 68.4 ms | 1.8x | 1.0x |
| jxl | 5 | libjxl | 86.0 ms | 45.6 ms | 1.9x | 1.9x |
| raw | 5 | LibRaw, ImageIO | 361 ms | 19.9 ms | 18.1x | 10.0x |
| all | 60 | 12 libraries | 1451 ms | 372 ms | 3.9x | 2.3x |

The other side takes 14 libraries: heic-rs, image, ImageIO, libavif, libjpeg-turbo, libjxl, LibRaw, libtiff, libwebp,
pic-scale, psd, vImage, wuffs, zune-png. "On one core" compares cycles.

A second folder of 120 such files, ten in each format, takes 698 ms, and 2.62 s with the fastest of 15 other libraries
for each file. A file of 150 megapixels was drawn too and left out, because it alone would have taken 30 % of the other
side.

## In the browser

Version 0.1.0 of the npm package against the modules built from `imagefast.web.*`, by `web.mjs` in Node 22 on one thread. The
package has libheif-js, UTIF, a PSD reader of its own, and LibRaw. RAW files develop at half size on both sides.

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
