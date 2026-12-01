# Handel It

Learn the soprano, alto, tenor or bass line of Handel’s *Hallelujah* from *Messiah*, one musical phrase at a time. Audio processing runs on the singer’s device. [Open the rehearsal room](https://aithnography.github.io/choirbench/)

## Your first five minutes

1. Choose your **Voice part**. For this example, choose **Tenor**, then **Opening Hallelujahs**, bars 4–5. The tenor staff opens with the lyrics under the notes. Tap the first note to hear the top-line F♯ at sounding pitch. Tap the quarter rest to see where to count the silence. Choose **Hear phrase** to follow the written notes in time.
2. Choose **Sing phrase**. Stay quiet for the room check, take the starting pitch, then sing after four clicks. In **Pitch**, watch the center of a held vowel and read the single correction after the phrase.
3. Once the pitches settle, choose **Rhythm**. Keep the same tempo. Give each “le”, “lu”, and “jah” its own entry. Choose **Practice this figure** after a missed entrance, or select a written note and choose **Practice around this note**. Echo the short model at a slower tempo, sing the figure from memory at your original tempo, then return to the whole phrase.
4. Choose **Dynamics → Written score**. Select **Set my p, f, ff** and sing the three levels comfortably at the same pitch and mic distance. The opening is forte. In bar 33, sing the marked piano on “The kingdom of this world.” If the music moves beyond your calibrated register, the app offers another reference pitch. Select a dynamic on the staff to read its meaning.
5. Return two days after a whole-phrase rhythm or dynamics pass. **Review from memory** gives you the starting pitch and four clicks at your selected tempo and covers the staff and lyrics. A successful return brings that phrase back a week later. **Study with score** opens the music and offers the review again tomorrow. A successful hidden rhythm or dynamics take at 120 BPM or faster also earns a recall mark on up to two distinct days.

All four parts cover bars 1–94, with English underlay and a printable marked part. Soprano spans D4–A5 (29 phrases), alto G3–D5 (30), tenor D3–A4 (29), and bass G2–D4 (32). Select a voice or share a link with `?part=soprano`, `alto`, `tenor` or `bass`. The original address remembers the last voice and defaults to tenor on a new device. The edition's MIDI tempo is 120 BPM. The initial practice tempo is 88 BPM. [Score and provenance](public/score/SOURCE.md)

After a successful take, choose **Join phrases** to sing the transition into the next part of the music. Build from neighboring pairs to a musical section, a longer run, and the **Whole chorus**. Every size is also available directly under **Practice passage**. The full movement starts at 120 BPM, gives the first three bars to the orchestra, and runs through the final fermata. You can change its tempo. The staff follows the complete run, and each passage size keeps its own recall history.

For the tenor warm-up, open **Vocal exercises**. The guided set models a steady vowel, upward and downward glides, and five separately breathed scale notes in a comfortable key. You can also choose just one exercise. [Exercise player](https://aithnography.github.io/choirbench/exercises.html) · [What the singer studies measured](docs/vocal-exercises.md)

## Three ways to practice

- **Practice the entrance** plays the two bars immediately before your selected passage’s first sung note. Wear headphones, listen to the other parts, and enter on the first word. A missed entrance offers one pitch hint and a fresh attempt. The drill checks the first note and approximate beat. Full-phrase recall marks are earned separately.
- **Practice for 5 minutes** starts with a due passage that fits your tempo, or your current phrase on a fresh device. It picks a recurring written-note correction for a slow echo and finishes by asking you to sing through the spot from memory in two joined phrases. Repeat a step or choose the next one. The timer reserves time for the join, pauses when you switch tabs, and lets an ongoing take finish.
- Select **Enable local take replay** before singing. After a take, tap the highlighted note or choose a bar under **Compare a bar** to hear the model followed by your own singing at the original tempo and level. **Discard take** clears it immediately. A new graded take, passage change, or reload also clears the audio.

## Sing with the ensemble

Open **Backing tracks** and **Play mix**. Start with your line alone, add another singer to hear the counterpoint, then choose **Everyone except** your voice and supply the missing line yourself. Each of the four choir parts and eight orchestral parts has its own switch. A part joins on the current beat even if you turn it on halfway through a held note. The selected tempo applies to every part. **Sing phrase** and **Review from memory** use the microphone with the backing silent.

The choir layers use recordings of human singers on “ah.” To hear the English text in context, choose **Hear this phrase in concert** for an excerpt from the MIT Concert Choir’s performance at William C. Cutter’s tempo. [Choir samples](public/ensemble/voices/SOURCE.md) · [Orchestral samples](public/ensemble/instruments/SOURCE.md) · [Concert recording](public/ensemble/performance/SOURCE.md)

## How it works

- Rust compiled to SIMD WebAssembly runs a YIN-derived periodicity estimator in a Web Audio AudioWorklet. At 48 kHz the acoustic window is about 43 ms. The analyzer emits a timestamped observation every 10 ms. Reference tones and count-ins use the audio clock.
- The singer gets one priority correction per take. Pitch comes first. Rhythm adds relative entrance, release and rest checks. Dynamics compares written levels with your own vocal references when the browser confirms that mic processing is off. Optional held-vowel exercises teach a steady tone, crescendo, or taper. Live visual cues can be hidden.
- Everything is static. Microphone audio stays on the device. Optional bar replay keeps the most recent take in tab memory. The browser saves rehearsal settings, review dates, marks, and written note positions for recurring corrections.
- Each part supplies its own notes, engraved staff, phrase boundaries, markings and rehearsal history. Changing voice ends the current take or playback. [Design and scoring thresholds](docs/design.md)

## Run locally

Use a current browser with Web Audio, AudioWorklet, WebAssembly SIMD, and microphone support. The end-to-end journeys run in Chromium and WebKit. Serve from HTTPS or localhost. The app needs no installation or build step to serve the checked-in public directory.

```sh
npm start
# Open http://127.0.0.1:4173
```

## Test and rebuild

With Node 22 or later:

```sh
npm ci
npm test
npm run bench
npx playwright install chromium
npm run test:browser
```

For WebKit, run `npx playwright install webkit` and `npm run test:browser -- --browser=webkit`. Set `CHOIRBENCH_URL` to test a deployed copy. To use an installed Chromium browser, set `CHROME_BIN` to its executable. To rebuild the shipped detector, install Rust with rustup, then run `sh scripts/build-dsp.sh`. The toolchain and target are pinned in `rust-toolchain.toml`. To regenerate the score data, run `uv run scripts/import-score.py`. To engrave the staves from the original notation, run `uv run scripts/engrave-staves.py`.

The tests run synthesized singer audio through the shipped detector. The browser journeys drive actual controls and route independent PCM through a MediaStream and the production AudioWorklet. A separate evaluation uses recordings and independently corrected annotations for all four voice types. [Measured results](docs/validation.md) · [Recorded-voice evaluation and reproduction](docs/voice-evaluation.md)

## License

MIT for the software. The markings from Ebenezer Prout’s 1902 Novello edition and the note text from Joshua Koo’s Mutopia edition are public domain. The engraved SVGs include Leipzig music glyphs under the [SIL Open Font License](public/score/staves/Leipzig-OFL.txt). The optional evaluation downloads third-party CC BY-NC audio and annotations separately. [Software license](LICENSE) · [Score credit](public/score/SOURCE.md) · [Evaluation data terms](https://doi.org/10.5281/zenodo.2649950)

The packaged choir samples use CC BY 4.0, the orchestral samples use CC0, and the concert recording uses CC BY-SA 2.0. [VocalSet and epic-choir attribution](public/ensemble/voices/SOURCE.md) · [VSCO 2 credits](public/ensemble/instruments/SOURCE.md) · [MIT performance attribution](public/ensemble/performance/SOURCE.md)
