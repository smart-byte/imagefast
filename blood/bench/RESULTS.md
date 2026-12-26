# Results

Measured on 26 December 2026 with Blood 0.0.23 on an Apple M3 Max (12 fast and 4 slow cores, macOS 27.3) by the rules in
[README.md](README.md). Other programs used the machine all the time, at a load of 30 to 70 on its 16 cores. So the seven
rounds were spread over more than an hour, and every number is the best of them.

22 of 51 jobs reach ten times the speed of the fastest other library. If every library that uses one thread had run
undisturbed at the full 4.05 GHz, it would still be 20.

| Job | Fastest rival | Rival, 1 core | Rival, all cores | Ours, 1 core | Ours, all cores | Speedup, all cores | Speedup, 1 core (cycles) | File, rival / ours |
|---|---|--:|--:|--:|--:|--:|--:|--:|
| JPEG decode, 12 MP | libjpeg-turbo 3.2.1 | 40.0 ms | 39.3 ms | 30.7 ms | 3.59 ms | 11x | 1.3x |  |
| JPEG decode, 24 MP | libjpeg-turbo 3.2.1 | 58.9 ms | 59.1 ms | 45.2 ms | 5.30 ms | 11x | 1.3x |  |
| JPEG decode, 48 MP | libjpeg-turbo 3.2.1 | 110 ms | 118 ms | 87.3 ms | 9.88 ms | 11x | 1.3x |  |
| JPEG decode, 1024x768 | libjpeg-turbo 3.2.1 | 2.46 ms | 2.34 ms | 1.92 ms | 0.51 ms | 4.6x | 1.3x |  |
| JPEG decode, 12 MP progressive | image 0.25.10 | 95.7 ms | 100 ms | 61.3 ms | 25.2 ms | 3.8x | 1.6x |  |
| JPEG decode, 12 MP for 1024 px | libjpeg-turbo 3.2.1 | 34.3 ms | 34.2 ms | 23.2 ms | 2.53 ms | 14x | 1.5x |  |
| JPEG decode, 24 MP for 512 px | ImageIO 27.3 | 41.7 ms | 42.0 ms | 14.7 ms | 1.66 ms | 25x | 2.7x |  |
| JPEG encode, 12 MP | libjpeg-turbo 3.2.1 | 24.7 ms | 24.6 ms | 19.6 ms | 1.74 ms | 14x | 1.3x | 3.36 MB / 3.36 MB |
| JPEG encode, 1024x768 | libjpeg-turbo 3.2.1 | 1.68 ms | 1.74 ms | 1.40 ms | 0.18 ms | 9.5x | 1.2x | 299 KB / 299 KB |
| PNG decode, 12 MP photo | zune-png 0.5.4 | 94.9 ms | 91.4 ms | 62.0 ms | 16.5 ms | 5.6x | 1.5x |  |
| PNG decode, 1280x800 screenshot | zune-png 0.5.4 | 1.21 ms | 1.17 ms | 0.90 ms | 0.52 ms | 2.2x | 1.4x |  |
| PNG encode, 12 MP, fastest level | png 0.18.1 | 54.5 ms | 56.9 ms | 36.9 ms | 4.87 ms | 11x | 1.6x | 32.54 MB / 25.16 MB |
| PNG encode, 12 MP, level 6 | mtpng 0.4.1 | 507 ms | 151 ms | 653 ms | 118 ms | 1.3x | 0.9x | 26.90 MB / 23.48 MB |
| WebP decode, 12 MP lossy | libwebp 1.6.0 | 169 ms | 135 ms | 170 ms | 109 ms | 1.2x | 1.1x |  |
| WebP decode, 12 MP lossy, 8 partitions | libwebp 1.6.0 | 164 ms | 125 ms | 132 ms | 17.5 ms | 7.2x | 1.2x |  |
| WebP decode, 1080p lossless | libwebp 1.6.0 | 33.2 ms | 29.6 ms | 17.9 ms | 14.5 ms | 2.0x | 1.6x |  |
| WebP encode, 12 MP lossy | libwebp 1.6.0 | 1076 ms | 966 ms | 246 ms | 31.3 ms | 31x | 4.1x | 2.86 MB / 2.89 MB |
| WebP encode, 1080p lossless | image 0.25.10 | 12.8 ms | 12.7 ms | 47.7 ms | 4.88 ms | 2.6x | 0.4x | 3.42 MB / 3.18 MB |
| WebP encode, 1080p lossless, small files | libwebp 1.6.0, level 0 | 66.3 ms | 77.2 ms | 34.6 ms | 4.70 ms | 14x | 1.9x | 3.11 MB / 3.18 MB |
| AVIF encode, 1024x768 | libaom 3.14.1, speed 9 | 35.3 ms | 14.2 ms | 24.6 ms | 3.92 ms | 3.6x | 1.4x | 185 KB / 189 KB |
| AVIF encode, 12 MP | libaom 3.14.1, speed 9 | 483 ms | 144 ms | 397 ms | 42.8 ms | 3.4x | 1.2x | 1.98 MB / 1.90 MB |
| JPEG XL encode, 1024x768 lossy | libjxl 0.13.0, effort 1 | 13.0 ms | 6.46 ms | 11.6 ms | 3.36 ms | 1.9x | 1.3x | 262 KB / 237 KB |
| JPEG XL encode, 12 MP lossy | libjxl 0.13.0, effort 1 | 205 ms | 73.8 ms | 141 ms | 21.2 ms | 3.5x | 1.3x | 2.63 MB / 2.41 MB |
| JPEG XL encode, 12 MP lossless | libjxl 0.13.0, effort 1 | 49.2 ms | 6.70 ms | 111 ms | 13.1 ms | 0.5x | 0.4x | 17.21 MB / 14.63 MB |
| JPEG XL encode, 12 MP lossless, small files | libjxl 0.13.0, effort 3 | 1146 ms | 116 ms | 105 ms | 18.4 ms | 6.3x | 11x | 15.16 MB / 14.63 MB |
| HEIC decode, 12 MP in 48 tiles | heic-rs 0.2.0 | 343 ms | 36.0 ms | 164 ms | 26.1 ms | 1.4x | 1.9x |  |
| AVIF decode, 12 MP in 48 tiles | libavif 1.4.2 with dav1d 1.5.1 | 370 ms | 364 ms | 335 ms | 38.5 ms | 9.5x | 1.1x |  |
| JPEG XL decode, 12 MP lossy | libjxl 0.13.0 | 243 ms | 29.4 ms | 224 ms | 38.2 ms | 0.8x | 1.3x |  |
| JPEG XL decode, 12 MP lossless | jxl-rs 0.8.0 | 502 ms | 167 ms | 968 ms | 178 ms | 0.9x | 1.7x |  |
| GIF decode, 12 MP | image 0.25.10 | 74.4 ms | 74.6 ms | 13.3 ms | 2.23 ms | 33x | 5.8x |  |
| TIFF decode, 12 MP LZW | ImageIO 27.3 | 120 ms | 128 ms | 32.3 ms | 12.5 ms | 9.6x | 3.4x |  |
| TIFF decode, 1080p Deflate | ImageIO 27.3 | 14.4 ms | 14.7 ms | 10.1 ms | 2.35 ms | 6.1x | 1.4x |  |
| PSD decode, 1080p | psd 0.3.5 | 8.73 ms | 8.74 ms | 3.77 ms | 0.51 ms | 17x | 2.3x |  |
| BMP decode, 12 MP | wuffs 0.4.0 | 1.63 ms | 1.54 ms | 2.43 ms | 0.84 ms | 1.8x | 0.8x |  |
| QOI decode, 12 MP | image 0.25.10 | 38.5 ms | 38.4 ms | 43.4 ms | 6.98 ms | 5.5x | 0.9x |  |
| RAW to RGB, CR2, 24 MP | rawler 0.8.0 | 676 ms | 481 ms | 94.7 ms | 20.2 ms | 24x | 6.3x |  |
| RAW to RGB, CR3, 32 MP | rawler 0.8.0 | 789 ms | 532 ms | 202 ms | 51.3 ms | 10x | 3.4x |  |
| RAW to RGB, NEF, 16 MP | rawler 0.8.0 | 395 ms | 234 ms | 66.6 ms | 10.9 ms | 22x | 6.2x |  |
| RAW to RGB, ARW, 20 MP | rawler 0.8.0 | 344 ms | 174 ms | 65.4 ms | 8.24 ms | 21x | 4.6x |  |
| RAW to RGB, RAF, 24 MP | rawler 0.8.0 | 1252 ms | 495 ms | 264 ms | 48.0 ms | 10x | 4.4x |  |
| RAW to RGB, RW2, 20 MP | rawler 0.8.0 | 454 ms | 141 ms | 81.3 ms | 9.03 ms | 16x | 5.3x |  |
| RAW to RGB, ORF, 20 MP | rawler 0.8.0 | 697 ms | 459 ms | 181 ms | 70.8 ms | 6.5x | 3.4x |  |
| RAW to RGB, CRW, 6 MP | rawler 0.8.0 | 135 ms | 78.9 ms | 33.7 ms | 5.31 ms | 15x | 4.0x |  |
| RAW to RGB, DNG, 24 MP | rawler 0.8.0 | 544 ms | 297 ms | 83.3 ms | 17.6 ms | 17x | 6.4x |  |
| RAW for 1024 px, CR2 | LibRaw 0.22.1, the camera's JPEG | 41.7 ms | 41.1 ms | 21.5 ms | 2.41 ms | 17x | 1.9x |  |
| Resize 12 MP to 1024 px, Lanczos3 | pic-scale 0.7.18 | 9.49 ms | 2.40 ms | 3.87 ms | 0.63 ms | 3.8x | 2.6x |  |
| Resize 12 MP to 256 px, Lanczos3 | fast_image_resize 6.2.0 | 5.61 ms | 4.91 ms | 2.15 ms | 0.97 ms | 5.1x | 2.4x |  |
| 12 MP JPEG to 1024 px JPEG | C libraries combined | 39.7 ms | 39.1 ms | 24.0 ms | 2.90 ms | 13x | 1.6x | 309 KB / 310 KB |
| 24 MP JPEG to 512 px WebP | C libraries combined | 56.1 ms | 56.2 ms | 18.4 ms | 3.94 ms | 14x | 3.1x | 41 KB / 40 KB |
| 12 MP PNG to 1024 px JPEG | Rust crates combined | 160 ms | 132 ms | 66.7 ms | 15.2 ms | 8.7x | 2.2x | 312 KB / 295 KB |
| 12 MP WebP to 1024 px JPEG | C libraries combined | 153 ms | 148 ms | 113 ms | 129 ms | 1.3x | 1.2x | 298 KB / 295 KB |
| 12 MP HEIC to 1024 px JPEG | none | - | - | 147 ms | 13.0 ms | - | - | - / 302 KB |

"Speedup, all cores" compares the best time of the fastest library, with one core or all, with ours. "Speedup, 1 core"
compares processor cycles with the library that needs the fewest, which need not be the one named.

## In the browser

What the imagefast package ships today against the modules built from `imagefast.web.*`, by `web.mjs` in Node 22 on one thread.
"Today" is libheif-js, UTIF, the PSD reader in `src/` and LibRaw. RAW files develop at half size on both sides.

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
