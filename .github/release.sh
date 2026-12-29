#!/usr/bin/env bash
# release.sh [web]: builds what a release offers for this system, or the WebAssembly modules, tries it and packs it as
# dist/imagefast-SYSTEM.tar.gz. Nothing in it decodes HEIC, see PATENTS.md.
set -euo pipefail
cd "$(dirname "$0")/.."

die() { echo "release.sh: $*" >&2; exit 1; }

version=$(sed -nE 's/^priv const VERSION: str = "(.*)"$/\1/p' imagefast/shell/shell.blood)
[ -n "$version" ] || die 'no VERSION in imagefast/shell/shell.blood'
for=${1:-$(uname -sm)}
case $for in
  web) system=web ;;
  'Darwin arm64') system=macos-arm64 library=libimagefast.dylib ;;
  'Linux aarch64') system=linux-arm64 library=libimagefast.so ;;
  'Linux x86_64') system=linux-x64 library=libimagefast.so ;;
  *) die "no release for $for" ;;
esac
name=imagefast-$system
to=$PWD/dist/$name
rm -rf "$to"
mkdir -p "$to"
cp LICENSE PATENTS.md THIRD_PARTY_NOTICES.md "$to"
try=$(mktemp -d "${TMPDIR:-/tmp}/imagefast.XXXXXX")
trap 'rm -rf "$try"' EXIT

heic=pix/heic/fixtures/gray.heic
webp=pix/webp/fixtures/rich.webp
avif=pix/avif/fixtures/grid_tile_alpha.avif
raw=pix/raw/fuji/fixtures/xtrans-lossless.raf

native() {
  export BLOOD_NO_RELR=1 # packed relocations need glibc 2.36
  blood build imagefast.cli.main -o "$to/imagefast" --opt 3 --lto thin
  blood build imagefast.cabi -o "$to/$library" --emit cdylib --emit-header="$to/imagefast.h" --opt 3 --lto thin
  # Without a name in the library, programs look for it where it was when they were linked. Blood only writes one on macOS.
  if [[ $system = linux-* ]]; then patchelf --set-soname "$library" "$to/$library"; fi

  [ "$("$to/imagefast" --version)" = "imagefast $version" ] || die 'the program has another version'
  "$to/imagefast" convert "$webp" "$try/a.jpg" --width 100
  "$to/imagefast" convert "$raw" "$try/b.avif"
  "$to/imagefast" info "$heic"
  if "$to/imagefast" convert "$heic" "$try/c.png"; then die 'the program decodes HEIC'; fi
  "${BLOOD_CC:-cc}" -O1 -pthread -I"$to" bench/threads.c "$to/$library" -Wl,-rpath,"$to" -o "$try/threads"
  "$try/threads" 256 4 "$webp" "$avif" "$raw" "$try/a.jpg" "$try/b.avif"
  if "$try/threads" 256 1 "$heic"; then die 'the library decodes HEIC'; fi

  # README.md promises that nothing is needed but glibc 2.34, which is that of Red Hat Enterprise Linux 9. Ubuntu 22.04 and
  # Debian 12 have later ones.
  if [[ $system = linux-* ]]; then
    objdump -p "$to/imagefast" "$to/$library" > "$try/headers"
    needs=$(awk '$1 == "NEEDED" && $2 !~ /^(libc|ld-linux.*)\.so/ { print $2 }' "$try/headers" | sort -u | xargs)
    [ -z "$needs" ] || die "the build needs $needs"
    needs=$(grep -oE 'GLIBC_[A-Z0-9_.]+' "$try/headers" | sort -uV | tail -1)
    [ "$(printf '%s\nGLIBC_2.34\n' "$needs" | sort -V | tail -1)" = GLIBC_2.34 ] || die "the build needs $needs"
  fi
}

web() {
  module() { blood build "$1" -o "$to/$2.wasm" --target wasm32-unknown-unknown --emit cdylib --opt 3; }
  module imagefast.cabi imagefast
  for format in avif jxl psd raw tiff; do module "imagefast.web.$format" "$format"; done
  cp imagefast/web/loader.js "$to"
  echo '{ "type": "module" }' > "$to/package.json" # also in a project whose own package.json says "commonjs"

  TO=$to HEIC=$heic WEBP=$webp AVIF=$avif RAW=$raw node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const { TO, HEIC, WEBP, AVIF, RAW } = process.env;
const { load } = await import(`${TO}/loader.js`);
const module = async (name) => load(await readFile(`${TO}/${name}.wasm`));
const unsupported = { code: 'unsupported' };

const all = await module('imagefast');
await assert.rejects(all.thumbnail(await readFile(HEIC), { width: 64 }), unsupported);
const jxl = (await all.transcode(await readFile(WEBP), { width: 64, type: 'image/jxl', quality: 80 })).file;
// Two gray pixels and two coloured ones: nothing here writes these formats.
const tags = [[256, 2], [257, 1], [258, 8], [259, 1], [262, 1], [273, 110], [278, 1], [279, 2]];
const entries = tags.flatMap(([tag, value]) => [tag & 255, tag >> 8, 3, 0, 1, 0, 0, 0, value, 0, 0, 0]);
const tiff = Uint8Array.of(73, 73, 42, 0, 8, 0, 0, 0, tags.length, 0, ...entries, 0, 0, 0, 0, 10, 200);
const psd = Buffer.from('8BPS\0\x01\0\0\0\0\0\0\0\x03\0\0\0\x01\0\0\0\x02\0\x08\0\x03' + '\0'.repeat(14) + 'colour');
for (const [name, bytes] of Object.entries({ avif: await readFile(AVIF), jxl, psd, raw: await readFile(RAW), tiff })) {
  const one = await module(name);
  assert.deepEqual(await one.thumbnail(bytes, { width: 64 }), await all.thumbnail(bytes, { width: 64 }));
  await assert.rejects(one.thumbnail(await readFile(WEBP), { width: 64 }));
}
JS
}

if [ $system = web ]; then web; else native; fi
COPYFILE_DISABLE=1 tar -C dist -czf "dist/$name.tar.gz" "$name"
tar -tzvf "dist/$name.tar.gz"
