//! HEIC decode with three HEVC decoders in Rust: `heic` (its own, not VideoToolbox; AGPL-3.0 or commercial, so for
//! measuring only), `heic-rs` and `heif-oxide`.

use crate::bench::Out;
use crate::common::{self, Job, Opts};

pub fn job(lib: &str, op: &str, pos: &[String], o: &Opts) -> Result<Job, String> {
    let decode: fn(&[u8], usize) -> Result<Out, String> = match (lib, op) {
        ("heic", "decode") => decode_heic,
        ("heic-rs", "decode") => decode_heic_rs,
        ("heif-oxide", "decode") => decode_heif_oxide,
        _ => return Err(common::unsupported(lib, op)),
    };
    let file = common::arg(pos, 0, "file")?.to_string();
    let data = common::read(&file)?;
    let threads = o.threads;
    Ok(Job { file, threads: common::all_or(threads), run: Box::new(move || decode(&data, threads)) })
}

fn decode_heic_rs(data: &[u8], threads: usize) -> Result<Out, String> {
    let options = heic_rs::DecodeOptions {
        layout: heic_rs::PixelLayout::Rgba8,
        threads: Some(common::all_or(threads)),
        ..Default::default()
    };
    let image = heic_rs::decode(data, &options).map_err(|e| format!("heic-rs: {e}"))?;
    Ok(Out { w: image.width, h: image.height, bytes: image.data })
}

fn decode_heif_oxide(data: &[u8], threads: usize) -> Result<Out, String> {
    if threads != 0 {
        return Err("heif-oxide cannot be kept from using every core".into());
    }
    let image = heif_oxide::decode_bytes(data).map_err(|e| format!("heif-oxide: {e}"))?;
    Ok(Out { w: image.width, h: image.height, bytes: image.to_rgba8() })
}

fn decode_heic(data: &[u8], threads: usize) -> Result<Out, String> {
    let cfg = heic::DecoderConfig::new().with_backends(&[heic::Backend::Rust]);
    let out = cfg
        .decode_request(data)
        .with_output_layout(heic::PixelLayout::Rgba8)
        .with_max_threads(threads)
        .decode()
        .map_err(|e| format!("heic: {e:?}"))?;
    Ok(Out { w: out.width, h: out.height, bytes: out.data })
}
