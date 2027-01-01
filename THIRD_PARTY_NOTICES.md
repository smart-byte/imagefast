# Third-party notices

Code in the library that was adapted from other projects, and their licences. This file, [LICENSE](LICENSE) and
[PATENTS.md](PATENTS.md) have to go along with every build. The npm package has
[a list of its own](js/THIRD_PARTY_NOTICES.md). The fonts of imagefast.dev are cut out of Roboto Serif and IBM Plex Mono,
under the [SIL Open Font License 1.1](site/fonts/OFL.txt). Its photos come from [raw.pixls.us](https://raw.pixls.us), all CC0.

| Project and licence | What was taken | Used in |
|---|---|---|
| jxl-oxide 0.12 (`jxl-image`, `jxl-bitstream`, `jxl-frame`, MIT or Apache-2.0) | Header field order and distributions, read as a reference; no code copied | `pix/jxl/header.blood`, `pix/jxl/bits.blood` |
| libjxl 0.13 (BSD-3-Clause) | VarDCT mode (block shapes, scan orders, quantisation tables, contexts, inverse transforms, smoothing of the lowest frequencies, XYB and YCbCr to RGB, transfer curves), Modular mode (predictors, weighted predictor, palette, colour transforms, squeeze), entropy codes, ICC decoding, patches, splines, noise, blending, spot colours, restoration filters, upsampling, dithering and their constant tables, ported | `pix/jxl/*.blood` |
| libjxl 0.13 (BSD-3-Clause) | Lossless encoding: field order of the headers, writing of ANS distributions and alias tables, bit counts of symbols and ICC header prediction, after the encoder and the decoder | `pix/jxl/encode/*.blood` |
| libjxl 0.13 and libjxl-tiny (BSD-3-Clause) | Lossy encoding: XYB and its constants, forward transforms, quantisation weights, the rules from quality to steps, colour from brightness, contexts and orders of coefficients, layout of the sections, adapted | `pix/jxl/encode/vardct/*.blood` |
| libwebp 1.6 (BSD-3-Clause) | Lossy decoder: boolean decoder with its end-of-data rule, coefficient and mode parsing, compact block codes, inverse transforms, prediction with its border values, loop filter and its strengths, constant tables, adapted | `pix/webp/bool.blood`, `pix/webp/vp8*.blood` |
| libwebp 1.6 (BSD-3-Clause) | Lossless decoder: order of the codes, plane codes, prefix values, colour cache hash, transforms and their rounding, constant tables, adapted. Animations: rules for key frames, disposal and blending with their fixed-point numbers, smooth chroma and conversion to RGB, adapted | `pix/webp/lossless*.blood`, `pix/webp/vp8l.blood`, `pix/webp/anim.blood`, `pix/webp/frames.blood`, `pix/webp/vp8_rgba.blood` |
| `image/png` of the Blood distribution (MIT, Copyright 2026 Anomaly) | The idea of undoing the Paeth filter in several rows at once, each a pixel behind the one above; written anew | `pix/png/wave.blood` |
| `image/webp` of the Blood distribution (MIT, Copyright 2026 Anomaly) | Read as a reference for decoding loops and predictors; no code copied | `pix/webp/lossless_loop.blood`, `pix/webp/lossless_predict.blood` |
| libwebp 1.6 (BSD-3-Clause) | Encoder: quantiser, lambda, segment and loop filter formulas, rate model, trellis, chroma DC diffusion, mode costs and the constant tables, ported | `pix/webp/encode/vp8/*.blood` |
| HM 18.0, the HEVC reference software (BSD-3-Clause) | Constant tables (context start values, arithmetic decoder states, scan and scaling lists, filter thresholds) and behaviour used as the reference | `pix/hevc/*.blood` |
| dcraw 9.28 (free for all uses except its RESTRICTED Foveon functions, which were not used) | sRAW and mRAW conversion, dark borders per sensor size, colour matrices and white levels per model, slice order, maker note fields | `pix/raw/canon/reduced.blood`, `pix/raw/canon/levels.blood`, `pix/raw/canon/models.blood`, `pix/raw/canon/slices.blood`, `pix/raw/canon/notes.blood` |
| dcraw 9.28 (free for all uses except its RESTRICTED Foveon functions, which were not used) | Huffman codes, layout of the linearisation and white balance tags with their decryption tables, picture borders per model, packing variants, layout of reduced-size files | `pix/raw/nikon/*.blood`, `pix/raw/packed/packed.blood` |
| dcraw 9.28 (free for all uses except its RESTRICTED Foveon functions, which were not used) | Length codes and column order of the first ARW files, layout of the lossy blocks and the tone curve, decryption of the private data, its tags, picture borders per sensor width | `pix/raw/sony/*.blood` |
| dcraw 9.28 (free for all uses except its RESTRICTED Foveon functions, which were not used) | Colour matrices, black and white levels per camera, names under which Panasonic sold the same body; the shape of the X-Trans green interpolation filters, with rounded weights | `pix/raw/matrix/table_*.blood`, `pix/raw/matrix/matrix.blood`, `pix/raw/develop/xtrans_rows.blood` |
| dcraw 9.28 (free for all uses except its RESTRICTED Foveon functions, which were not used) | Olympus coder, Panasonic format 4 and the split of its blocks, layout of the Pentax code table, Samsung compressions 1 to 3, packing variants, maker note tags, picture borders per sensor size, black from masked columns; Phase One formats 1 to 5, order of the bits and pairs in Hasselblad files, Leaf's tags, Kodak's segments, the DC50 coder with its tables and the two forms of the DC120, Kodak and Epson balance tags, Minolta's header | `pix/raw/misc/*.blood` |
| dcraw 9.28 (free for all uses except its RESTRICTED Foveon functions, which were not used) | Places of previews in maker notes | `pix/raw/previews.blood` |
| dcraw 9.28 (free for all uses except its RESTRICTED Foveon functions, which were not used) | CRW files: records of the container, code tables and layout of the blocks, the test for the lowest bits, dark borders per sensor size, places of the white balance, matrices of the PowerShot G1 and Pro90 | `pix/raw/crw/*.blood` |
| libjpeg-turbo 3.2.1 (IJG licence) | Arithmetic of the colour conversion, chroma averaging, accurate forward DCT (`jfdctint`) and quantiser rounding, edge and dummy block rules, construction of optimal Huffman tables, the standard progressive scan script; reimplemented, no code copied | `pix/jpeg/encode/*.blood`, `pix/color/*.blood` |
| libdeflate 1.27 (MIT, Copyright 2016 Eric Biggers, Copyright 2024 Google LLC) | Inflate: layout and building of the decoding tables and the fast loop. Deflate: hash chains and pairs, greedy and lazy parsing with their limits, block splitting, code lengths. Ported | `pix/flate/tables.blood`, `pix/flate/fast.blood`, `pix/flate/marks.blood`, `pix/flate/match.blood`, `pix/flate/quick.blood`, `pix/flate/parse.blood`, `pix/flate/block.blood`, `pix/flate/codes.blood` |
| pugz (MIT), rapidgzip (MIT or Apache-2.0) | The method of decoding from the middle of a stream with symbols for the unknown window; no code copied | `pix/flate/marks.blood`, `pix/flate/search.blood`, `pix/flate/parallel.blood` |
| dav1d 1.6.0 (BSD-2-Clause) | Constant tables (default probabilities, scans, contexts, quantisers, filter taps, noise) and the logic of header, block, coefficient and motion vector parsing, prediction, inverse transforms, the filters after reconstruction and film grain, ported | `pix/av1/*.blood` |
| libaom 3.14.1 (BSD-2-Clause) | The range coder (`entenc`), deblocking and CDEF strengths from the quantiser step, quantiser matrix levels and chroma steps for still pictures, finer steps for superblocks with little variance, the 64 quantiser steps that applications choose from; ported | `pix/av1/encode/coder.blood`, `pix/av1/encode/headers.blood`, `pix/av1/encode/encode.blood`, `pix/av1/encode/plan.blood` |
| libavif 1.4.2 (BSD-2-Clause) | The formulas from quality to quantiser, ported | `pix/av1/encode/encode.blood` |
| Little CMS 2.20 (MIT, Copyright 2023 Marti Maria Saguer) | Meaning of the parametric curves, coding of the connection space, choice of tables, tetrahedral interpolation, grid sizes and the rules for axes that follow the tone curve; reimplemented, no code copied | `pix/icc/*.blood` |
| libwebp 1.6 (BSD-3-Clause) | Smooth chroma and conversion to RGB, reimplemented | `pix/tiff/webp_blocks.blood` |
| LibTIFF 4.7.2 (libtiff licence) | Arithmetic of the conversion of uncompressed YCbCr samples, ported; its behaviour used as the reference elsewhere | `pix/tiff/ycc.blood` |
| libjpeg-turbo 3.2.1 (IJG licence) | Accurate integer inverse DCT (`jidctint`), reimplemented | `pix/tiff/plain_jpeg.blood` |
| libjpeg-turbo 3.2.1 (IJG licence) | Accurate integer inverse DCT (`jidctint`) for 8 and 12 bits, smooth chroma for 12 (`jdsample`), arithmetic decoding with its state table (`jdarith`, `jaricom`), rounding of the smooth chroma, behaviour with damaged files; reimplemented | `pix/jpeg/*.blood`, `pix/color/chroma.blood` |
| x3f tools, 2015 (BSD-3-Clause) | Layout of the container and its sections, unpacking of the settings, codes and prediction of the samples, names and use of the settings for black, white, balance, colours, shading and bad photosites; adapted | `pix/raw/sigma/*.blood` |

## libwebp

```
Copyright (c) 2010, Google Inc. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

  * Redistributions of source code must retain the above copyright
    notice, this list of conditions and the following disclaimer.

  * Redistributions in binary form must reproduce the above copyright
    notice, this list of conditions and the following disclaimer in
    the documentation and/or other materials provided with the
    distribution.

  * Neither the name of Google nor the names of its contributors may
    be used to endorse or promote products derived from this software
    without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

## HM

Its files also say: "This software may be subject to other third party and contributor rights, including patent rights, and
no such rights are granted under this license."

```
Copyright (c) 2010-2022, ITU/ISO/IEC
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 * Redistributions of source code must retain the above copyright notice,
   this list of conditions and the following disclaimer.
 * Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.
 * Neither the name of the ITU/ISO/IEC nor the names of its contributors may
   be used to endorse or promote products derived from this software without
   specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS
BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR
CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF
SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS
INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN
CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE)
ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF
THE POSSIBILITY OF SUCH DAMAGE.
```

## Little CMS

```
MIT License

