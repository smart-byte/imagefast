//! JPEG XL decode with jxl-rs (libjxl project's Rust decoder, `jxl` crate).
//! Threads come from a rayon pool wired in through the crate's parallel runner trait.

use crate::bench::Out;
use crate::common::{self, Job, Opts};
use jxl::api::{Event, JxlDecoder, JxlDecoderOptions, JxlOutputBuffer, JxlParallelRunner, JxlPixelFormat};
use jxl::error::Result as JxlResult;
use std::sync::Arc;

pub fn job(lib: &str, op: &str, pos: &[String], o: &Opts) -> Result<Job, String> {
    if lib != "jxl-rs" || op != "decode" {
        return Err(common::unsupported(lib, op));
    }
    let file = common::arg(pos, 0, "file")?.to_string();
    let data = common::read(&file)?;
    let pool = Arc::new(common::pool(o.threads)?);
    let threads = common::effective_threads(o.threads, &pool);
    let parallel = o.threads != 1;
    Ok(Job {
        file,
        threads,
        run: Box::new(move || decode(&data, if parallel { Some(&pool) } else { None })),
    })
}

struct RayonRunner<'a> {
    pool: &'a rayon::ThreadPool,
}

impl JxlParallelRunner for RayonRunner<'_> {
    fn run(&mut self, num: usize, fun: &jxl::api::JxlParallelRunnerFun<'_>) -> JxlResult<()> {
        use rayon::prelude::*;
        self.pool.install(|| {
            (0..num)
                .into_par_iter()
                .for_each(|i| fun(i).expect("jxl-rs task failed"))
        });
        Ok(())
    }

    fn num_threads(&self) -> usize {
        self.pool.current_num_threads()
    }
}

fn decode(data: &[u8], pool: Option<&Arc<rayon::ThreadPool>>) -> Result<Out, String> {
    let mut dec = JxlDecoder::new(JxlDecoderOptions::default());
    let mut runner = pool.map(|p| RayonRunner { pool: p });
    let mut input: &[u8] = data;
    let mut pixels: Vec<u8> = Vec::new();
    let mut dims: Option<(usize, usize)> = None;
    loop {
        let event = {
            let mut arr;
            let bufs: Option<&mut [JxlOutputBuffer]> = match dims {
                Some((w, h)) => {
                    arr = [JxlOutputBuffer::new(&mut pixels, h, w * 4)];
                    Some(&mut arr[..])
                }
                None => None,
            };
            let runner_ref: Option<&mut dyn JxlParallelRunner> = match runner.as_mut() {
                Some(r) => Some(r),
                None => None,
            };
            dec.process(&mut input, bufs, runner_ref)
                .map_err(|e| format!("jxl-rs: {e:?}"))?
        };
        match event {
            Event::BasicInfo => {
                let info = dec.basic_info().ok_or("jxl-rs: no basic info")?;
                let (w, h) = info.size;
                let extra = info.extra_channels.len();
                dec.set_pixel_format(JxlPixelFormat::rgba8(extra))
                    .map_err(|e| format!("jxl-rs: {e:?}"))?;
                pixels = vec![0u8; w * h * 4];
                dims = Some((w, h));
            }
            Event::Complete => break,
            Event::NeedMoreInput { .. } => return Err("jxl-rs: truncated input".into()),
            Event::FrameHeader | Event::FrameComplete { .. } => {}
        }
    }
    let (w, h) = dims.ok_or("jxl-rs: no image")?;
    Ok(Out { w: w as u32, h: h as u32, bytes: pixels })
}
