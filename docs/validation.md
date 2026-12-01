# What was tested

## Original tenor score and singer journeys

- All 387 tenor attacks, sounding pitches and lengths were matched to a separate reading of the public-domain LilyPond engraving. The importer pins its source hash. Automated tests verify the opening after three bars of rest, ties, melismas, repeated notes, English underlay, phrase coverage and the final fermata.
- All 29 in-app staff excerpts are checked against the part. They contain 391 written noteheads for 387 sounded notes, including the four tied continuations, and 372 lyric syllables. Browser journeys check that the opening top-line F♯ sounds at concert tenor pitch, a quarter rest counts one beat, the key signature explains F♯ and C♯, and the tied “Kings” gets two written heads.
- The repair journey misses the second “Hal,” locates it on the staff, echoes the second call at 96 BPM, retrieves it at 120 BPM with the staff hidden, then sings the complete phrase. It verifies that the shorter exercise earns no full-phrase mark. A separate journey leaves during the model and checks that the microphone is released.
- The spaced-review journey moves the browser across five local dates. It learns the opening from notation, returns after two days, recalls it from the starting pitch with lyrics and notation hidden, encounters a silent microphone on the weekly review, and gets a specific pitch correction and a shorter interval after a missed note. Choosing the score keeps the music available and offers another memory attempt the following day.
- A synthesized singer performed all 29 practice phrases through the shipped WASM binary at 120 BPM. Separate takes vary pitch, octave, vibrato, pulse, level, release and articulation. Checks cover short and missed notes, sustained repeated pitches, rests, noise, clipping, transposition, and common device offset. The opening is exercised at 16, 44.1, 48 and 96 kHz.
- Browser journeys use a real browser audio graph. A test singer delivers independent PCM through a MediaStream to the production AudioWorklet. Journeys cover listening, a sharp second entrance, repair at slower tempo, unaided recall and reload, relative dynamics and gain control, silence during reference/count-in, denied permission, stop/release and small-screen navigation. The fake mic replaces the physical transducer. It does not replace the pitch detector, score evaluator, practice transport or DOM.
- Four recorded tenors supplied 41,811 independently annotated voiced frames. Across the four tracks, 94.70–98.35% of reference frames per singer were within 25 cents. Raw onset precision ranged from 44.69–76.32% and recall from 67.80–93.33% within 80 ms of a section-level label. In otherwise accepted five-note excerpts, the phrase scorer located 58 of 58 introduced semitone errors and 40 of 47 introduced timing errors. Four timing errors still earned a pass. [Full results, limitations and reproduction](voice-evaluation.md)

The ensemble journeys measure the decoded signal before a muted speaker output. They hear the tenor alone, mute it to silence, bring a violin in on the running transport, recall the selected mix after reload, interrupt a pending recording download, and retry. The media journey seeks to the final sung phrase in the concert recording and releases the player on stop. A score check covers the held “Kings” across the barline and the written silence before the timpani enter.

A Chromium offline render at 24 kHz mixed all twelve layers for each of the 29 phrases and the complete 188-second movement at 120 BPM, including the written tenor dynamic changes. The largest absolute sample was 0.867 on a full-scale range of ±1. The quietest phrase had an RMS level of 0.089. These are digital mix levels before the singer’s volume control.

The joined-passage tests check that every written event in every selectable scope covers its intended beat range without a gap or duplicated boundary. A synthetic tenor sings all 387 notes in a continuous 188-second take; the tests also change the last note by a semitone, sing half a second in the orchestral introduction, and omit most of the chorus. A real-time browser journey follows the mobile staff from the first written rest through the final system and grades the complete performance at 120 BPM. A separate journey links the opening pair and continues into the three-phrase opening section. The long mixer test checks bounded live scheduling, early cancellation and a late event in an offline render.

The written-dynamics journey gives the coach three real microphone-fixture levels, matches the opening forte, adds a reference in a lower register, and sings the piano entry in bar 33 twice. It receives a correction at its former forte level and passes at its piano level. The checks also cover ambiguous levels, clipping, and an unmeasured register. These tests measure repeatability of microphone-level comparisons. A conductor-rated assessment of expressive accuracy is still open.

## Entrance, five-minute practice and bar replay

A browser fixture sings bar 33 against the actual accompaniment. It enters on a wrong pitch, uses the single-note hint, comes in late on the correct pitch, then enters correctly without the hint. The test verifies ensemble sample requests, the absence of tenor samples and count-in tones, microphone release, and separate full-phrase recall marks.

