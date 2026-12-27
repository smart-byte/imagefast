//! Remaining Rust decoders (tiff, gif, qoi, psd) and the `image` crate end to end.

use crate::bench::Out;
use crate::common::{self, Job, Opts};
use image::{ExtendedColorType, ImageEncoder, ImageFormat};
use std::io::Cursor;

pub fn job(lib: &str, op: &str, pos: &[String], o: &Opts) -> Result<Job, String> {
    match (lib, op) {
        ("tiff", "decode") | ("gif", "decode") | ("qoi", "decode") | ("psd", "decode") => {
            let file = common::arg(pos, 0, "file")?.to_string();
            let data = common::read(&file)?;
            let run: Box<dyn FnMut() -> Result<Out, String>> = match lib {
                "tiff" => Box::new(move || decode_tiff(&data)),
                "gif" => Box::new(move || decode_gif(&data)),
                "qoi" => Box::new(move || decode_qoi(&data)),
                _ => Box::new(move || decode_psd(&data)),
            };
            Ok(Job { file, threads: 1, run })
        }
        ("qoi", "encode") => {
            let fmt = common::arg(pos, 0, "format")?;
            if fmt != "qoi" {
                return Err(common::unsupported(lib, fmt));
            }
            let input = common::arg(pos, 1, "in.rgba")?.to_string();
            let w = common::num(pos, 2, "w")?;
            let h = common::num(pos, 3, "h")?;
            let rgba = common::rgba_input(&input, w, h)?;
            Ok(Job {
                file: input,
                threads: 1,
                run: Box::new(move || {
                    let bytes = qoi::encode_to_vec(&rgba, w, h).map_err(|e| format!("qoi: {e}"))?;
                    Ok(Out { w, h, bytes })
                }),
            })
        }
        ("image-rs", _) => image_rs(op, pos, o),
        _ => Err(common::unsupported(lib, op)),
    }
}

fn decode_tiff(data: &[u8]) -> Result<Out, String> {
    let mut dec = tiff::decoder::Decoder::new(Cursor::new(data)).map_err(|e| format!("tiff: {e}"))?;
    let (w, h) = dec.dimensions().map_err(|e| format!("tiff: {e}"))?;
    let channels = match dec.colortype().map_err(|e| format!("tiff: {e}"))? {
        tiff::ColorType::Gray(_) => 1,
        tiff::ColorType::GrayA(_) => 2,
        tiff::ColorType::RGB(_) => 3,
        tiff::ColorType::RGBA(_) => 4,
        other => return Err(format!("tiff: unsupported color type {other:?}")),
    };
    let bytes: Vec<u8> = match dec.read_image().map_err(|e| format!("tiff: {e}"))? {
        tiff::decoder::DecodingResult::U8(v) => v,
        tiff::decoder::DecodingResult::U16(v) => v.iter().map(|x| (x >> 8) as u8).collect(),
        _ => return Err("tiff: unsupported sample type".into()),
    };
    let rgba = common::to_rgba(&bytes, channels, w, h)?;
    Ok(Out { w, h, bytes: rgba })
}

fn decode_gif(data: &[u8]) -> Result<Out, String> {
    let mut opts = gif::DecodeOptions::new();
    opts.set_color_output(gif::ColorOutput::RGBA);
    let mut dec = opts.read_info(Cursor::new(data)).map_err(|e| format!("gif: {e}"))?;
    let frame = dec
        .read_next_frame()
        .map_err(|e| format!("gif: {e}"))?
        .ok_or("gif: no frame")?;
    Ok(Out {
        w: frame.width as u32,
        h: frame.height as u32,
        bytes: frame.buffer.to_vec(),
    })
}

fn decode_qoi(data: &[u8]) -> Result<Out, String> {
    let (hdr, px) = qoi::decode_to_vec(data).map_err(|e| format!("qoi: {e}"))?;
    let channels = hdr.channels.as_u8() as usize;
    let rgba = common::to_rgba(&px, channels, hdr.width, hdr.height)?;
    Ok(Out { w: hdr.width, h: hdr.height, bytes: rgba })
}

