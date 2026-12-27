//! JPEG XL encode with `jixel` (lossy after libjxl-tiny, lossless after fjxl) and `zune-jpegxl` (lossless, after fjxl).

use crate::bench::Out;
use crate::common::{self, Job, Opts, Picture};
use zune_core::{bit_depth::BitDepth, colorspace::ColorSpace, options::EncoderOptions};

pub fn job(lib: &str, op: &str, pos: &[String], o: &Opts) -> Result<Job, String> {
    let (format, file, picture) = common::encode_input(pos)?;
    let encode: fn(&Picture, u8, usize) -> Result<Vec<u8>, String> = match (lib, op, format.as_str()) {
        ("jixel", "encode", "jxl") => |p, q, t| jixel_lossy(p, q, t, jixel::Speed::UltraFast),
        ("jixel-fast", "encode", "jxl") => |p, q, t| jixel_lossy(p, q, t, jixel::Speed::Fast),
        ("jixel", "encode", "jxl-lossless") => jixel_lossless,
        ("zune-jpegxl", "encode", "jxl-lossless") => zune,
        _ => return Err(common::unsupported(lib, &format)),
    };
    let (quality, threads) = (o.quality.unwrap_or(90), common::all_or(o.threads));
    Ok(Job {
        file,
        threads,
        run: Box::new(move || Ok(Out { w: picture.w, h: picture.h, bytes: encode(&picture, quality, threads)? })),
    })
}

fn jixel_lossy(p: &Picture, quality: u8, threads: usize, speed: jixel::Speed) -> Result<Vec<u8>, String> {
    let config = jixel::EncodeConfig::default().with_quality(f32::from(quality)).with_speed(speed).with_num_threads(threads);
    let encode = if p.alpha { jixel::encode_image_with_alpha } else { jixel::encode_image };
    encode(&p.samples, p.w as usize, p.h as usize, &config).map_err(|e| format!("jixel: {e:?}"))
}

fn jixel_lossless(p: &Picture, _quality: u8, threads: usize) -> Result<Vec<u8>, String> {
    let meta = jixel::FlMeta::srgb().with_num_threads(threads);
    jixel::encode_fast_lossless(&p.samples, p.w as usize, p.h as usize, jixel::ColorSpace::Rgb, p.alpha, &meta)
        .map_err(|e| format!("jixel: {e:?}"))
}

fn zune(p: &Picture, _quality: u8, threads: usize) -> Result<Vec<u8>, String> {
    let space = if p.alpha { ColorSpace::RGBA } else { ColorSpace::RGB };
    let options = EncoderOptions::new(p.w as usize, p.h as usize, space, BitDepth::Eight).set_num_threads(threads.min(255) as u8);
    let mut out = Vec::new();
    zune_jpegxl::JxlSimpleEncoder::new(&p.samples, options).encode(&mut out).map_err(|e| format!("zune-jpegxl: {e:?}"))?;
    Ok(out)
}
