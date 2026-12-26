//! JPEG XL decode with jxl-oxide (pure Rust, rayon threads when enabled).

use crate::bench::Out;
use crate::common::{self, Job, Opts};
use std::io::Cursor;

pub fn job(lib: &str, op: &str, pos: &[String], o: &Opts) -> Result<Job, String> {
    if lib != "jxl-oxide" || op != "decode" {
        return Err(common::unsupported(lib, op));
    }
    let file = common::arg(pos, 0, "file")?.to_string();
    let data = common::read(&file)?;
    let pool = common::pool(o.threads)?;
    let threads = common::effective_threads(o.threads, &pool);
    Ok(Job {
        file,
        threads,
        run: Box::new(move || pool.install(|| decode(&data))),
    })
}

fn decode(data: &[u8]) -> Result<Out, String> {
    let image = jxl_oxide::JxlImage::read_with_defaults(Cursor::new(data))
        .map_err(|e| format!("jxl-oxide: {e}"))?;
    let render = image.render_frame(0).map_err(|e| format!("jxl-oxide: {e}"))?;
    let fb = render.image_all_channels();
    let (w, h) = (fb.width(), fb.height());
    let ch = fb.channels();
    let plane = w * h;
    let buf = fb.buf();
    let to_u8 = |v: f32| (v.clamp(0.0, 1.0) * 255.0 + 0.5) as u8;
    let mut rgba = vec![255u8; plane * 4];
    for i in 0..plane {
        for c in 0..ch.min(4) {
            rgba[i * 4 + c] = to_u8(buf[i * ch + c]);
        }
        if ch == 1 || ch == 2 {
            rgba[i * 4 + 1] = rgba[i * 4];
            rgba[i * 4 + 2] = rgba[i * 4];
        }
    }
    Ok(Out { w: w as u32, h: h as u32, bytes: rgba })
}
