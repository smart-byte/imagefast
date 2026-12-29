# Fixtures

| File | Source | Licence |
|---|---|---|
| `turned.heic`, `grid.heic`, `layers.heic`, `sequence.heic` | Computed pictures, encoded with the HM 18.0 reference encoder and packed by a script | Made for this package, same licence as the package |
| `hdr-vui.heic` | The stream `ten.hevc` of `pix.hevc` with colours (BT.2020, PQ) set in the sequence parameter set, packed by a script without a `colr` box | Made for this package, same licence as the package |
| `gray.heic` | The stream `gray.hevc` of `pix.hevc` with colours (BT.2020, PQ, constant luminance) set in the sequence parameter set, packed by a script with a profile that `pix.icc` made | Made for this package, same licence as the package |

The hashes in `heic_tests.blood` are those of planes that the HM 18.0 reference decoder gives, put together by the script.
