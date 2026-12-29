# Fixtures

| File | Source | Licence |
|---|---|---|
| `xtrans-lossless.raf` | First strip, 36 rows, of a Fujifilm X-T2 file, https://raw.pixls.us/ (number 865) | CC0 1.0 |
| `xtrans-lossy.raf` | First strip, 36 rows, of a Fujifilm X-S10 file, https://raw.pixls.us/ (number 4190) | CC0 1.0 |
| `bayer-lossless.raf` | First strip, 36 rows, of a Fujifilm GFX 50S file, https://raw.pixls.us/ (number 1435) | CC0 1.0 |
| `bayer-lossy16.raf` | First strip, 36 rows, of a Fujifilm GFX100 II file, https://raw.pixls.us/ (number 7175) | CC0 1.0 |

Each keeps the coded samples of the original and new headers of the same kind around them, those of
`bayer-lossy16.raf` with the name of an X-A7; the embedded picture and the other tags are left out. The
hashes in `fixtures_tests.blood` are those of what LibRaw 0.22.1 unpacks. For so small a 16-bit picture
LibRaw takes GBRG for the colour pattern instead of the RGGB of the whole file; there the hash is that of
its samples moved to their RGGB places.
