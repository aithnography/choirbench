//! One single-threaded WASM instance per microphone. All buffers are static.
#![no_std]
use core::arch::wasm32::unreachable;
#[cfg(target_feature = "simd128")]
use core::arch::wasm32::*;
use core::panic::PanicInfo;

#[panic_handler]
fn panic(_: &PanicInfo) -> ! {
    unreachable()
}

const RING: usize = 2048;
const TAPS: usize = 63;
struct Engine {
    input: [f32; 128],
    fir: [f32; TAPS],
    history: [f32; TAPS * 2],
    ring: [f32; RING * 2],
    history_pos: usize,
    pos: usize,
    factor: usize,
    phase: usize,
    rate: f32,
    window: usize,
    lag_max: usize,
    valid: usize,
    confidence: f32,
}

static mut ENGINE: Engine = Engine {
    input: [0.; 128],
    fir: [0.; TAPS],
    history: [0.; TAPS * 2],
    ring: [0.; RING * 2],
    history_pos: 0,
    pos: 0,
    factor: 1,
    phase: 0,
    rate: 12000.,
    window: 312,
    lag_max: 190,
    valid: 0,
    confidence: 0.,
};

// These entry points are called synchronously by a single AudioWorkletProcessor.
fn engine() -> &'static mut Engine {
    unsafe { &mut *(&raw mut ENGINE) }
}
#[unsafe(no_mangle)]
pub extern "C" fn input_ptr() -> *mut f32 {
    engine().input.as_mut_ptr()
}
#[unsafe(no_mangle)]
pub extern "C" fn fir_ptr() -> *mut f32 {
    engine().fir.as_mut_ptr()
}
#[unsafe(no_mangle)]
pub extern "C" fn configure(rate: f32, factor: usize) {
    let e = engine();
    e.factor = factor.clamp(1, 32);
    e.rate = rate / e.factor as f32;
    e.window = ((e.rate * 0.026) as usize / 4 * 4).clamp(32, 1024);
    e.lag_max = (e.rate / 62.) as usize + 1;
    e.lag_max = e.lag_max.clamp(10, 512);
    e.history.fill(0.);
    e.ring.fill(0.);
    e.valid = 0;
    e.pos = 0;
    e.phase = 0;
    e.history_pos = 0;
}
#[unsafe(no_mangle)]
pub extern "C" fn delay_samples() -> f32 {
    let e = engine();
    (e.window + e.lag_max) as f32 * 0.5 * e.factor as f32 + (TAPS / 2) as f32
}
#[unsafe(no_mangle)]
pub extern "C" fn ingest(length: usize) {
    let e = engine();
    for i in 0..length.min(128) {
        let x = e.input[i];
        let p = e.history_pos;
        e.history[p] = x;
        e.history[p + TAPS] = x;
        e.history_pos = (p + 1) % TAPS;
        e.phase += 1;
        if e.phase == e.factor {
            e.phase = 0;
            let block = &e.history[e.history_pos..e.history_pos + TAPS];
            let mut y = 0.;
            for (h, coefficient) in block.iter().zip(e.fir.iter()) {
                y += h * coefficient;
            }
            e.ring[e.pos] = y;
            e.ring[e.pos + RING] = y;
            e.pos = (e.pos + 1) % RING;
            e.valid = (e.valid + 1).min(RING);
        }
    }
}
#[cfg(not(target_feature = "simd128"))]
#[inline(always)]
fn squared_difference(a: &[f32], b: &[f32]) -> f32 {
    a.iter().zip(b).map(|(x, y)| (x - y) * (x - y)).sum()
}
#[cfg(target_feature = "simd128")]
#[inline(always)]
fn squared_difference(a: &[f32], b: &[f32]) -> f32 {
    let mut sum = f32x4_splat(0.);
    for (x, y) in a.chunks_exact(4).zip(b.chunks_exact(4)) {
        unsafe {
            let d = f32x4_sub(v128_load(x.as_ptr().cast()), v128_load(y.as_ptr().cast()));
            sum = f32x4_add(sum, f32x4_mul(d, d));
        }
    }
    f32x4_extract_lane::<0>(sum)
        + f32x4_extract_lane::<1>(sum)
        + f32x4_extract_lane::<2>(sum)
        + f32x4_extract_lane::<3>(sum)
}
#[unsafe(no_mangle)]
pub extern "C" fn confidence() -> f32 {
    engine().confidence
}
#[unsafe(no_mangle)]
pub extern "C" fn estimate() -> f32 {
    let e = engine();
    e.confidence = 0.;
    if e.valid < e.window + e.lag_max {
        return 0.;
    }
    let start = e.pos + RING - e.window - e.lag_max;
    let mut sum = 0.;
    let mut before = 1.;
    let mut previous = 1.;
    // Include the soprano's A5 (880 Hz) with room for sharp intonation.
    let min_lag = (e.rate / 1050.) as usize;
    for lag in 1..=e.lag_max {
        // Centre every lag comparison on the same acoustic instant.
        let a = start + (e.lag_max - lag) / 2;
        let diff = squared_difference(
            &e.ring[a..a + e.window],
            &e.ring[a + lag..a + lag + e.window],
        );
        sum += diff;
        let current = if sum > 1e-12 {
            diff * lag as f32 / sum
        } else {
            1.
        };
        if lag > min_lag + 1 && previous <= 0.15 && previous <= before && previous < current {
            let curvature = before + current - 2. * previous;
            let shift = if curvature > 1e-8 {
                (0.5 * (before - current) / curvature).clamp(-0.5, 0.5)
            } else {
                0.
            };
            e.confidence = 1. - previous;
            return e.rate / ((lag - 1) as f32 + shift);
        }
        before = previous;
        previous = current;
    }
    0.
}
