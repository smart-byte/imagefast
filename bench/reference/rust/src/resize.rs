//! RGBA8 resize: fast_image_resize (premultiplied convolution) and pic-scale.

use crate::bench::Out;
use crate::common::{self, Job, Opts};
use fast_image_resize as fir;
use pic_scale::{ImageStore, ImageStoreMut, ResamplingFunction, Scaler, ThreadingPolicy};

pub fn job(lib: &str, op: &str, pos: &[String], o: &Opts) -> Result<Job, String> {
    if op != "resize" {
        return Err(common::unsupported(lib, op));
    }
    let input = common::arg(pos, 0, "in.rgba")?.to_string();
    let w = common::num(pos, 1, "w")?;
    let h = common::num(pos, 2, "h")?;
    let tw = common::num(pos, 3, "tw")?;
    let th = common::num(pos, 4, "th")?;
    let mut src = common::rgba_input(&input, w, h)?;
    let pool = common::pool(o.threads)?;
    let threads = common::effective_threads(o.threads, &pool);
    match lib {
        "fast_image_resize" => {
            let alg = fir_filter(&o.filter)?;
            let mut resizer = fir::Resizer::new();
            Ok(Job {
                file: input,
                threads,
                run: Box::new(move || {
                    pool.install(|| fir_resize(&mut resizer, &mut src, w, h, tw, th, alg))
                }),
            })
        }
        "pic-scale" => {
            let func = pic_filter(&o.filter)?;
            let policy = if o.threads == 1 {
                ThreadingPolicy::Single
            } else if o.threads == 0 {
                ThreadingPolicy::Adaptive
            } else {
                ThreadingPolicy::Fixed(o.threads)
            };
            let scaler = Scaler::new(func).set_threading_policy(policy);
            Ok(Job {
                file: input,
                threads,
                run: Box::new(move || pool.install(|| pic_resize(&scaler, &src, w, h, tw, th))),
            })
        }
        _ => Err(common::unsupported(lib, op)),
    }
}

fn fir_filter(name: &str) -> Result<fir::ResizeAlg, String> {
    use fir::FilterType as F;
    let f = match name {
        "box" => F::Box,
        "bilinear" => F::Bilinear,
        "bicubic" => F::CatmullRom,
        "lanczos3" => F::Lanczos3,
        _ => return Err(format!("unknown filter {name}")),
    };
    Ok(fir::ResizeAlg::Convolution(f))
}

fn pic_filter(name: &str) -> Result<ResamplingFunction, String> {
    Ok(match name {
        "box" => ResamplingFunction::Box,
        "bilinear" => ResamplingFunction::Bilinear,
        "bicubic" => ResamplingFunction::CatmullRom,
        "lanczos3" => ResamplingFunction::Lanczos3,
        _ => return Err(format!("unknown filter {name}")),
    })
}

fn fir_resize(
    resizer: &mut fir::Resizer,
    src: &mut [u8],
    w: u32,
    h: u32,
    tw: u32,
    th: u32,
    alg: fir::ResizeAlg,
) -> Result<Out, String> {
    let src_img = fir::images::Image::from_slice_u8(w, h, src, fir::PixelType::U8x4)
        .map_err(|e| format!("fir: {e}"))?;
    let mut dst = fir::images::Image::new(tw, th, fir::PixelType::U8x4);
    // use_alpha premultiplies internally before filtering and divides afterwards.
    let opts = fir::ResizeOptions::new().resize_alg(alg).use_alpha(true);
    resizer
        .resize(&src_img, &mut dst, &opts)
        .map_err(|e| format!("fir: {e}"))?;
    Ok(Out { w: tw, h: th, bytes: dst.into_vec() })
}

fn pic_resize(
    scaler: &Scaler,
    src: &[u8],
    w: u32,
    h: u32,
    tw: u32,
    th: u32,
) -> Result<Out, String> {
    let src_store = ImageStore::<u8, 4>::borrow(src, w as usize, h as usize)
        .map_err(|e| format!("pic-scale: {e}"))?;
    let mut dst = ImageStoreMut::<u8, 4>::alloc(tw as usize, th as usize);
    let plan = scaler
        .plan_rgba_resampling(src_store.size(), dst.size(), true)
        .map_err(|e| format!("pic-scale: {e}"))?;
    plan.resample(&src_store, &mut dst)
        .map_err(|e| format!("pic-scale: {e}"))?;
    Ok(Out { w: tw, h: th, bytes: dst.as_bytes().to_vec() })
}
