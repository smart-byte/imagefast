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

Releases of the library have tags such as `v0.2.0`, those of the npm package `js-v0.2.0`.

## Reporting bugs

Attach or link the file that fails, and name the version, the system or browser, and the call. For RAW files the camera
matters too.
