# Pitch tracking on recorded tenors

The optional evaluation uses two complete individual microphone tracks of the Anton Bruckner Choir of Barcelona. Tenor 1 sings the traditional Catalan *El Rossinyol*. Tenor 2 sings Francisco Guerrero’s *Niño Dios d'Amor Herido*. Both songs include consonants, transitions, rests and sustained vowels. Four tenors sang together on individual microphones. Some neighboring singers are audible. This makes the silence results particularly relevant to practicing near another singer.

Helena Cuesta, Emilia Gómez, Agustín Martorell and Felipe Loáiciga created the recordings and separate frame-level frequency annotations for *Analysis of Intonation in Unison Choir Singing* (ICMPC, 2018). They extracted the contours with TONY and corrected them by hand. The two source tracks and annotations are licensed under CC BY-NC 4.0. The repository contains the evaluation code and summary statistics. Running it downloads the six original files into the supplied local cache for noncommercial evaluation. [Dataset, paper and license](https://doi.org/10.5281/zenodo.2649950)

## Reproduce

From the repository root, use Node and curl. Supply a cache directory for about 43 MB of extracted files.

```sh
node scripts/voice-eval.mjs "${XDG_CACHE_HOME:-$HOME/.cache}/choirbench-voices"
```

The script requests only the six compressed file ranges in the pinned v5 dataset archive and verifies the uncompressed SHA-256 of each file. A repeat run reuses the verified cache.

## What the measurements mean

The original 44.1 kHz samples enter the shipped Rust/Wasm analyzer through the same 128-sample blocks used in the browser. We keep their recorded levels. The analyzer receives no score or reference melody. We measure the first 0.5 seconds of room sound before the first entry and apply the app’s voicing confidence and room-level thresholds. Each emitted frame is paired with the nearest annotation within 3 ms using the analyzer’s own analysis-center timestamp. The comparison applies no fitted time shift, octave folding, transposition, amplitude normalization or trimming of difficult passages.

- **Coverage** measures the fraction of annotated voiced frames for which the analyzer returned a pitch.
- **Within 25 and 50 cents** use all annotated voiced frames as their denominator. Missed voicing and octave mistakes both lose credit.
- **Median absolute cents** measures error where both the reference and analyzer report voicing. Read it alongside coverage.
- **False voicing** measures how often the analyzer emitted a pitch during an annotated unvoiced frame. Microphone bleed and vowel tails can contribute.
- **Onset precision and recall** compare acoustically detected attacks against the authors’ manually corrected note labels for the tenor section. Match each attack to at most one section note within 80 ms, in chronological order. Precision includes each extra detection in its denominator. Recall includes each missed entry in its denominator. The median timing error covers matched pairs only. A section’s onset may differ slightly from one singer’s onset.

## Measured results

| Recording | Duration | Reference voiced frames | Voiced coverage | Within 25 cents | Within 50 cents | Median absolute error when both voiced | False voicing |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| El Rossinyol, tenor 1 | 136.96 s | 11,377 | 96.06% | 95.65% | 95.91% | 0.94 cents | 1.43% |
| Niño Dios, tenor 2 | 103.87 s | 8,335 | 97.04% | 95.48% | 96.42% | 1.16 cents | 4.15% |

| Recording | Reference section notes | Detected attacks | Precision within 80 ms | Recall within 80 ms | Median matched error |
| --- | ---: | ---: | ---: | ---: | ---: |
| El Rossinyol, tenor 1 | 120 | 171 | 65.50% | 93.33% | 8.28 ms |
| Niño Dios, tenor 2 | 166 | 206 | 70.87% | 87.95% | 27.55 ms |

Both singers produced more candidate attacks than the annotated section had notes. An unmatched candidate can come from revoicing or a change within a vowel. Accordingly, the phrase coach checks scored entrances and sustained singing through a rest. It offers no correction solely because of an unmatched acoustic attack.

### Five-note phrase replay

A separate self-consistency check takes consecutive groups of five complete labeled notes. It asks the phrase scorer to reproduce the individual singer’s annotated pitch center at each section onset, using the original samples. Each reference pitch is the median over the middle 60% of that note’s annotated duration. Fractional MIDI targets preserve the singer’s tuning. The 94 BPM setting selects the coach’s tolerance, while the annotated timestamps supply the actual beat positions. Phrases receive 150 ms of lead-in and 80 ms of tail when available.

The scorer accepted 18 of 24 windows from *El Rossinyol* and 23 of 33 from *Niño Dios*. Of the other 16 windows, 12 received rhythm corrections and four received pitch corrections. This comparison uses the singer’s own centers as intended pitches. A section onset and an individual onset can differ, and a performer can move through pitches within a sustained note. These conditions limit any inference about correction accuracy. Neither the two recordings nor these self-targeted windows measure learning, microphone hardware latency, or the effect of feedback on a live singer.
