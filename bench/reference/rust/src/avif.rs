//! AVIF still decode: avif-parse for the HEIF/ISOBMFF container, rav1d (a Rust
//! port of dav1d with its assembler code) for the AV1 bitstream, then a BT.601
//! limited-range YUV to RGBA conversion with nearest-neighbour chroma.
//! The alpha auxiliary item is not decoded (alpha is written as 255).

use crate::bench::Out;
use crate::common::{self, Job, Opts};
use rav1d::src::lib::{
    dav1d_close, dav1d_data_create, dav1d_default_settings, dav1d_get_picture, dav1d_open,
    dav1d_picture_unref, dav1d_send_data,
};
use std::mem::MaybeUninit;
use std::ptr::NonNull;

const PIXEL_I400: i32 = 0;
const PIXEL_I420: i32 = 1;
const PIXEL_I422: i32 = 2;
const PIXEL_I444: i32 = 3;

pub fn job(lib: &str, op: &str, pos: &[String], o: &Opts) -> Result<Job, String> {
    if lib != "rav1d-avif" || op != "decode" {
        return Err(common::unsupported(lib, op));
    }
    let file = common::arg(pos, 0, "file")?.to_string();
    let data = common::read(&file)?;
    let obu = {
        let mut cur = std::io::Cursor::new(&data);
        let parsed = avif_parse::read_avif(&mut cur).map_err(|e| format!("avif-parse: {e:?}"))?;
        parsed.primary_item.to_vec()
    };
    let threads = o.threads as i32;
    let effective = if o.threads == 0 {
        std::thread::available_parallelism().map(|n| n.get()).unwrap_or(1)
    } else {
        o.threads
    };
    Ok(Job {
        file,
        threads: effective,
        run: Box::new(move || decode(&obu, threads)),
    })
}

fn decode(obu: &[u8], threads: i32) -> Result<Out, String> {
    unsafe {
        let mut settings = MaybeUninit::uninit();
        dav1d_default_settings(NonNull::new(settings.as_mut_ptr()).ok_or("settings")?);
        let mut settings = settings.assume_init();
        settings.n_threads = threads;
        settings.max_frame_delay = 1;
        settings.apply_grain = 1;

        let mut ctx = None;
        let rc = dav1d_open(NonNull::new(&mut ctx), NonNull::new(&mut settings));
        if rc.0 < 0 {
            return Err(format!("rav1d open failed: {}", rc.0));
        }
        let mut data = std::mem::zeroed();
        let ptr = dav1d_data_create(NonNull::new(&mut data), obu.len());
        if ptr.is_null() {
            dav1d_close(NonNull::new(&mut ctx));
            return Err("rav1d data alloc failed".into());
        }
        std::ptr::copy_nonoverlapping(obu.as_ptr(), ptr, obu.len());
        let rc = dav1d_send_data(ctx.clone(), NonNull::new(&mut data));
        if rc.0 < 0 {
            dav1d_close(NonNull::new(&mut ctx));
            return Err(format!("rav1d send failed: {}", rc.0));
        }
        let mut pic = std::mem::zeroed();
        let rc = dav1d_get_picture(ctx.clone(), NonNull::new(&mut pic));
        if rc.0 < 0 {
            dav1d_close(NonNull::new(&mut ctx));
            return Err(format!("rav1d get_picture failed: {}", rc.0));
        }
        let planes = Planes {
            w: pic.p.w as usize,
            h: pic.p.h as usize,
            layout: pic.p.layout as i32,
            bpc: pic.p.bpc,
            y: pic.data[0].map(|p| p.as_ptr() as *const u8),
            cb: pic.data[1].map(|p| p.as_ptr() as *const u8),
            cr: pic.data[2].map(|p| p.as_ptr() as *const u8),
            y_stride: pic.stride[0] as usize,
            c_stride: pic.stride[1] as usize,
        };
        let out = picture_to_rgba(&planes);
        dav1d_picture_unref(NonNull::new(&mut pic));
        dav1d_close(NonNull::new(&mut ctx));
        out
    }
}

/// Plane pointers copied out of a rav1d picture. Valid until the picture is unreferenced.
struct Planes {
    w: usize,
    h: usize,
    layout: i32,
    bpc: i32,
    y: Option<*const u8>,
    cb: Option<*const u8>,
    cr: Option<*const u8>,
    y_stride: usize,
    c_stride: usize,
}

/// Converts decoded planes to RGBA8 (BT.601 limited range, nearest chroma).
unsafe fn picture_to_rgba(p: &Planes) -> Result<Out, String> {
    let (w, h) = (p.w, p.h);
    let high = p.bpc > 8;
    let shift = (p.bpc - 8).max(0) as u32;
    let y_ptr = p.y.ok_or("rav1d: no luma plane")?;
    let (sx, sy) = match p.layout {
        PIXEL_I400 | PIXEL_I444 => (1, 1),
        PIXEL_I420 => (2, 2),
        PIXEL_I422 => (2, 1),
        other => return Err(format!("rav1d: unsupported layout {other}")),
    };
    let sample = |base: *const u8, stride: usize, x: usize, y: usize| -> i32 {
        if high {
            (*(base.add(y * stride + x * 2) as *const u16) >> shift) as i32
        } else {
            *base.add(y * stride + x) as i32
        }
    };
    let mut rgba = vec![255u8; w * h * 4];
    for y in 0..h {
        for x in 0..w {
            let yy = sample(y_ptr, p.y_stride, x, y);
            let (cb, cr) = match (p.cb, p.cr) {
                (Some(cb), Some(cr)) => (
                    sample(cb, p.c_stride, x / sx, y / sy),
                    sample(cr, p.c_stride, x / sx, y / sy),
                ),
                _ => (128, 128),
            };
            let c = yy - 16;
            let d = cb - 128;
            let e = cr - 128;
            let r = (298 * c + 409 * e + 128) >> 8;
            let g = (298 * c - 100 * d - 208 * e + 128) >> 8;
            let b = (298 * c + 516 * d + 128) >> 8;
            let o = (y * w + x) * 4;
            rgba[o] = r.clamp(0, 255) as u8;
            rgba[o + 1] = g.clamp(0, 255) as u8;
            rgba[o + 2] = b.clamp(0, 255) as u8;
        }
    }
    Ok(Out { w: w as u32, h: h as u32, bytes: rgba })
}
