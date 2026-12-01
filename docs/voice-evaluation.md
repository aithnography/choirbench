# Pitch and rhythm on recorded singers

The optional evaluation uses four complete individual microphone tracks of the Anton Bruckner Choir of Barcelona, totaling 538 seconds. Tenor 1 sings the traditional Catalan *El Rossinyol*, tenors 2 and 4 sing Francisco Guerrero’s *Niño Dios d'Amor Herido*, and tenor 3 sings Anton Bruckner’s *Locus Iste*. These recordings include consonants, transitions, rests and sustained vowels. Four tenors sang together on individual microphones. Some neighboring singers are audible. This makes the silence results particularly relevant to practicing near another singer.

Helena Cuesta, Emilia Gómez, Agustín Martorell and Felipe Loáiciga created the recordings and separate frame-level frequency annotations for *Analysis of Intonation in Unison Choir Singing* (ICMPC, 2018). They extracted the contours with TONY and corrected them by hand. The source tracks and annotations are licensed under CC BY-NC 4.0. The repository contains the evaluation code and summary statistics. Running it downloads the eleven original files into the supplied local cache for noncommercial evaluation. [Dataset, paper and license](https://doi.org/10.5281/zenodo.2649950)

## Reproduce

From the repository root, use Node and curl. Supply a cache directory for about 100 MB of extracted files.

```sh
node scripts/voice-eval.mjs "${XDG_CACHE_HOME:-$HOME/.cache}/choirbench-voices"
```

The script requests only the required compressed file ranges in the pinned v5 dataset archive and verifies the uncompressed SHA-256 of each file. A repeat run reuses the verified cache. To reproduce the baseline with the same evaluator, export the original scoring module and pass its path as the second argument.

```sh
cache="${XDG_CACHE_HOME:-$HOME/.cache}/choirbench-voices"
git show ed495cd680b56f07174fa645738a90654ae80448:public/practice.js > "$cache/baseline.mjs"
node scripts/voice-eval.mjs "$cache" "$cache/baseline.mjs"
```

## What the measurements mean

The original 44.1 kHz samples enter the shipped Rust/Wasm analyzer through the same 128-sample blocks used in the browser. We keep their recorded levels. The analyzer receives no score or reference melody. We measure the first 0.5 seconds of room sound before the first entry and apply the app’s voicing confidence and room-level thresholds. Each emitted frame is paired with the nearest annotation within 3 ms using the analyzer’s own analysis-center timestamp. The comparison applies no fitted time shift, octave folding, transposition, amplitude normalization or trimming of difficult passages.

- **Coverage** measures the fraction of annotated voiced frames for which the analyzer returned a pitch.
- **Within 25 and 50 cents** use all annotated voiced frames as their denominator. Missed voicing and octave mistakes both lose credit.
- **Median absolute cents** measures error where both the reference and analyzer report voicing. Read it alongside coverage.
- **False voicing** measures how often the analyzer emitted a pitch during an annotated unvoiced frame. Microphone bleed and vowel tails can contribute.
- **Onset precision and recall** compare acoustically detected attacks against the authors’ manually corrected note labels for the tenor section. Match each attack to at most one section note within 80 ms, in chronological order. Precision includes each extra detection in its denominator. Recall includes each missed entry in its denominator. F1 is the harmonic mean of precision and recall. The median timing error covers matched pairs only. A section’s onset may differ slightly from one singer’s onset.

## Measured results

| Recording | Duration | Reference voiced frames | Voiced coverage | Within 25 cents | Within 50 cents | Median absolute error when both voiced | False voicing |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| El Rossinyol, tenor 1 | 136.96 s | 11,377 | 96.06% | 95.65% | 95.91% | 0.94 cents | 1.43% |
| Niño Dios, tenor 2 | 103.87 s | 8,335 | 97.04% | 95.48% | 96.42% | 1.16 cents | 4.15% |
| Locus Iste, tenor 3 | 193.60 s | 13,738 | 98.97% | 98.35% | 98.73% | 0.84 cents | 9.15% |
| Niño Dios, tenor 4 | 103.86 s | 8,361 | 95.62% | 94.70% | 95.30% | 0.96 cents | 8.71% |

| Recording | Reference section notes | Detected attacks | Precision within 80 ms | Recall within 80 ms | Median matched error |
| --- | ---: | ---: | ---: | ---: | ---: |
| El Rossinyol, tenor 1 | 120 | 171 | 65.50% | 93.33% | 8.28 ms |
| Niño Dios, tenor 2 | 166 | 206 | 70.87% | 87.95% | 27.55 ms |
| Locus Iste, tenor 3 | 118 | 179 | 44.69% | 67.80% | 34.95 ms |
| Niño Dios, tenor 4 | 166 | 190 | 76.32% | 87.35% | 26.78 ms |

All four tracks produced more candidate attacks than the annotated section had notes. An unmatched candidate can come from revoicing or a change within a vowel. Accordingly, the phrase coach checks scored entrances and sustained singing through a rest. It offers no correction solely because of an unmatched acoustic attack.

### Five-note phrase replay

A separate self-consistency check takes consecutive groups of five complete labeled notes. It asks the phrase scorer to reproduce the individual singer’s annotated pitch center at each section onset, using the original samples. Each reference pitch is the median over the middle 60% of that note’s annotated duration. Fractional MIDI targets preserve the singer’s tuning. The 94 BPM setting selects the coach’s tolerance, while the annotated timestamps supply the actual beat positions. Phrases receive 150 ms of lead-in and 80 ms of tail when available.

The scorer accepted 17/24 windows from *El Rossinyol*, 21/33 from *Niño Dios* tenor 2, 5/23 from *Locus Iste*, and 15/33 from *Niño Dios* tenor 4. It returned uncertain on 21/113 windows. The baseline passed 63/113 and the revised scorer passed 58/113. For repeated-note decisions in this replay, fractional target pitches are rounded to the nearest written semitone. The production score already has integer MIDI pitches. A section onset and an individual onset can differ. A performer can also move through pitches within a sustained note. These conditions limit any inference about correction accuracy. On the *Locus Iste* stem, the low acceptance rate makes rhythm feedback particularly uncertain.

### Known errors in otherwise accepted windows

We altered the reference for the third note in each accepted window and replayed the original recording. Raising its target by a semitone isolates a pitch mismatch. Delaying its target by 180 ms while keeping the release fixed isolates an early entrance. Only notes lasting at least 360 ms enter the timing test. “Localized” means the scorer returned a correction in the expected category that named the changed note.

| Recording | Semitone errors localized / tested | Timing errors localized / tested | Timing errors that received a pass |
| --- | ---: | ---: | ---: |
| El Rossinyol, tenor 1 | 17/17 | 14/15 | 0 |
| Niño Dios, tenor 2 | 21/21 | 12/14 | 2 |
| Locus Iste, tenor 3 | 5/5 | 3/5 | 1 |
| Niño Dios, tenor 4 | 15/15 | 11/13 | 1 |

The four recordings come from one choir in one studio. Direct microphone latency, individual syllable boundaries, dynamics against a calibrated reference, and learning over time require separate tests.

## How the rhythm changes were selected

Candidate detection and musical grading have different error costs. Two candidate detectors were developed on *El Rossinyol* tenor 1. The two extra singers were downloaded as separate holdouts. We froze each detector before running it on its holdout, then kept the original candidate detector for production.

| Frozen candidate and holdout | Baseline / candidate precision | Baseline / candidate recall | Baseline / candidate F1 | Baseline / candidate self-targeted phrase passes |
| --- | ---: | ---: | ---: | ---: |
| Sustained pitch steps and smoothed amplitude valleys, Locus Iste tenor 3 | 44.69 / 52.48% | 67.80 / 62.71% | 53.87 / 57.14% | 6/23 / 1/23 |
| Suppress periodic vibrato excursions and brief detector dropouts, Niño Dios tenor 4 | 76.32 / 76.19% | 87.35 / 86.75% | 81.46 / 81.13% | 16/33 / 16/33 |

The first experiment improved raw F1 but overlooked entrances the phrase scorer needed. The second preserved phrase outcomes yet lost a matched attack on its held-out singer. The fourth singer sang a piece already represented by tenor 2. Neither held-out session measures independent choir sites or independent section annotations.

The released change affects the interpretation of a candidate at a written repeated pitch. A new syllable requires either a voicing gap or a dip and recovery in microphone level near the candidate. A same-pitch continuation on one vowel can stay connected. In a controlled test, the baseline passed one sustained A3 as four repeated *Hallelujah* syllables when the pitch oscillated ±82 cents at 4.5, 5.4 or 6.5 Hz. The revised scorer abstains in all three cases and accepts a continuously voiced test with three separate consonant-shaped level dips. Some genuine syllable changes produce little acoustic evidence in these two measurements. [Study of sung note boundaries and phoneme transitions](https://aclanthology.org/2021.nlp4musa-1.4/)

## Soprano, alto and bass on the released detector

Run `node scripts/voice-eval.mjs /path/to/research-cache --new-parts` for the three *El Rossinyol* individual recordings. Each singer has a separate corrected pitch contour and the corresponding section’s note annotations. Audio and annotations remain outside the release under the dataset’s research license.

| Singer | Seconds | Voiced coverage | Within 25 cents | Within 50 cents | Median absolute cents | False voiced | Onset precision / recall (80 ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Soprano 1 | 135.70 | 96.98% | 96.72% | 96.90% | 1.24 | 9.98% | 54.84% / 92.97% |
| Alto 1 | 135.37 | 97.87% | 96.48% | 96.91% | 1.05 | 5.20% | 60.23% / 92.98% |
| Bass 1 | 136.19 | 95.79% | 95.26% | 95.58% | 1.12 | 1.51% | 52.90% / 78.85% |

Unmodified five-note windows passed rhythm in 19/25 soprano, 10/22 alto and 5/20 bass trials. Among those accepted windows, all 34 injected semitone changes were localized. Injected timing changes were localized in 14/19, 8/10 and 2/5 respectively. Three soprano, one alto and two bass timing changes passed undetected. Pitch estimates tracked these singers well. Section-onset agreement and rhythm verdicts were substantially weaker. These measurements cover one recorded singer per new part, on different repertoire from Handel. The annotated recordings remain separate from the repeatable synthesized Handel browser journeys.
