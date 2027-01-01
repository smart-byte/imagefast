//! refrs: the Rust libraries behind the command line of pix/harness/harness.blood.

mod avif;
mod best;
mod heic;
mod bench;
mod common;
mod jpeg;
mod png;
mod raw;
mod resize;
mod rust_misc;
mod jxl;
mod avif_encode;
mod jxl_encode;
mod jxl_rs;
mod webp;

use common::{Job, Opts};

include!(concat!(env!("OUT_DIR"), "/versions.rs"));

const LIST: &[&str] = &[
    "zune-jpeg decode jpeg",
    "jpeg-decoder decode jpeg",
    "jpeg-encoder encode jpeg",
    "png decode png",
    "png encode png",
    "png encode png-default",
    "zune-png decode png",
    "mtpng encode png",
    "mtpng-z6 encode png",
    "fast_image_resize resize rgba",
    "pic-scale resize rgba",
    "image-webp decode webp",
    "image-webp encode webp",
    "image-webp encode webp-lossy",
    "rawler decode raw",
    "rawler-unpack decode raw",
    "rawloader decode raw",
    "jxl-oxide decode jxl",
    "jixel encode jxl",
    "jixel-fast encode jxl",
    "jixel encode jxl-lossless",
    "zune-jpegxl encode jxl-lossless",
    "rav1d-avif decode avif",
    "ravif encode avif",
    "gamut-avif encode avif",
    "heic decode heic",
    "heic-rs decode heic",
    "heif-oxide decode heic",
    "jxl-rs decode jxl",
    "tiff decode tiff",
    "gif decode gif",
    "qoi decode qoi",
    "qoi encode qoi",
    "psd decode psd",
    "image-rs decode jpeg",
    "image-rs decode png",
    "image-rs decode webp",
    "image-rs decode gif",
    "image-rs decode tiff",
    "image-rs decode bmp",
    "image-rs decode qoi",
    "image-rs encode jpeg",
    "image-rs encode png",
    "image-rs encode webp",
    "image-rs resize rgba",
    "best-rs thumb jpeg",
    "best-rs thumb png",
    "best-rs thumb webp",
];

fn fail(msg: &str) -> ! {
    eprintln!("refrs: {msg}");
    std::process::exit(2);
}

fn dispatch(lib: &str, op: &str, pos: &[String], o: &Opts) -> Result<Job, String> {
    match lib {
        "zune-jpeg" | "jpeg-decoder" | "jpeg-encoder" => jpeg::job(lib, op, pos, o),
        "png" | "zune-png" | "mtpng" | "mtpng-z6" => png::job(lib, op, pos, o),
        "fast_image_resize" | "pic-scale" => resize::job(lib, op, pos, o),
        "image-webp" => webp::job(lib, op, pos, o),
        "rawler" | "rawler-unpack" | "rawloader" => raw::job(lib, op, pos, o),
        "jxl-oxide" => jxl::job(lib, op, pos, o),
        "jixel" | "jixel-fast" | "zune-jpegxl" => jxl_encode::job(lib, op, pos, o),
        "rav1d-avif" => avif::job(lib, op, pos, o),
        "ravif" | "gamut-avif" => avif_encode::job(lib, op, pos, o),
        "heic" | "heic-rs" | "heif-oxide" => heic::job(lib, op, pos, o),
        "jxl-rs" => jxl_rs::job(lib, op, pos, o),
        "tiff" | "gif" | "qoi" | "psd" | "image-rs" => rust_misc::job(lib, op, pos, o),
        "best-rs" => best::job(op, pos, o),
        _ => Err(format!("unknown lib {lib}")),
    }
}

fn main() {
    let argv: Vec<String> = std::env::args().skip(1).collect();
    if argv.first().map(String::as_str) == Some("list") {
        for line in LIST {
            println!("{line}");
        }
        return;
    }
    if argv.len() < 2 {
        fail("usage: refrs list | refrs <lib> <op> <args> [flags]");
    }
    let (lib, op) = (argv[0].as_str(), argv[1].as_str());
    let (pos, opts) = match common::parse(&argv[2..]) {
        Ok(v) => v,
        Err(e) => fail(&e),
    };
    let job = match dispatch(lib, op, &pos, &opts) {
        Ok(j) => j,
        Err(e) => fail(&e),
    };
    let version = if lib == "best-rs" { env!("CARGO_PKG_VERSION") } else { lock_version(lib_crate(lib)) };
    let mut run = job.run;
    match bench::run(opts.budget_ms, &mut run) {
        Ok(m) => {
            if let Some(path) = &opts.dump {
                if let Err(e) = std::fs::write(path, &m.out.bytes) {
                    fail(&format!("dump: {e}"));
                }
            }
            let rep = bench::Report {
                lib,
                version,
                op,
                file: &job.file,
                threads: job.threads,
            };
            println!("{}", bench::json_line(&rep, &m));
        }
        Err(e) => fail(&e),
    }
}

/// Maps the name of a library in `LIST` to the crate whose version it reports.
fn lib_crate(lib: &str) -> &str {
    match lib {
        "image-rs" => "image",
        "best-rs" => "refrs",
        "rawler-unpack" => "rawler",
        "rav1d-avif" => "rav1d",
        "jxl-rs" => "jxl",
        "jixel-fast" => "jixel",
        "mtpng-z6" => "mtpng",
        other => other,
    }
}
