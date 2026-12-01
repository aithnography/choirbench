# Tenor practice design

## Musical objective

A tenor should be able to hear an entrance, imagine it internally, sing it at a manageable tempo, correct one specific thing, and return later to retrieve the passage from memory. Each passage is available immediately. The singer chooses where to work. Two small recall marks measure successful returns to one phrase.

Duke, Simmons and Cash observed 17 advanced pianists learning a short passage. Their analysis connects effective practice with locating errors, working them out, and managing tempo. We borrow that practice sequence for choir and leave the singer in charge of repetition. Berglin, Pfordresher and Demorest directly studied adult poor-pitch singing. Their visual-feedback condition provided a reference for the relationship between sung and target pitch. Choirbench offers that reference early and makes it removable for recall. The studies inform the design. Choirbench’s thresholds and mastery rules are engineering and teaching choices. [Duke, Simmons & Cash](https://doi.org/10.1177/0022429408328851) · [Berglin, Pfordresher & Demorest](https://doi.org/10.1177/03057356211026730)

## What a rehearsal contains

| Step | Singer’s task | What the tool does |
| --- | --- | --- |
| Hear | Listen once or take only the opening pitch. | Synthesizes the selected tenor phrase in concert pitch, preserving rests, note changes and rearticulations. Follows noteheads and rests on the engraved tenor staff. Selecting a note plays it at the chosen tempo. For a tie, either head plays the complete hold with one attack. Selecting a clef, key signature, rest, tie, slur, time signature or fermata explains the symbol in context. |
| Imitate | Sing with a four-beat count-in and optional visual guide. | Measures a short quiet-room sample, plays the cue and clicks, then listens with the guide audio silent. |
| Locate | Identify one thing to change. | Reports a syllable, sounding note and bar where available. An unclear signal produces an indeterminate result. |
| Repair | Slow down, replay or repeat the phrase. | Plays a short figure around the marked note at about 80% tempo, rounded to the nearest 4 BPM with a 48 BPM floor. After an echo, the singer retrieves the figure at the original tempo before returning to the full phrase. Only the full phrase qualifies for recall marks. |
| Retrieve | Hide the guide, sing in time, then return another day. | Records up to two distinct successful recall days per piece, part and phrase at source tempo or faster. |

The score preserves rests within phrases, changes of pitch on one vowel, written ties, and rearticulations on the same pitch. For example, “Kings” in bars 75–76 holds D4 over a barline before “and” begins on D4 again. The singer determines the final fermata release. [Edition and import](../public/score/SOURCE.md)

## Signal and feedback

The optional **Your pitch** view overlays confident voiced samples on the sounding target. It aligns the take to the same relative pulse used for scoring and breaks the line when voicing disappears. It holds pitch observations from the latest take in memory.

**Capture.** Request mono microphone input with gain control, noise suppression and echo cancellation off. Read back the settings. Missing confirmation still permits pitch and rhythm and makes the dynamics verdict indeterminate. Never monitor the input through the speakers. A room check, starting note, count-in and fixed practice period are distinct audio-clock intervals. The guide finishes before the take. A loud external singer or external playback can still be mistaken for the intended voice.

**Pitch.** A 63-tap low-pass decimator feeds an approximately 12 kHz analysis stream. For each 10 ms hop the Rust kernel evaluates a centered cumulative-mean normalized difference function, takes the first sufficiently periodic trough, and interpolates the period. Four-lane SIMD accelerates the inner sum. The scorer considers the settled, voiced portion of each note. It compares against sounding target frequency, reports a whole-octave displacement explicitly, and uses note-center and spread checks to tolerate moderate vibrato. The practice band is ±35 cents against equal temperament. Choir tuning against a live chord can call for a different target. [YIN paper](https://pubmed.ncbi.nlm.nih.gov/12002874/) · [AudioWorklet architecture](https://developer.chrome.com/blog/audio-worklet-design-pattern/)

**Rhythm.** Candidate beginnings come from voiced entrances, persistent pitch steps, and local amplitude valleys followed by recovery. A monotonic alignment pairs candidates to the score while allowing extras and omissions. Estimate one common timing offset within roughly ±300 ms, then judge local timing against the singer’s established pulse. Absolute first-entrance latency is left ungraded. The beat-relative tolerance is bounded between 65 and 115 ms. Short internal gaps, consonants and smooth melismas need different treatment. The scorer checks substantive gaps inside long holds, early releases, and voice continuing through rests. An unresolved same-pitch articulation gets an uncertainty message. A single extra candidate inside a note carries no penalty on its own.

**Dynamics.** Choose a steady, growing, or tapering sound on the phrase’s longest eligible held vowel. Compare interior voiced level samples from that same note. A steady exercise allows a 4 dB central range. Directional exercises require at least a 3 dB change between the median of the early and late portions. A fixed mic position matters. The readout measures relative recorded level. The source has no tenor dynamics marks, and the app makes no diction, timbre, absolute loudness, or vowel-modification judgment.

**Fast path.** Device samples enter an AudioWorklet in browser-sized quanta. The decimator, delay lines and SIMD difference kernel use preallocated memory. A small observation object crosses to the UI at 100 Hz. The UI smooths its pitch indicator and refreshes its numeric reading at 20 Hz, showing the first voiced frame of a new target immediately. The analysis-center timestamp includes filter delay. Reference scheduling never depends on DOM render timing. The app releases the microphone on stop, completion, track loss, or page hiding. It stores no PCM.

## Independent design review

Anthropic Claude Fable 5.2 reviewed the plan before implementation and reviewed the revision to the rehearsal loop. Its recommendations shaped confidence-based abstention, explicit octave feedback, relative rhythm, microphone setting verification and sample-counter timing. For a difficult figure, it recommended moving from a modeled slow echo to an unguided attempt at the singer’s chosen tempo before reinserting the figure into its phrase. The current tool grades relative pulse. Fable recommended loopback calibration to assess absolute entrance timing, and device and singer trials are listed in the validation guide.

## Adding a voice next

1. Supply the new part from a suitable edition. Preserve the sounding octave, ties, rests, underlay, source tempo and fermatas. The shipped tenor importer is specific to this edition.
2. Add its score and engraved part to a small piece/parts manifest, then connect a part selector to the existing score loader. The phrase, reference player and scoring functions accept part data. Recall keys already include piece and part.
3. Validate the new vocal range against the detector’s roughly 62–780 Hz search band. Extend and benchmark the range as required, especially for low bass or high soprano. Check every note against an independent reading of the engraving, then add recorded-voice and browser journeys for the new part before exposing it.
