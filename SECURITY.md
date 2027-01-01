# Security policy

imagefast parses image files that an application's users choose: the library with decoders of its own, the npm package in
`js/` with the browser's, its own header, TIFF and PSD parsers, and bundled ones (LibRaw, libheif, UTIF). A file that
crashes a program or a worker, hangs a decode, reads out of bounds or produces another file's pixels is a security bug here,
not just a decode failure.

## Reporting a vulnerability

Please report privately through GitHub: **Security → Report a vulnerability** on
https://github.com/smart-byte/imagefast (a private security advisory). Do not open a public issue for it.

Include the version of the library or package, the system or browser, and a file or the steps that reproduce the problem.

## Scope

- Supported: the latest released version of the library and of the npm package.
- In the library every broken file has to end in an error. A trap, with which Blood stops a program before it does something
  undefined, is a bug as well.
- Time and memory follow the size that a file claims for its picture. Minutes for a small file that claims a huge one are no
  bug: `max_pixels` limits them ([README.md](README.md#limits)).
- Bugs in LibRaw, libheif or UTIF themselves are best reported upstream as well; the npm package ships LibRaw 0.22.1,
  libheif-js 1.23.5 and UTIF 3.1.0, and picks up their fixes with a rebuild.
- In browsers all decoding runs inside the sandbox (WebAssembly or JavaScript in a worker). There is no server component
  and nothing is uploaded.
