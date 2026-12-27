//! JPEG: zune-jpeg and jpeg-decoder decode, jpeg-encoder encode.

use crate::bench::Out;
use crate::common::{self, Job, Opts};
use std::io::Cursor;
use zune_core::colorspace::ColorSpace;
use zune_core::options::DecoderOptions;

pub fn job(lib: &str, op: &str, pos: &[String], o: &Opts) -> Result<Job, String> {
    match (lib, op) {
        ("zune-jpeg", "decode") => {
            let file = common::arg(pos, 0, "file")?.to_string();
            let data = common::read(&file)?;
            // zune-jpeg has no reduced-size decode, so --want is ignored.
            Ok(Job {
                file,
                threads: 1,
                run: Box::new(move || decode_zune(&data)),
            })
        }
        ("jpeg-decoder", "decode") => {
            let file = common::arg(pos, 0, "file")?.to_string();
            let data = common::read(&file)?;
            let want = o.want;
            let pool = common::pool(o.threads)?;
            let threads = common::effective_threads(o.threads, &pool);
            Ok(Job {
                file,
                threads,
                run: Box::new(move || pool.install(|| decode_jpeg_decoder(&data, want))),
            })
        }
        ("jpeg-encoder", "encode") => {
            let fmt = common::arg(pos, 0, "format")?;
            if fmt != "jpeg" {
                return Err(common::unsupported(lib, fmt));
            }
            let input = common::arg(pos, 1, "in.rgba")?.to_string();
            let w = common::num(pos, 2, "w")?;
            let h = common::num(pos, 3, "h")?;
            let rgba = common::rgba_input(&input, w, h)?;
            let q = o.quality.unwrap_or(90);
            Ok(Job {
                file: input,
                threads: 1,
                run: Box::new(move || encode(&rgba, w, h, q)),
            })
        }
        _ => Err(common::unsupported(lib, op)),
    }
}

pub(crate) fn decode_zune(data: &[u8]) -> Result<Out, String> {
    let opts = DecoderOptions::new_fast().jpeg_set_out_colorspace(ColorSpace::RGBA);
    let mut dec = zune_jpeg::JpegDecoder::new_with_options(zune_core::bytestream::ZCursor::new(data), opts);
    let px = dec.decode().map_err(|e| format!("zune-jpeg: {e:?}"))?;
    let info = dec.info().ok_or("zune-jpeg: no info")?;
    Ok(Out { w: info.width as u32, h: info.height as u32, bytes: px })
}

fn decode_jpeg_decoder(data: &[u8], want: Option<u32>) -> Result<Out, String> {
    let mut dec = jpeg_decoder::Decoder::new(Cursor::new(data));
    dec.read_info().map_err(|e| format!("jpeg-decoder: {e}"))?;
    let info = dec.info().ok_or("jpeg-decoder: no info")?;
    if let Some(n) = want {
        // Keep the longest edge at or above n; the decoder picks the largest DCT scale that fits.
        let (w, h) = (info.width as f64, info.height as f64);
        let longest = w.max(h);
        if (n as f64) < longest {
            let r = n as f64 / longest;
            let rw = (w * r).ceil() as u16;
            let rh = (h * r).ceil() as u16;
            dec.scale(rw.max(1), rh.max(1)).map_err(|e| format!("jpeg-decoder scale: {e}"))?;
        }
    }
    let pixels = dec.decode().map_err(|e| format!("jpeg-decoder: {e}"))?;
    let info = dec.info().ok_or("jpeg-decoder: no info")?;
    let channels = match info.pixel_format {
        jpeg_decoder::PixelFormat::L8 => 1,
        jpeg_decoder::PixelFormat::RGB24 => 3,
        jpeg_decoder::PixelFormat::CMYK32 => return Err("CMYK JPEG not handled by refrs".into()),
        jpeg_decoder::PixelFormat::L16 => return Err("16-bit JPEG not supported".into()),
    };
    let rgba = common::to_rgba(&pixels, channels, info.width as u32, info.height as u32)?;
    Ok(Out { w: info.width as u32, h: info.height as u32, bytes: rgba })
}

pub(crate) fn encode(rgba: &[u8], w: u32, h: u32, q: u8) -> Result<Out, String> {
    let mut out = Vec::new();
    let enc = jpeg_encoder::Encoder::new(&mut out, q);
    enc.encode(rgba, w as u16, h as u16, jpeg_encoder::ColorType::Rgba)
        .map_err(|e| format!("jpeg-encoder: {e}"))?;
    Ok(Out { w, h, bytes: out })
}
