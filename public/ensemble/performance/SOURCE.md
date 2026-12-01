# Concert recording

*Hallelujah*, no. 44 from George Frideric Handel’s *Messiah*, HWV 56. Performed by the MIT Concert Choir under William C. Cutter. Wikimedia Commons gives the recording date as May 20, 2003, credits Raul654 for the Ogg conversion, and credits Themfromspace for the published applause trim and fade. Handel It distributes the Commons Ogg unchanged. [Recording and revision history](https://commons.wikimedia.org/wiki/File:Handel_-_messiah_-_44_hallelujah.ogg) · [Archived MIT Free Music collection](https://web.archive.org/web/20050206203951/hebb.mit.edu/FreeMusic/MIT_Music/Handel/)

The recording is licensed under [Creative Commons Attribution-ShareAlike 2.0 Generic](https://creativecommons.org/licenses/by-sa/2.0/). The 3,388,072-byte original has SHA-1 `e9cd5767a2b480c9554bda1c6449ff679789ec24`. [Download the original Ogg](https://upload.wikimedia.org/wikipedia/commons/c/ce/Handel_-_messiah_-_44_hallelujah.ogg)

## Listening cues

`phrases.json` contains one playback window in seconds for each of the 29 tenor phrases, in score order. The independent soprano, alto and bass phrase boundaries index the same recording through `soprano.json` (29), `alto.json` (30) and `bass.json` (32). The first cue begins 7.62 seconds into the recording, just ahead of the choir’s opening entrance. The final cue includes the pause before the last *Hallelujah* and ends at 221.25 seconds as the hall resonance fades. Adjacent windows overlap slightly to preserve consonants and releases. The performance keeps the conductor’s original tempo and phrasing.

Two offline alignments compare the recording with the score. One matches pitch-class profiles across all twelve parts. The other matches the low-frequency spectrum against cello, bassoon and bass voice while preserving pitch register. The largest disagreement at the 58 tenor phrase edges was 0.60 seconds. Each window includes the earlier predicted start and later predicted end, plus 0.30 seconds of context on each side. These are listening cues for the complete ensemble. Singer grading uses the written score and the app’s own count-in.

The separately published English captions provided six independent landmarks, including the choir’s first entry (8 s), the contrasting kingdom section (77 s), and the final *Hallelujah* (211 s). The full-score map placed these at 7.92 s, 76.80 s and 211.28 s. The captions have whole-second resolution. The spectra and signal levels also show the final rest before the re-entry and the decay before audience applause. [Commons English timed captions](https://commons.wikimedia.org/wiki/TimedText:Handel_-_messiah_-_44_hallelujah.ogg.en.srt)

Run `uv run scripts/align-performance.py` with FFmpeg available to reproduce the cues from the bundled Ogg and score catalogs. The cue files accompany the recording under the same [CC BY-SA 2.0 license](https://creativecommons.org/licenses/by-sa/2.0/).
