//! Camera RAW: rawler (sensor unpack and develop path) and rawloader (sensor unpack).
//!
//! `rawler-unpack` and `rawloader` decode emit the sensor CFA samples as
//! little-endian u16 (bytes_out = w*h*2), not RGBA, so their outputs are not
//! comparable to RGBA ops by pixel hash. `rawler` decode runs the develop
//! path (white balance, demosaic, gamma) and emits tight RGBA8.

use crate::bench::Out;
use crate::common::{self, Job, Opts};
use rawler::imgop::develop::RawDevelop;
use rawler::{RawImage, RawImageData};

pub fn job(lib: &str, op: &str, pos: &[String], _o: &Opts) -> Result<Job, String> {
    if op != "decode" {
        return Err(common::unsupported(lib, op));
    }
    let file = common::arg(pos, 0, "file")?.to_string();
    if lib == "rawler" || lib == "rawler-unpack" {
        let path = file.clone();
        let develop_path = lib == "rawler";
        return Ok(Job {
            file,
            threads: 1,
            run: Box::new(move || if develop_path { develop(&path) } else { rawler_unpack(&path) }),
        });
    }
    let data = common::read(&file)?;
    let run: Box<dyn FnMut() -> Result<Out, String>> = match lib {
        "rawloader" => Box::new(move || rawloader_unpack(&data)),
        _ => return Err(common::unsupported(lib, op)),
    };
    Ok(Job { file, threads: 1, run })
}

// rawler's RawSource is crate-private and only path-based entry points are
// public, so the rawler paths re-open the file each iteration (page-cached).
fn rawler_unpack(path: &str) -> Result<Out, String> {
    let img = rawler::decode_file(path).map_err(|e| format!("rawler: {e}"))?;
    sensor_bytes(&img)
}

fn develop(path: &str) -> Result<Out, String> {
    let img = rawler::decode_file(path).map_err(|e| format!("rawler: {e}"))?;
    let inter = RawDevelop::default()
        .develop_intermediate(&img)
        .map_err(|e| format!("rawler develop: {e}"))?;
    let dynimg = inter.to_dynamic_image().ok_or("rawler develop: no image")?;
    let rgba = dynimg.to_rgba8();
    let (w, h) = rgba.dimensions();
    Ok(Out { w, h, bytes: rgba.into_raw() })
}

fn sensor_bytes(img: &RawImage) -> Result<Out, String> {
    let (w, h) = (img.width as u32, img.height as u32);
    match &img.data {
        RawImageData::Integer(v) => {
            let mut bytes = Vec::with_capacity(v.len() * 2);
            for s in v {
                bytes.extend_from_slice(&s.to_le_bytes());
            }
            Ok(Out { w, h, bytes })
        }
        RawImageData::Float(_) => Err("floating-point RAW data not supported".into()),
    }
}

fn rawloader_unpack(data: &[u8]) -> Result<Out, String> {
    let mut cursor = std::io::Cursor::new(data);
    let img = rawloader::decode(&mut cursor).map_err(|e| format!("rawloader: {e}"))?;
    let (w, h) = (img.width as u32, img.height as u32);
    match &img.data {
        rawloader::RawImageData::Integer(v) => {
            let mut bytes = Vec::with_capacity(v.len() * 2);
            for s in v {
                bytes.extend_from_slice(&s.to_le_bytes());
            }
            Ok(Out { w, h, bytes })
        }
        rawloader::RawImageData::Float(_) => Err("floating-point RAW data not supported".into()),
    }
}