fn decode_psd(data: &[u8]) -> Result<Out, String> {
    let psd = psd::Psd::from_bytes(data).map_err(|e| format!("psd: {e:?}"))?;
    let (w, h) = (psd.width(), psd.height());
    Ok(Out { w, h, bytes: psd.rgba() })
}

fn image_rs(op: &str, pos: &[String], o: &Opts) -> Result<Job, String> {
    match op {
        "decode" => {
            let file = common::arg(pos, 0, "file")?.to_string();
            let data = common::read(&file)?;
            let fmt = format_of(&file)?;
            Ok(Job {
                file,
                threads: 1,
                run: Box::new(move || {
                    let img = image::load_from_memory_with_format(&data, fmt)
                        .map_err(|e| format!("image: {e}"))?
                        .to_rgba8();
                    let (w, h) = img.dimensions();
                    Ok(Out { w, h, bytes: img.into_raw() })
                }),
            })
        }
        "encode" => {
            let fmt = common::arg(pos, 0, "format")?.to_string();
            let input = common::arg(pos, 1, "in.rgba")?.to_string();
            let w = common::num(pos, 2, "w")?;
            let h = common::num(pos, 3, "h")?;
            let rgba = common::rgba_input(&input, w, h)?;
            let q = o.quality.unwrap_or(85);
            let run: Box<dyn FnMut() -> Result<Out, String>> = match fmt.as_str() {
                "jpeg" => Box::new(move || {
                    // The JPEG encoder takes no alpha, so RGB is packed inside the timed work.
                    let rgb: Vec<u8> = rgba.chunks_exact(4).flat_map(|p| [p[0], p[1], p[2]]).collect();
                    let mut out = Vec::new();
                    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, q)
                        .write_image(&rgb, w, h, ExtendedColorType::Rgb8)
                        .map_err(|e| format!("image: {e}"))?;
                    Ok(Out { w, h, bytes: out })
                }),
                "png" => Box::new(move || {
                    let mut out = Vec::new();
                    image::codecs::png::PngEncoder::new_with_quality(
                        &mut out,
                        image::codecs::png::CompressionType::Fast,
                        image::codecs::png::FilterType::NoFilter,
                    )
                    .write_image(&rgba, w, h, ExtendedColorType::Rgba8)
                    .map_err(|e| format!("image: {e}"))?;
                    Ok(Out { w, h, bytes: out })
                }),
                "webp" => Box::new(move || {
                    let mut out = Vec::new();
                    image::codecs::webp::WebPEncoder::new_lossless(&mut out)
                        .write_image(&rgba, w, h, ExtendedColorType::Rgba8)
                        .map_err(|e| format!("image: {e}"))?;
                    Ok(Out { w, h, bytes: out })
                }),
                _ => return Err(common::unsupported("image-rs", &fmt)),
            };
            Ok(Job { file: input, threads: 1, run })
        }
        "resize" => {
            let input = common::arg(pos, 0, "in.rgba")?.to_string();
            let w = common::num(pos, 1, "w")?;
            let h = common::num(pos, 2, "h")?;
            let tw = common::num(pos, 3, "tw")?;
            let th = common::num(pos, 4, "th")?;
            let rgba = common::rgba_input(&input, w, h)?;
            let filter = match o.filter.as_str() {
                "box" => return Err("image crate has no box filter".into()),
                "bilinear" => image::imageops::FilterType::Triangle,
                "bicubic" => image::imageops::FilterType::CatmullRom,
                "lanczos3" => image::imageops::FilterType::Lanczos3,
                f => return Err(format!("unknown filter {f}")),
            };
            let src = image::RgbaImage::from_raw(w, h, rgba).ok_or("image: bad buffer")?;
            Ok(Job {
                file: input,
                threads: 1,
                run: Box::new(move || {
                    let out = image::imageops::resize(&src, tw, th, filter);
                    Ok(Out { w: tw, h: th, bytes: out.into_raw() })
                }),
            })
        }
        _ => Err(common::unsupported("image-rs", op)),
    }
}

fn format_of(file: &str) -> Result<ImageFormat, String> {
    let ext = file.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    ImageFormat::from_extension(ext).ok_or(format!("image: unknown extension for {file}"))
}
