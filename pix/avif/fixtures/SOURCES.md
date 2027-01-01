# Fixtures

All from the libavif test data, https://github.com/AOMediaCodec/libavif/tree/main/tests/data, BSD-2-Clause (libavif LICENSE).

| File | Name there | Why |
|---|---|---|
| `alpha_no_size.avif` | `alpha_noispe.avif` | alpha item without `ispe`, colours named by the sequence header alone |
| `grid_tile_alpha.avif` | `color_grid_alpha_nogrid.avif` | grid whose tiles have an alpha item each |
| `turned.avif` | `clap_irot_imir_non_essential.avif` | crop, rotation and mirror; 10 bit |
| `layers.avif` | `draw_points_idat_progressive.avif` | several frames per item, data in `idat` |
| `sequence.avif` | `colors-animated-12bpc-keyframes-0-2-3.avif` | made to use its tracks: `pitm` renamed to `free`, a `tref` box of kind `prem` added to the colour track; 12 bit, 4:2:2 |
| `alpha_two_ipma.avif` | made from `alpha_noispe.avif` | the same, with a second `ipma` box of two-byte links (empty) after the first, `iloc` offsets moved by its 16 bytes |

The hashes in `avif_tests.blood` are those of the planes that libavif 1.4.2 with dav1d 1.5.1 gives for these files, with
8 bits per sample. libavif refuses `turned.avif`: its planes come from dav1d 1.6.0.
