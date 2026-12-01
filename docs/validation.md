# What was tested

## Score and singer journeys

- All 387 tenor attacks, sounding pitches and lengths were matched to a separate reading of the public-domain LilyPond engraving. The importer pins its source hash. Automated tests verify the opening after three bars of rest, ties, melismas, repeated notes, English underlay, phrase coverage and the final fermata.
- A synthesized singer performed all 29 practice phrases through the shipped WASM binary at 120 BPM. Separate takes vary pitch, octave, vibrato, pulse, level, release and articulation. Checks cover short and missed notes, sustained repeated pitches, rests, noise, clipping, transposition, and common device offset. The opening is exercised at 16, 44.1, 48 and 96 kHz.
- Browser journeys use a real browser audio graph. A test singer delivers independent PCM through a MediaStream to the production AudioWorklet. Journeys cover listening, a sharp second entrance, repair at slower tempo, unaided recall and reload, relative dynamics and gain control, silence during reference/count-in, denied permission, stop/release and small-screen navigation. The fake mic replaces the physical transducer. It does not replace the pitch detector, score evaluator, practice transport or DOM.
- Two real tenor recordings supplied 19,712 independently annotated voiced frames. Both yielded approximately 95.5–95.7% within 25 cents. Raw onset precision was 65.5–70.9% and recall 88.0–93.3% at ±80 ms against section-level labels. The tool uses score alignment and abstains on unresolved rearticulations. Results vary with singer and microphone. [Full results, limitations and reproduction](voice-evaluation.md)

## Latency and throughput

One MacBook Air (Mac17,3), Node/V8, 48 kHz mono, 128-sample blocks, Rust 1.90.0 release. A paired benchmark processed the same seven concert pitches across the tenor and adjacent range with a three-harmonic signal. Warm-up blocks were excluded from timing. Re-run with `npm run bench`.

| Measurement | Rust SIMD/WASM | Scalar Rust/WASM |
| --- | ---: | ---: |
| Analysis-bearing block, p99 | 0.0065 ms | 0.0270 ms |
| All blocks, p99 | 0.0057 ms | 0.0234 ms |
| Stable harmonic pitch error, p95 | 1.42 cents | 1.42 cents |
| First voiced estimate from cold silence | 50 ms | 50 ms |

On the same MacBook Air, the opening F♯4 produced a centered DOM readout **50.7 ms after scheduled PCM onset in Chromium** and **80.0 ms in WebKit** in the release-check runs. This includes the synthetic MediaStream bridge, AudioWorklet and UI update. The journey delays the detector request by 450 ms to check that cold asset loading cannot shift later audio timestamps. A 200 ms test ceiling catches a regression. The measurements end at the DOM update and exclude physical microphone and display hardware. All seven musician journeys passed in both browser engines.

The frame spans about 43.5 ms and the hop is 10 ms. At 48 kHz the browser has about 2.67 ms for a 128-sample render quantum. The CPU benchmark measures input copy, decimation, estimation, and callback in V8. Physical microphone buffering, acoustic travel, audio drivers, message delivery and screen refresh add delay. Compute time alone cannot establish singer-to-screen latency. Wall-clock measurements vary by load. SIMD accelerates the part we measured and leaves headroom. Browser access and on-device inference let a singer open a link without installing a native app.

To reproduce the scalar comparison, build the same crate with `RUSTFLAGS="-C target-feature=-simd128"` and a separate `CARGO_TARGET_DIR`. Set `CHOIRBENCH_WASM` to that binary when running the benchmark. The production module uses SIMD.

## Singer and device validation still needed

A useful field test would pair a tenor and a choir director for a session. Independently label a clean take and common mistakes on the opening, the short sixteenths, the tied “Kings”, and the closing fermata. Repeat with a phone’s built-in mic and wired headphones. Measure singer-to-screen latency with an external audio/display reference and compare the app’s first correction to the director’s judgment. Count false praise, false correction, and abstention separately. Try the same passage without cues the following day to measure retention. These checks need consenting singers and actual hardware. The present tests establish signal and software behavior, with limited recorded-voice evidence for rhythm and no singer-rated dynamics validation.
