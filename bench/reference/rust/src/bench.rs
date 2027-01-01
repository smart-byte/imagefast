//! Timing harness: warm-up, budgeted repeats, macOS rusage counters, FNV-1a hash
//! and the single JSON line that all benchmark programs print.

use std::time::Instant;

pub struct Out {
    pub w: u32,
    pub h: u32,
    pub bytes: Vec<u8>,
}

pub struct Measure {
    pub out: Out,
    pub iters: usize,
    pub best_ns: u128,
    pub median_ns: u128,
    pub cpu_ns: u128,
    pub cycles: u64,
    pub instructions: u64,
    pub hash: String,
}

#[repr(C)]
#[allow(non_camel_case_types)]
struct mach_timebase_info {
    numer: u32,
    denom: u32,
}

extern "C" {
    fn proc_pid_rusage(pid: i32, flavor: i32, buffer: *mut u64) -> i32;
    fn mach_timebase_info(info: *mut mach_timebase_info) -> i32;
    fn getpid() -> i32;
}

const RUSAGE_INFO_V6: i32 = 6;

// rusage_info_vN starts with a 16-byte uuid (two u64 slots). Offsets below are
// u64 indices into the buffer, counted from the start of the struct.
const IDX_USER_TIME: usize = 2;
const IDX_SYSTEM_TIME: usize = 3;
const IDX_INSTRUCTIONS: usize = 2 + 29;
const IDX_CYCLES: usize = 2 + 30;

fn timebase() -> (u64, u64) {
    let mut tb = mach_timebase_info { numer: 0, denom: 0 };
    unsafe { mach_timebase_info(&mut tb) };
    (tb.numer as u64, tb.denom.max(1) as u64)
}

#[derive(Clone, Copy, Default)]
struct Usage {
    cpu_ns: u128,
    cycles: u64,
    instructions: u64,
}

fn usage(tb: (u64, u64)) -> Usage {
    let mut buf = [0u64; 64];
    let rc = unsafe { proc_pid_rusage(getpid(), RUSAGE_INFO_V6, buf.as_mut_ptr()) };
    if rc != 0 {
        return Usage::default();
    }
    let mach = buf[IDX_USER_TIME] as u128 + buf[IDX_SYSTEM_TIME] as u128;
    let cpu_ns = mach * tb.0 as u128 / tb.1 as u128;
    Usage { cpu_ns, cycles: buf[IDX_CYCLES], instructions: buf[IDX_INSTRUCTIONS] }
}

pub fn fnv1a64(bytes: &[u8]) -> String {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in bytes {
        h ^= *b as u64;
        h = h.wrapping_mul(0x0000_0100_0000_01b3);
    }
    format!("{:016x}", h)
}

/// Runs `f` once untimed, then repeats it until `budget_ms` of measured wall
/// time is spent and at least five iterations ran. CPU, cycles and instructions
/// are the per-iteration minimum over all iterations.
pub fn run<F: FnMut() -> Result<Out, String>>(
    budget_ms: u64,
    mut f: F,
) -> Result<Measure, String> {
    let _warm = f()?;
    let tb = timebase();
    let budget_ns = budget_ms as u128 * 1_000_000;
    let mut walls: Vec<u128> = Vec::new();
    let (mut cpu, mut cyc, mut ins) = (u128::MAX, u64::MAX, u64::MAX);
    let mut total: u128 = 0;
    let mut last: Option<Out> = None;
    while walls.len() < 5 || total < budget_ns {
        let u0 = usage(tb);
        let t0 = Instant::now();
        let out = f()?;
        let wall = t0.elapsed().as_nanos();
        let u1 = usage(tb);
        walls.push(wall);
        total += wall;
        cpu = cpu.min(u1.cpu_ns.saturating_sub(u0.cpu_ns));
        cyc = cyc.min(u1.cycles.saturating_sub(u0.cycles));
        ins = ins.min(u1.instructions.saturating_sub(u0.instructions));
        last = Some(out);
        if walls.len() >= 100_000 {
            break;
        }
    }
    let mut sorted = walls.clone();
    sorted.sort_unstable();
    let best_ns = sorted[0];
    let median_ns = sorted[sorted.len() / 2];
    let out = last.ok_or("no iterations")?;
    let hash = fnv1a64(&out.bytes);
    Ok(Measure {
        out,
        iters: walls.len(),
        best_ns,
        median_ns,
        cpu_ns: cpu,
        cycles: cyc,
        instructions: ins,
        hash,
    })
}

pub struct Report<'a> {
    pub lib: &'a str,
    pub version: &'a str,
    pub op: &'a str,
    pub file: &'a str,
    pub threads: usize,
}

pub fn json_line(r: &Report, m: &Measure) -> String {
    format!(
        "{{\"tool\":\"refrs\",\"lib\":\"{}\",\"version\":\"{}\",\"op\":\"{}\",\"file\":\"{}\",\"w\":{},\"h\":{},\"iters\":{},\"best_ns\":{},\"median_ns\":{},\"cpu_ns\":{},\"cycles\":{},\"instructions\":{},\"threads\":{},\"bytes_out\":{},\"hash\":\"{}\"}}",
        r.lib,
        r.version,
        r.op,
        r.file.replace('\\', "\\\\").replace('"', "\\\""),
        m.out.w,
        m.out.h,
        m.iters,
        m.best_ns,
        m.median_ns,
        m.cpu_ns,
        m.cycles,
        m.instructions,
        r.threads,
        m.out.bytes.len(),
        m.hash
    )
}