Copyright (c) 2023 Marti Maria Saguer

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject
to the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY
CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,
TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

## LibTIFF

```
Copyright © 1988-1997 Sam Leffler
Copyright © 1991-1997 Silicon Graphics, Inc.

Permission to use, copy, modify, distribute, and sell this software and
its documentation for any purpose is hereby granted without fee, provided
that (i) the above copyright notices and this permission notice appear in
all copies of the software and related documentation, and (ii) the names of
Sam Leffler and Silicon Graphics may not be used in any advertising or
publicity relating to the software without the specific, prior written
permission of Sam Leffler and Silicon Graphics.

THE SOFTWARE IS PROVIDED "AS-IS" AND WITHOUT WARRANTY OF ANY KIND,
EXPRESS, IMPLIED OR OTHERWISE, INCLUDING WITHOUT LIMITATION, ANY
WARRANTY OF MERCHANTABILITY OR FITNESS FOR A PARTICULAR PURPOSE.

IN NO EVENT SHALL SAM LEFFLER OR SILICON GRAPHICS BE LIABLE FOR
ANY SPECIAL, INCIDENTAL, INDIRECT OR CONSEQUENTIAL DAMAGES OF ANY KIND,
OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS,
WHETHER OR NOT ADVISED OF THE POSSIBILITY OF DAMAGE, AND ON ANY THEORY OF
LIABILITY, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE
OF THIS SOFTWARE.
```

