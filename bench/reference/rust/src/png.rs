//! PNG: image-rs `png` decode/encode, zune-png decode, mtpng multi-threaded encode at its fast and its default level.

use crate::bench::Out;
use crate::common::{self, Job, Opts};
use std::io::Cursor;
use zune_core::options::DecoderOptions;
use zune_core::result::DecodingResult;

pub fn job(lib: &str, op: &str, pos: &[String], o: &Opts) -> Result<Job, String> {
    match (lib, op) {
        ("png", "decode") | ("zune-png", "decode") => {
            let file = common::arg(pos, 0, "file")?.to_string();
            let data = common::read(&file)?;
            let zune = lib == "zune-png";
            Ok(Job {
                file,
                threads: 1,
                run: Box::new(move || if zune { decode_zune(&data) } else { decode_png(&data) }),
            })
        }
        ("png" | "mtpng" | "mtpng-z6", "encode") => {
            let fmt = common::arg(pos, 0, "format")?;
            let level = match (lib, fmt) {
                (_, "png") => png::Compression::Fastest,
                ("png", "png-default") => png::Compression::Balanced,
                _ => return Err(common::unsupported(lib, fmt)),
            };
            let input = common::arg(pos, 1, "in.rgba")?.to_string();
            let w = common::num(pos, 2, "w")?;
            let h = common::num(pos, 3, "h")?;
            let rgba = common::rgba_input(&input, w, h)?;
            if lib == "png" {
                return Ok(Job {
                    file: input,
                    threads: 1,
                    run: Box::new(move || encode_png(&rgba, w, h, level)),
                });
            }
            let pool = common::pool(o.threads)?;
            let threads = common::effective_threads(o.threads, &pool);
            // Its default is level 6 of zlib.
            let level = if lib == "mtpng" { mtpng::CompressionLevel::Fast } else { mtpng::CompressionLevel::Default };
            Ok(Job {
                file: input,
                threads,
                run: Box::new(move || encode_mtpng(&pool, &rgba, w, h, level)),
            })
        }
        _ => Err(common::unsupported(lib, op)),
    }
}

pub(crate) fn decode_png(data: &[u8]) -> Result<Out, String> {
    let mut dec = png::Decoder::new(Cursor::new(data));
    // Palette and low-bit grayscale expand to 8-bit; tRNS becomes alpha; 16-bit reduces to 8.
    dec.set_transformations(png::Transformations::normalize_to_color8());
    let mut reader = dec.read_info().map_err(|e| format!("png: {e}"))?;
    let mut buf = vec![0u8; reader.output_buffer_size().ok_or("png: no output size")?];
    let info = reader.next_frame(&mut buf).map_err(|e| format!("png: {e}"))?;
    let channels = match reader.output_color_type().0 {
        png::ColorType::Grayscale => 1,
        png::ColorType::GrayscaleAlpha => 2,
        png::ColorType::Rgb => 3,
        png::ColorType::Rgba => 4,
        png::ColorType::Indexed => return Err("png: indexed output".into()),
    };
    let (w, h) = (info.width, info.height);
    let rgba = common::to_rgba(&buf[..info.buffer_size()], channels, w, h)?;
    Ok(Out { w, h, bytes: rgba })
}

pub(crate) fn decode_zune(data: &[u8]) -> Result<Out, String> {
    let mut dec = zune_png::PngDecoder::new_with_options(zune_core::bytestream::ZCursor::new(data), DecoderOptions::new_fast());
    dec.decode_headers().map_err(|e| format!("zune-png: {e:?}"))?;
    let (w, h) = dec.dimensions().ok_or("zune-png: no dimensions")?;
    let cs = dec.colorspace().ok_or("zune-png: no colorspace")?;
    let channels = cs.num_components();
    let bytes: Vec<u8> = match dec.decode().map_err(|e| format!("zune-png: {e:?}"))? {
        DecodingResult::U8(v) => v,
        DecodingResult::U16(v) => v.iter().map(|x| (x >> 8) as u8).collect(),
        _ => return Err("zune-png: unsupported sample type".into()),
    };
    let rgba = common::to_rgba(&bytes, channels, w as u32, h as u32)?;
    Ok(Out { w: w as u32, h: h as u32, bytes: rgba })
}

pub(crate) fn png_fastest() -> png::Compression {
    png::Compression::Fastest
}

pub(crate) fn encode_png(rgba: &[u8], w: u32, h: u32, level: png::Compression) -> Result<Out, String> {
    let mut out = Vec::new();
    let mut enc = png::Encoder::new(&mut out, w, h);
    enc.set_color(png::ColorType::Rgba);
    enc.set_depth(png::BitDepth::Eight);
    enc.set_compression(level);
    let mut wr = enc.write_header().map_err(|e| format!("png: {e}"))?;
    wr.write_image_data(rgba).map_err(|e| format!("png: {e}"))?;
    wr.finish().map_err(|e| format!("png: {e}"))?;
    Ok(Out { w, h, bytes: out })
}

fn encode_mtpng(
    pool: &rayon::ThreadPool,
    rgba: &[u8],
    w: u32,
    h: u32,
    level: mtpng::CompressionLevel,
) -> Result<Out, String> {
    let mut opts = mtpng::encoder::Options::new();
    opts.set_thread_pool(pool).map_err(|e| format!("mtpng: {e}"))?;
    opts.set_compression_level(level)
        .map_err(|e| format!("mtpng: {e}"))?;
    let mut header = mtpng::Header::new();
    header.set_size(w, h).map_err(|e| format!("mtpng: {e}"))?;
    header
        .set_color(mtpng::ColorType::TruecolorAlpha, 8)
        .map_err(|e| format!("mtpng: {e}"))?;
    let mut out = Vec::new();
    let mut enc = mtpng::encoder::Encoder::new(&mut out, &opts);
    enc.write_header(&header).map_err(|e| format!("mtpng: {e}"))?;
    enc.write_image_rows(rgba).map_err(|e| format!("mtpng: {e}"))?;
    enc.finish().map_err(|e| format!("mtpng: {e}"))?;
    Ok(Out { w, h, bytes: out })
}
