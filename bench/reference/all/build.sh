#!/bin/sh
# Builds liball.dylib, one library with what imagefast covers, from other people's libraries, and weighs it.
# IFX_REF holds the libraries of the speed benchmark (reference/c/build.sh), and beside them the sources of SVT-AV1, libheif,
# libjxl, libwebp and libjpeg-turbo in dl/svt-av1/src, dl/libheif/x, dl/libjxl/x, dl/webp/x and dl/jpeg-turbo/x, and a LibRaw
# without OpenMP in prefix-libraw-plain/. SRC has the headers of stb and qoi.
# Five libraries are built anew, with options that leave out what this job does not need, but with the compiler flags of the
# speed benchmark. OPT sets other flags for these five and for the two files here.
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REF=${IFX_REF:?a folder with dl/ and prefix/}
SRC=${SRC:?a folder with stb/ and qoi/}
OUT=${OUT:?a folder to build in}
OPT=${OPT:--O3 -mcpu=apple-m3}
BREW=/opt/homebrew/opt
PFX=$REF/prefix
mkdir -p "$OUT"

# lib NAME SOURCE TARGETS FLAGS OPTION..: builds static libraries in $OUT/NAME.
lib() {
  name=$1 source=$2 targets=$3 flags="$OPT -DNDEBUG $4"; shift 4
  [ ! -f "$OUT/$name/done" ] || return 0
  cmake -S "$source" -B "$OUT/$name" -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DBUILD_TESTING=OFF -DCMAKE_PREFIX_PATH="$PFX" \
    -DCMAKE_C_FLAGS_RELEASE="$flags" -DCMAKE_CXX_FLAGS_RELEASE="$flags" "$@" > "$OUT/$name.log" 2>&1
  cmake --build "$OUT/$name" --target $targets -j 6 >> "$OUT/$name.log" 2>&1
  touch "$OUT/$name/done"
}
# SVT-AV1 writes AVIF. Its build for mobile apps has only 8 bits, like imagefast, and is 1.2 MB smaller than libaom. No Apple
# processor runs SVE code.
lib svt "$REF/dl/svt-av1/src" SvtAv1Enc "" -DMOBILE_BUILD=ON -DENABLE_SVE=OFF -DENABLE_SVE2=OFF -DCMAKE_OUTPUT_DIRECTORY="$OUT/svt"
ln -sfn "$REF/dl/svt-av1/src/Source/API" "$OUT/svt/svt-av1"
# dav1d reads AVIF.
lib heif "$REF/dl/libheif/x" heif "" -DENABLE_PLUGIN_LOADING=OFF -DWITH_EXAMPLES=OFF -DWITH_GDK_PIXBUF=OFF -DWITH_LIBSHARPYUV=OFF -DWITH_X265=OFF \
  -DWITH_OpenH264_DECODER=OFF -DWITH_AOM_DECODER=OFF -DWITH_AOM_ENCODER=OFF -DWITH_DAV1D=ON -DWITH_SvtEnc=ON -DSvtEnc_INCLUDE_DIR="$OUT/svt" -DSvtEnc_LIBRARY="$OUT/svt/libSvtAv1Enc.a"
# The picture of a JPEG XL file needs neither its metadata nor the data for turning it back into a JPEG file, and so no Brotli.
lib jxl "$REF/dl/libjxl/x" "jxl jxl_threads" "" -DJPEGXL_ENABLE_BOXES=OFF -DJPEGXL_ENABLE_TRANSCODE_JPEG=OFF -DJPEGXL_ENABLE_SKCMS=OFF \
  -DJPEGXL_ENABLE_SJPEG=OFF -DJPEGXL_ENABLE_TOOLS=OFF -DJPEGXL_FORCE_SYSTEM_BROTLI=ON
lib webp "$REF/dl/webp/x" "webp webpdemux" "-DWEBP_REDUCE_SIZE -DWEBP_DISABLE_STATS" -DWEBP_NEAR_LOSSLESS=OFF
# LibRaw and the libtiff from Homebrew expect the interface of libjpeg 8. With another one, JPEG data inside RAW and TIFF files fails.
lib jpeg "$REF/dl/jpeg-turbo/x" jpeg-static "" -DENABLE_SHARED=OFF -DWITH_JPEG8=ON -DWITH_TURBOJPEG=OFF -DWITH_TOOLS=OFF

FLAGS="$OPT -DNDEBUG -fvisibility=hidden -I$SRC/stb -I$SRC/qoi -I$REF/dl/libheif/x/libheif/api -I$OUT/heif -I$OUT/jpeg -I$REF/dl/jpeg-turbo/x/src \
  -I$PFX/include -I$REF/prefix-libraw-plain/include -I$BREW/libtiff/include -I$BREW/giflib/include -I$BREW/little-cms2/include"
/usr/bin/clang $FLAGS -c "$HERE/single.c" -o "$OUT/single.o"
/usr/bin/clang++ -std=c++17 $FLAGS -c "$HERE/all.cpp" -o "$OUT/all.o"
# -dead_strip drops only functions that nothing refers to. single.c has stand-ins for large ones that are referred to but never called.
# Highway is header code inside libjxl and has no object of its own here.
/usr/bin/clang++ -dynamiclib $OPT -Wl,-dead_strip -Wl,-exported_symbol,_all_transcode -Wl,-map,"$OUT/all.map" -install_name @rpath/liball.dylib -o "$OUT/liball.dylib" \
  "$OUT/all.o" "$OUT/single.o" "$OUT/heif/libheif/libheif.a" "$PFX/lib/libde265.a" "$PFX/lib/libdav1d.a" "$OUT/svt/libSvtAv1Enc.a" \
  "$OUT/jxl/lib/libjxl.a" "$OUT/jxl/lib/libjxl_cms.a" "$OUT/jxl/lib/libjxl_threads.a" "$BREW/little-cms2/lib/liblcms2.a" \
  "$REF/prefix-libraw-plain/lib/libraw.a" "$BREW/libtiff/lib/libtiff.a" "$BREW/zstd/lib/libzstd.a" "$BREW/giflib/lib/libgif.a" \
  "$PFX/lib/libpng16.a" "$OUT/jpeg/libjpeg.a" "$OUT/webp/libwebpdemux.a" "$OUT/webp/libwebp.a" "$OUT/webp/libsharpyuv.a" "$BREW/zlib-ng-compat/lib/libz.a"
cp "$OUT/liball.dylib" "$OUT/liball-stripped.dylib"
strip -x "$OUT/liball-stripped.dylib"
/usr/bin/clang++ -std=c++17 -O1 "$HERE/try.cpp" "$OUT/liball.dylib" -Wl,-rpath,"$OUT" -o "$OUT/try"
echo "$(wc -c < "$OUT/liball-stripped.dylib") bytes, $(gzip -9 -c "$OUT/liball-stripped.dylib" | wc -c) with gzip"
otool -L "$OUT/liball-stripped.dylib" | tail -n +2