## libjpeg-turbo

This software is based in part on the work of the Independent JPEG Group. The files of this library are not the
originals: they were written anew in Blood after them.

```
The authors make NO WARRANTY or representation, either express or implied,
with respect to this software, its quality, accuracy, merchantability, or
fitness for a particular purpose.  This software is provided "AS IS", and you,
its user, assume the entire risk as to its quality and accuracy.

This software is copyright (C) 1991-2020, Thomas G. Lane, Guido Vollbeding.
All Rights Reserved except as specified below.

Permission is hereby granted to use, copy, modify, and distribute this
software (or portions thereof) for any purpose, without fee, subject to these
conditions:
(1) If any part of the source code for this software is distributed, then this
README file must be included, with this copyright and no-warranty notice
unaltered; and any additions, deletions, or changes to the original files
must be clearly indicated in accompanying documentation.
(2) If only executable code is distributed, then the accompanying
documentation must state that "this software is based in part on the work of
the Independent JPEG Group".
(3) Permission for use of this software is granted only if the user accepts
full responsibility for any undesirable consequences; the authors accept
NO LIABILITY for damages of any kind.

These conditions apply to any software derived from or based on the IJG code,
not just to the unmodified library.  If you use our work, you ought to
acknowledge us.

Permission is NOT granted for the use of any IJG author's name or company name
in advertising or publicity relating to this software or products derived from
it.  This software may be referred to only as "the Independent JPEG Group's
software".

We specifically permit and encourage the use of this software as the basis of
commercial products, provided that all warranty or liability claims are
assumed by the product vendor.
```

