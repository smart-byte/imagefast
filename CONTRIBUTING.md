# Contributing

The library is written in [Blood](https://github.com/anomalyco/blood): `imagefast/` finds out which format a file has and
calls `pix/`, where every format is a package of its own. The npm package in `js/` has [its own guide](js/CONTRIBUTING.md).

```bash
blood check && blood lint && blood test      # Blood 0.0.26, pinned in workspace.blood, and Clang
node --test imagefast/web/loader.test.mjs
```

- [DESIGN.md](DESIGN.md) has the contracts that every decoder and encoder keeps, and the conventions.
- A fix for a file needs a test. Small files go into the `fixtures/` of the package, with origin and licence in `SOURCES.md`.
- A change for speed needs numbers from before and after: see [bench/README.md](bench/README.md).
- Nothing may be ported from GPL or LGPL code. What you adapt from other projects goes into
  [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) with its licence.
- One change per pull request.

[imagefast.dev](https://imagefast.dev) is made of `site/`, with the page of the npm package below `/js/`. To see a change,
build the WebAssembly module as in [README.md](README.md), run `npm run site:build` in `js` and `node site/build.mjs`, and
serve `site/dist`.

## Releasing

For maintainers. A tag that starts with `v` releases the library, `js-v` is [for the npm package](js/CONTRIBUTING.md#releasing).
Each has its own version.

1. In one commit, set `VERSION` in `imagefast/shell/shell.blood` and the version in the commands in `README.md`, and put the
   date on that version's section in `CHANGELOG.md`.
2. When it is on `main` and `library.yml` has passed there, tag it: `git tag v0.2.0 && git push origin v0.2.0`.

`.github/workflows/release-library.yml` then checks the tag against `VERSION` and the changelog, tests on Linux and macOS,
builds and tries the files, and creates the GitHub release with them and that section. The page waits for these files and is
published after that. `.github/release.sh` builds and tries the files for one system, also on your computer.

## Reporting bugs

Attach or link the file that fails, and name the version, the system or browser, and the call. For RAW files the camera
matters too.
