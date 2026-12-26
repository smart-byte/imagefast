//! WebP: image-webp decode, lossless and lossy encode.

use crate::bench::Out;
use crate::common::{self, Job, Opts};
use image_webp::{ColorType, EncoderParams, WebPDecoder, WebPEncoder};
use std::io::Cursor;

pub fn job(lib: &str, op: &str, pos: &[String], o: &Opts) -> Result<Job, String> {
    match op {
        "decode" => {
            let file = common::arg(pos, 0, "file")?.to_string();
            let data = common::read(&file)?;
            Ok(Job { file, threads: 1, run: Box::new(move || decode(&data)) })
        }
        "encode" => {
            let fmt = common::arg(pos, 0, "format")?;
            let lossy = match fmt {
                "webp" => false,
                "webp-lossy" => true,
                _ => return Err(common::unsupported(lib, fmt)),
            };
            let input = common::arg(pos, 1, "in.rgba")?.to_string();
            let w = common::num(pos, 2, "w")?;
            let h = common::num(pos, 3, "h")?;
            let rgba = common::rgba_input(&input, w, h)?;
            let q = o.quality.unwrap_or(80);
            Ok(Job {
                file: input,
                threads: 1,
                run: Box::new(move || encode(&rgba, w, h, lossy, q)),
            })
        }
        _ => Err(common::unsupported(lib, op)),
    }
}

pub(crate) fn decode(data: &[u8]) -> Result<Out, String> {
    let mut dec = WebPDecoder::new(Cursor::new(data)).map_err(|e| format!("image-webp: {e}"))?;
    let (w, h) = dec.dimensions();
    let size = dec.output_buffer_size().ok_or("image-webp: no buffer size")?;
    let mut buf = vec![0u8; size];
    dec.read_image(&mut buf).map_err(|e| format!("image-webp: {e}"))?;
    let channels = if dec.has_alpha() { 4 } else { 3 };
    let rgba = common::to_rgba(&buf, channels, w, h)?;
    Ok(Out { w, h, bytes: rgba })
}

pub(crate) fn encode(rgba: &[u8], w: u32, h: u32, lossy: bool, q: u8) -> Result<Out, String> {
    let mut out = Vec::new();
    let mut enc = WebPEncoder::new(&mut out);
    if lossy {
        let mut params = EncoderParams::default();
        params.use_lossy = true;
        params.lossy_quality = q;
        enc.set_params(params);
    }
    enc.encode(rgba, w, h, ColorType::Rgba8).map_err(|e| format!("image-webp: {e}"))?;
    Ok(Out { w, h, bytes: out })
}
