#!/bin/sh
# Builds refc into $OUT. IFX_REF names a folder with the libraries. dl/ has the sources of fpng and Wuffs, stb_image.h and
# qoi.h in dl/single, and LibRaw built with OpenMP in dl/libraw/src-omp. prefix/ has headers and static libraries of
# libjpeg-turbo, libpng, libspng, libdeflate, libwebp, libheif (with libde265 and dav1d), libde265, libavif (with libaom,
# SVT-AV1, dav1d and libyuv, without which it converts colours in plain C), libaom, SVT-AV1, dav1d, libyuv, libjxl and Highway.
# The rest comes from Homebrew: libtiff, giflib, libomp, little-cms2, brotli, zlib-ng-compat, xz and zstd.
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REF=${IFX_REF:?a folder with dl/ and prefix/}
OUT=${OUT:-$REF/bin}
OBJ=${OBJ:-$REF/obj}
PFX=$REF/prefix
BREW=/opt/homebrew/opt
mkdir -p "$OBJ" "$OUT"
CC=${CC:-/usr/bin/clang}
CXX=${CXX:-/usr/bin/clang++}
OPT="-O3 -mcpu=apple-m3 -DNDEBUG"
CFLAGS="$OPT -std=gnu11 -Wall -Wno-unused-parameter -Wno-unused-function -I$HERE -I$PFX/include -I$REF/dl/wuffs -I$REF/dl/single -I$BREW/libtiff/include -I$BREW/giflib/include -I$PFX/include"
CXXFLAGS="$OPT -std=c++17 -I$REF/dl/fpng"
for f in main io codec_jpeg codec_png codec_webp codec_resize codec_tiff_gif codec_imageio codec_thumb codec_avif_heif codec_single; do
  "$CC" $CFLAGS -c "$HERE/$f.c" -o "$OBJ/$f.o"
done
"$CC" $CFLAGS -fobjc-arc -c "$HERE/codec_coreimage.m" -o "$OBJ/codec_coreimage.o"
"$CC" $CFLAGS -c "$HERE/codec_wuffs.c" -o "$OBJ/codec_wuffs.o" -w
"$CXX" $CXXFLAGS -c "$HERE/codec_fpng.cpp" -o "$OBJ/codec_fpng.o"
"$CXX" $CXXFLAGS -c "$REF/dl/fpng/fpng.cpp" -o "$OBJ/fpng.o"
"$CXX" $CXXFLAGS -I$PFX/include -c "$HERE/codec_jxl.cpp" -o "$OBJ/codec_jxl.o"
LR=$REF/dl/libraw/src-omp
"$CXX" $OPT -std=c++17 -Xclang -fopenmp -I$BREW/libomp/include -I$LR -I$PFX/include -c "$HERE/codec_raw.cpp" -o "$OBJ/codec_raw.o"
"$CXX" -O3 -Xclang -fopenmp -framework Accelerate -framework Foundation -framework CoreImage -framework CoreServices -framework ImageIO -framework CoreGraphics -framework CoreFoundation -o "$OUT/refc" "$OBJ"/*.o \
  "$LR/lib/.libs/libraw.a" -L"$BREW/libomp/lib" -lomp \
  "$PFX/lib/libheif.a" "$PFX/lib/libde265.a" "$PFX/lib/libavif.a" "$PFX/lib/libyuv.a" "$PFX/lib/libaom.a" "$PFX/lib/libSvtAv1Enc.a" "$PFX/lib/libdav1d.a" \
  "$PFX/lib/libjxl.a" "$PFX/lib/libjxl_cms.a" "$BREW/little-cms2/lib/liblcms2.a" "$PFX/lib/libjxl_threads.a" "$PFX/lib/libhwy.a" \
  "$BREW/brotli/lib/libbrotlienc.a" "$BREW/brotli/lib/libbrotlidec.a" "$BREW/brotli/lib/libbrotlicommon.a" \
  "$PFX/lib/libspng_static.a" "$PFX/lib/libpng16.a" "$PFX/lib/libdeflate.a" \
  "$PFX/lib/libturbojpeg-nozlib.a" "$PFX/lib/libjpeg.a" "$BREW/zlib-ng-compat/lib/libz.a" "$PFX/lib/libwebp.a" "$PFX/lib/libwebpdemux.a" "$PFX/lib/libsharpyuv.a" \
  "$BREW/libtiff/lib/libtiff.a" "$BREW/giflib/lib/libgif.a" "$BREW/xz/lib/liblzma.a" "$BREW/zstd/lib/libzstd.a"
echo "built $OUT/refc"