## libdeflate

```
Copyright 2016 Eric Biggers
Copyright 2024 Google LLC

Permission is hereby granted, free of charge, to any person
obtaining a copy of this software and associated documentation files
(the "Software"), to deal in the Software without restriction,
including without limitation the rights to use, copy, modify, merge,
publish, distribute, sublicense, and/or sell copies of the Software,
and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS
BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN
ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## dav1d

```
Copyright © 2018-2025, VideoLAN and dav1d authors
Copyright © 2018-2023, Two Orioles, LLC
Copyright © 2018, Niklas Haas
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR
ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

## libaom

```
Copyright (c) 2016, Alliance for Open Media. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions
are met:

1. Redistributions of source code must retain the above copyright
   notice, this list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright
   notice, this list of conditions and the following disclaimer in
   the documentation and/or other materials provided with the
   distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS
FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE
COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT,
INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING,
BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT
LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN
ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE
POSSIBILITY OF SUCH DAMAGE.
```

## libavif

```
Copyright 2019 Joe Drago. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
this list of conditions and the following disclaimer in the documentation
and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

## libjxl

```
Copyright (c) the JPEG XL Project Authors.
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived from
   this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

## dcraw

```
dcraw.c -- Dave Coffin's raw photo decoder
Copyright 1997-2018 by Dave Coffin, dcoffin a cybercom o net

This is a command-line ANSI C program to convert raw photos from
any digital camera on any computer running any operating system.

No license is required to download and use dcraw.c.  However,
to lawfully redistribute dcraw, you must either (a) offer, at
no extra charge, full source code* for all executable files
containing RESTRICTED functions, (b) distribute this code under
the GPL Version 2 or later, (c) remove all RESTRICTED functions,
re-implement them, or copy them from an earlier, unrestricted
Revision of dcraw.c, or (d) purchase a license from the author.

The functions that process Foveon images have been RESTRICTED
since Revision 1.237.  All other code remains free for all uses.
```

## x3f tools

```
----------------------------------------------------------------
BSD-style License
----------------------------------------------------------------

* Copyright (c) 2015,
*   Roland Karlsson (roland@proxel.se)
*   Erik Karlsson (erik.r.karlsson@gmail.com)
*   Mark Roden (mmroden@gmail.com) - [anisotropic filtering parts]
* All rights reserved.
*
* Redistribution and use in source and binary forms, with or without
* modification, are permitted provided that the following conditions are met:
*     * Redistributions of source code must retain the above copyright
*       notice, this list of conditions and the following disclaimer.
*     * Redistributions in binary form must reproduce the above copyright
*       notice, this list of conditions and the following disclaimer in the
*       documentation and/or other materials provided with the distribution.
*     * Neither the name of the organization nor the
*       names of its contributors may be used to endorse or promote products
*       derived from this software without specific prior written permission.
*
* THIS SOFTWARE IS PROVIDED BY COPYRIGHT HOLDERS ''AS IS'' AND ANY
* EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
* WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
* DISCLAIMED. IN NO EVENT SHALL COPYRIGHT HOLDERS BE LIABLE FOR ANY
* DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
* (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
* LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
* ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
* (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
* SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

## Standard library of Blood

Every build contains parts of it. The library itself took the constants of its logarithms from FDLIBM, by way of musl, its arc
tangent and the table for the cosine of large numbers from FDLIBM too, and its remainder and fused multiply-add for WebAssembly
from musl.

```
MIT License

Copyright (c) 2026 Anomaly
musl: Copyright © 2005-2020 Rich Felker, et al.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

```
Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.

Developed at SunPro, a Sun Microsystems, Inc. business.
Permission to use, copy, modify, and distribute this software
is freely granted, provided that this notice is preserved.
```

```
Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.

Developed at SunSoft, a Sun Microsystems, Inc. business.
Permission to use, copy, modify, and distribute this
software is freely granted, provided that this notice
is preserved.
```
