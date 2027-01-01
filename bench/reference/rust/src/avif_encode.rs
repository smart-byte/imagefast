//! AVIF encode with `ravif` (rav1e) and `gamut-avif`, both at their fastest setting.

use crate::bench::Out;
use crate::common::{self, Job, Opts, Picture};
use gamut_core::{Dimensions, EncodeImage, ImageRef, Rgb8, Rgba8};
use std::num::NonZeroUsize;

pub fn job(lib: &str, op: &str, pos: &[String], o: &Opts) -> Result<Job, String> {
    let encode: fn(&Picture, u8, usize) -> Result<Vec<u8>, String> = match (lib, op) {
        ("ravif", "encode") => encode_ravif,
        ("gamut-avif", "encode") => encode_gamut,
        _ => return Err(common::unsupported(lib, op)),
    };
    let (format, file, picture) = common::encode_input(pos)?;
    if format != "avif" {
        return Err(common::unsupported(lib, &format));
    }
    let (quality, threads) = (o.quality.unwrap_or(60), common::all_or(o.threads));
    Ok(Job {
        file,
        threads,
        run: Box::new(move || Ok(Out { w: picture.w, h: picture.h, bytes: encode(&picture, quality, threads)? })),
    })
}

fn encode_ravif(p: &Picture, quality: u8, threads: usize) -> Result<Vec<u8>, String> {
    let encoder = ravif::Encoder::new()
        .with_quality(f32::from(quality))
        .with_alpha_quality(f32::from(quality))
        .with_speed(10)
        .with_bit_depth(ravif::BitDepth::Eight)
        .with_num_threads(Some(threads));
    let (w, h) = (p.w as usize, p.h as usize);
    let made = if p.alpha {
        let pixels: Vec<_> = p.samples.chunks_exact(4).map(|p| ravif::RGBA8::new(p[0], p[1], p[2], p[3])).collect();
        encoder.encode_rgba(ravif::Img::new(&pixels, w, h))
    } else {
        let pixels: Vec<_> = p.samples.chunks_exact(3).map(|p| ravif::RGB8::new(p[0], p[1], p[2])).collect();
        encoder.encode_rgb(ravif::Img::new(&pixels, w, h))
    };
    Ok(made.map_err(|e| format!("ravif: {e}"))?.avif_file)
}

fn encode_gamut(p: &Picture, quality: u8, threads: usize) -> Result<Vec<u8>, String> {
    let size = Dimensions::new(p.w, p.h).map_err(|e| format!("gamut: {e}"))?;
    let encoder = gamut_avif::AvifEncoder::lossy(quality)
        .with_effort(gamut_avif::Effort::Fastest)
        .with_auto_tiling(true)
        .with_threads(NonZeroUsize::new(threads).unwrap_or(NonZeroUsize::MIN));
    let made = if p.alpha {
        ImageRef::<Rgba8>::new(&p.samples, size).and_then(|i| encoder.encode_to_vec(i))
    } else {
        ImageRef::<Rgb8>::new(&p.samples, size).and_then(|i| encoder.encode_to_vec(i))
    };
    made.map_err(|e| format!("gamut: {e}"))
}