The five-minute journey starts with a due phrase, recalls it from memory, echoes a previously missed figure in bar 33, and sings phrases 10–11 together from memory. It checks that the slow echo preserves the recurring correction and that the due phrase receives its next review date. A fresh-profile journey exercises the time limit and an interrupted recording.

For bar replay, a synthetic tenor raises the second “Hal” in the opening by a semitone. The singer taps the marked note in bar 5. The browser test inspects the replayed PCM for the sharp pitch and the exact excerpt duration, changes bars, discards the take, and verifies that a reload restores the opt-in default. A sample-window test checks the boundaries across audio blocks and tied notes. Physical-device timing and director agreement remain open.

## Latency and throughput

One MacBook Air (Mac17,3), Node/V8, 48 kHz mono, 128-sample blocks, Rust 1.90.0 release. A paired benchmark processed the same seven concert pitches across the tenor and adjacent range with a three-harmonic signal. Warm-up blocks were excluded from timing. Re-run with `npm run bench`.

| Measurement | Rust SIMD/WASM | Scalar Rust/WASM |
| --- | ---: | ---: |
| Analysis-bearing block, p99 | 0.0065 ms | 0.0270 ms |
| All blocks, p99 | 0.0057 ms | 0.0234 ms |
| Stable harmonic pitch error, p95 | 1.42 cents | 1.42 cents |
| First voiced estimate from cold silence | 50 ms | 50 ms |

On the same MacBook Air, the opening F♯4 produced a centered DOM readout **50.7 ms after scheduled PCM onset in Chromium** and **80.0 ms in WebKit** in the release-check runs. This includes the synthetic MediaStream bridge, AudioWorklet and UI update. The journey delays the detector request by 450 ms to check that cold asset loading cannot shift later audio timestamps. A 200 ms test ceiling catches a regression. The measurements end at the DOM update and exclude physical microphone and display hardware. These measurements came from the original seven-journey release check.

The frame spans about 43.5 ms and the hop is 10 ms. At 48 kHz the browser has about 2.67 ms for a 128-sample render quantum. The CPU benchmark measures input copy, decimation, estimation, and callback in V8. Physical microphone buffering, acoustic travel, audio drivers, message delivery and screen refresh add delay. Compute time alone cannot establish singer-to-screen latency. Wall-clock measurements vary by load. SIMD accelerates the part we measured and leaves headroom. Browser access and on-device inference let a singer open a link without installing a native app.

To reproduce the scalar comparison, build the same crate with `RUSTFLAGS="-C target-feature=-simd128"` and a separate `CARGO_TARGET_DIR`. Set `CHOIRBENCH_WASM` to that binary when running the benchmark. The production module uses SIMD.

## Singer and device validation still needed

A useful field test would pair a tenor and a choir director for a session. Independently label a clean take and common mistakes on the opening, the short sixteenths, the tied “Kings”, and the closing fermata. Repeat with a phone’s built-in mic and wired headphones. Measure singer-to-screen latency with an external audio/display reference and compare the app’s first correction to the director’s judgment. Count false praise, false correction, and abstention separately. Try the same passage without cues the following day to measure retention. These checks need consenting singers and actual hardware. The present tests establish signal and software behavior, with limited recorded-voice evidence for rhythm and no singer-rated dynamics validation.


## SATB release on Mac Studio

The independent notation parser verified all 1,477 pitch/onset/duration triples and their lyric placement. Visual checks used the published Mutopia parts and Prout print, and covered all nine pages of the three new marked PDFs. The desktop and 390 CSS-pixel layouts displayed the soprano ledger-line A5 with English underlay and the forte entrance. The narrow staff scrolls inside its own viewport.

Chromium and WebKit journeys use the production AudioWorklet and MediaStream. New journeys sing the soprano entry in bar 48, the alto King of Kings at bar 51 and the bass proclamation at bar 17. They continue through joined and whole-movement notation, change to eleven accompanying tracks, switch away during playback, restore the original tenor settings and reload independent recall histories. Another journey changes voice during microphone startup. Both browsers passed all 30 journeys. Synthetic 188-second performances of all four parts passed rhythm grading and caught a wrong final chord tone and a partial take. No physical mic, loudspeaker or device-latency calibration was used.

The Studio pack of synthetic notes includes bass G2 and soprano A5. The released WASM at 48 kHz gave 100% coverage, 4.11 cents 95th-percentile absolute pitch error, 50 ms first voiced output and a 43.46 ms analysis window. Analysis-quantum p99 was 0.0061 ms, worst quantum 0.1514 ms on the combined release. [Independent recorded-voice measurements](voice-evaluation.md)
