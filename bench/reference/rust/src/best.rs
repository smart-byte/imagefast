//! `best-rs thumb`: a thumbnail made in Rust alone. zune-jpeg, png or image-webp decodes, fast_image_resize (premultiplied
//! Lanczos3) resizes, then jpeg-encoder, image-webp (lossy) or png (fastest) encodes.

use crate::bench::Out;
use crate::common::{self, Job, Opts};
use crate::{jpeg, png, webp};
use fast_image_resize as fir;

pub fn job(op: &str, pos: &[String], o: &Opts) -> Result<Job, String> {
    if op != "thumb" {
        return Err(format!("best-rs does not implement op {op}"));
    }
    let file = common::arg(pos, 0, "file")?.to_string();
    let target = common::num(pos, 1, "width")?;
    let data = common::read(&file)?;
    let to = o.to.clone().unwrap_or_else(|| "jpeg".into());
    let q = o.quality.unwrap_or(85);
    let pool = common::pool(o.threads)?;
    let threads = common::effective_threads(o.threads, &pool);
    let mut resizer = fir::Resizer::new();
    Ok(Job {
        file,
        threads,
        run: Box::new(move || {
            pool.install(|| thumb(&mut resizer, &data, target, &to, q))
        }),
    })
}

fn thumb(
    resizer: &mut fir::Resizer,
    data: &[u8],
    target: u32,
    to: &str,
    q: u8,
) -> Result<Out, String> {
    let decoded = decode_any(data, target)?;
    let (w, h) = (decoded.w, decoded.h);
    let (tw, th) = if target >= w {
        (w, h)
    } else {
        let th = ((h as u64 * target as u64 + w as u64 / 2) / w as u64).max(1) as u32;
        (target, th)
    };
    let mut src = decoded.bytes;
    let rgba = if (tw, th) == (w, h) {
        src
    } else {
        let mut dst = fir::images::Image::new(tw, th, fir::PixelType::U8x4);
        let src_img = fir::images::Image::from_slice_u8(w, h, &mut src, fir::PixelType::U8x4)
            .map_err(|e| format!("fir: {e}"))?;
        let opts = fir::ResizeOptions::new()
            .resize_alg(fir::ResizeAlg::Convolution(fir::FilterType::Lanczos3))
            .use_alpha(true);
        resizer
            .resize(&src_img, &mut dst, &opts)
            .map_err(|e| format!("fir: {e}"))?;
        dst.into_vec()
    };
    match to {
        "jpeg" => jpeg::encode(&rgba, tw, th, q),
        "webp" => webp::encode(&rgba, tw, th, true, q),
        "png" => png::encode_png(&rgba, tw, th, png::png_fastest()),
        other => Err(format!("unknown --to {other}")),
    }
}

fn decode_any(data: &[u8], width: u32) -> Result<Out, String> {
    if data.starts_with(&[0xFF, 0xD8]) {
        jpeg::decode_zune(data, |w, _| w >= width)
    } else if data.starts_with(&[0x89, b'P', b'N', b'G']) {
        png::decode_png(data)
    } else if data.len() > 12 && &data[0..4] == b"RIFF" && &data[8..12] == b"WEBP" {
        webp::decode(data)
    } else {
        Err("unsupported input format".into())
    }
}
