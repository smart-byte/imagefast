//! Shared argument parsing, input loading and thread pools.

use crate::bench::Out;
use std::path::PathBuf;

pub struct Opts {
    pub want: Option<u32>,
    pub budget_ms: u64,
    pub threads: usize,
    pub dump: Option<PathBuf>,
    pub quality: Option<u8>,
    pub filter: String,
    pub to: Option<String>,
}

/// One prepared benchmark run. `run` does the whole timed work for one iteration.
pub struct Job {
    pub file: String,
    pub threads: usize,
    pub run: Box<dyn FnMut() -> Result<Out, String>>,
}

pub fn parse(args: &[String]) -> Result<(Vec<String>, Opts), String> {
    let mut pos = Vec::new();
    let mut o = Opts {
        want: None,
        budget_ms: 700,
        threads: 1,
        dump: None,
        quality: None,
        filter: "lanczos3".into(),
        to: None,
    };
    let mut i = 0;
    while i < args.len() {
        let a = &args[i];
        if let Some(name) = a.strip_prefix("--") {
            let val = args.get(i + 1).ok_or(format!("--{name} needs a value"))?;
            match name {
                "want" => o.want = Some(val.parse().map_err(|_| "bad --want")?),
                "budget" => o.budget_ms = val.parse().map_err(|_| "bad --budget")?,
                "threads" => o.threads = val.parse().map_err(|_| "bad --threads")?,
                "dump" => o.dump = Some(PathBuf::from(val)),
                "quality" => o.quality = Some(val.parse().map_err(|_| "bad --quality")?),
                "filter" => o.filter = val.clone(),
                "to" => o.to = Some(val.clone()),
                _ => return Err(format!("unknown flag --{name}")),
            }
            i += 2;
        } else {
            pos.push(a.clone());
            i += 1;
        }
    }
    Ok((pos, o))
}

/// Thread pool used by every library in a run. `threads == 0` means the
/// library's own default (all logical cores), otherwise exactly that many.
pub fn pool(threads: usize) -> Result<rayon::ThreadPool, String> {
    rayon::ThreadPoolBuilder::new()
        .num_threads(threads)
        .build()
        .map_err(|e| e.to_string())
}

/// Effective thread count reported in the JSON line.
pub fn effective_threads(threads: usize, pool: &rayon::ThreadPool) -> usize {
    if threads == 0 {
        pool.current_num_threads()
    } else {
        threads
    }
}

pub fn read(path: &str) -> Result<Vec<u8>, String> {
    std::fs::read(path).map_err(|e| format!("read {path}: {e}"))
}

pub fn arg<'a>(pos: &'a [String], idx: usize, what: &str) -> Result<&'a str, String> {
    pos.get(idx).map(String::as_str).ok_or(format!("missing {what}"))
}

pub fn num(pos: &[String], idx: usize, what: &str) -> Result<u32, String> {
    arg(pos, idx, what)?
        .parse()
        .map_err(|_| format!("bad {what}"))
}

/// Raw RGBA8 input for encode/resize: `<in.rgba> <w> <h>`.
pub fn rgba_input(path: &str, w: u32, h: u32) -> Result<Vec<u8>, String> {
    let data = read(path)?;
    let need = w as usize * h as usize * 4;
    if data.len() != need {
        return Err(format!("{path}: {} bytes, expected {need} for {w}x{h} RGBA", data.len()));
    }
    Ok(data)
}

/// A picture to encode, without its alpha if it is opaque. Dropping that is not timed, which favours the library.
pub struct Picture {
    pub w: u32,
    pub h: u32,
    pub samples: Vec<u8>,
    pub alpha: bool,
}

/// `encode <format> <in.rgba> <w> <h>`: format, path and picture.
pub fn encode_input(pos: &[String]) -> Result<(String, String, Picture), String> {
    let format = arg(pos, 0, "format")?.to_string();
    let path = arg(pos, 1, "in.rgba")?.to_string();
    let (w, h) = (num(pos, 2, "w")?, num(pos, 3, "h")?);
    let rgba = rgba_input(&path, w, h)?;
    let alpha = rgba.chunks_exact(4).any(|p| p[3] != 255);
    let samples = if alpha { rgba } else { rgba.chunks_exact(4).flat_map(|p| [p[0], p[1], p[2]]).collect() };
    Ok((format, path, Picture { w, h, samples, alpha }))
}

/// How many threads a library gets that wants to be told: all for 0.
pub fn all_or(threads: usize) -> usize {
    if threads == 0 {
        std::thread::available_parallelism().map_or(1, |n| n.get())
    } else {
        threads
    }
}

/// Expands a decoded 8-bit buffer with the given channel count to tight RGBA8.
pub fn to_rgba(src: &[u8], channels: usize, w: u32, h: u32) -> Result<Vec<u8>, String> {
    let px = w as usize * h as usize;
    if src.len() != px * channels {
        return Err(format!("buffer {} != {}x{}x{}", src.len(), w, h, channels));
    }
    let mut out = vec![255u8; px * 4];
    match channels {
        4 => out.copy_from_slice(src),
        3 => {
            for (d, s) in out.chunks_exact_mut(4).zip(src.chunks_exact(3)) {
                d[0] = s[0];
                d[1] = s[1];
                d[2] = s[2];
            }
        }
        2 => {
            for (d, s) in out.chunks_exact_mut(4).zip(src.chunks_exact(2)) {
                d[0] = s[0];
                d[1] = s[0];
                d[2] = s[0];
                d[3] = s[1];
            }
        }
        1 => {
            for (d, s) in out.chunks_exact_mut(4).zip(src.iter()) {
                d[0] = *s;
                d[1] = *s;
                d[2] = *s;
            }
        }
        _ => return Err(format!("unsupported channel count {channels}")),
    }
    Ok(out)
}

pub fn unsupported(lib: &str, op: &str) -> String {
    format!("{lib} does not implement op {op}")
}
