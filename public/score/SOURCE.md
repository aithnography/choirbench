# Handel’s Hallelujah, SATB

George Frideric Handel composed *Messiah*, HWV 56. Joshua Koo typeset this edition and placed it in the public domain. The archive includes the original A4 tenor score with its engraving credits. Each voice links to a three-page marked part with its own Novello dynamics. [Mutopia-2015/01/17-459](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=459)

The four JSON files contain the individual sounding lines in D major, bars 1–94. Positions and lengths count quarter notes from the start of the movement. The tenor enters at beat 12 in bar 4. Rest time is the gap between notes. A tied note has one attack. A dash marks a change of pitch on the preceding syllable. “Hal / le / lu / jah!” uses the English underlay of the edition. Each final chord tone lasts four written beats and carries a fermata. The MIDI rendering uses 120 quarter notes per minute. The rehearsal phrases and their labels are editorial. Mutopia supplies the notes and underlay. The rehearsal part adds the respective vocal dynamics from Novello’s 1902 vocal score.

## Printed tenor dynamics

Ebenezer Prout’s edition of *The Messiah* (Novello, London, 1902, plate 8332) prints seven loudness markings on the tenor staff in No. 44, pp. 149–157. The Sibley Music Library identifies the source as public domain. In the preface (p. v), Prout explains that he supplied some dynamics in addition to Handel’s. Each entry in `tenor-dynamics.json` identifies the printed page and original beat. [Library record](https://urresearch.rochester.edu/institutionalPublicationPublicView.action?institutionalItemVersionId=17090) · [Original marked SATB score, p. 149](https://urresearch.rochester.edu/fileDownloadForInstitutionalItem.action?itemFileId=54135&itemId=17352#page=159) · [Printable marked tenor part](hallelujah-tenor-marked.pdf)

| Bar | Quarter beat in bar | Lyric | Mark | Printed page |
| --- | --- | --- | --- | --- |
| 4 | 1 | Hal- | f | 149 |
| 33 | 4 | The | (p) | 152 |
| 37 | 4 | the | f | 152 |
| 43 | 4 | and | f | 152 |
| 67 | 3 | King | ff | 155 |
| 70 | second half of beat 1 | and | f | 155 |
| 74 | 3 | King | ff | 155 |

The parentheses around the piano entrance reproduce the print. The most recent mark continues until the next one. An isolated phrase shows a carried level in square brackets, for example `[f]`. The continuous score shows the original changes and repeated indications at their written positions. The tenor staff contains no hairpins or sforzando indications in this movement. [Piano passage, p. 152](https://urresearch.rochester.edu/fileDownloadForInstitutionalItem.action?itemFileId=54135&itemId=17352#page=162) · [Forte and fortissimo exchanges, p. 155](https://urresearch.rochester.edu/fileDownloadForInstitutionalItem.action?itemFileId=54135&itemId=17352#page=165)

## Independent vocal-staff audit

All 94 bars in each new part were compared with Koo’s engraved part and Prout’s SATB pages 149–157. The importer reads the MIDI. The engraver independently reads pitches, rests, ties, rhythmic values, slurs, beams and lyric syllable positions from the written sources, then asserts equality of every sounding pitch, attack, duration and assigned syllable. Positions below use quarter-note beats numbered 1–4 in the printed bar.

| Voice | Sounding range | Clef | Attacks | New syllables | Vowel continuations | Practice phrases | Final pitch |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- |
| Soprano | D4–A5 | Treble | 312 | 298 | 14 | 29 | D5 |
| Alto | G3–D5 | Treble | 367 | 348 | 19 | 30 | F♯4 |
| Tenor | D3–A4 | Octave treble | 387 | 372 | 15 | 29 | A3 |
| Bass | G2–D4 | Bass | 411 | 403 | 8 | 32 | D3 |

Prout prints **f** at 4.1 (p. 149), **(p)** at 33.4 and **f** at 37.4 (p. 152) in each of these three voices. The remaining marks differ by staff. Each cell gives bar, beat and printed page.

| Voice | Repeated f | ff | f | ff |
| --- | --- | --- | --- | --- |
| Soprano | 48, beat 4 (153) | 66, beat 2½ (155) | 69, beat 3½ (155) | 75, beat 2½ (155) |
| Alto | 46, beat 2 (153) | 67, beat 3 (155) | 70, beat 3½ (155) | 74, beat 3 (155) |
| Bass | 41, beat 2½ (152) | 67, beat 3 (155) | 69, beat 2½ (155) | 74, beat 3 (155) |

No hairpins appear on these vocal staves. Levels carry through unmarked bars and rests. Parentheses reproduce Prout’s print and square brackets indicate a carried rehearsal level. Koo’s alto English verse switches to German in bars 51, 67, 81 and 83. The rehearsal part uses Prout’s “King of Kings, and Lord of Lords” on the same seven attacks in each place. The editions also differ in places such as the soprano hold across bars 52–53. Sounding lengths and ties follow Koo throughout. Extra lyric tokens past the last sung syllable produce no extra notes. [Soprano PDF](hallelujah-soprano-marked.pdf) · [Alto PDF](hallelujah-alto-marked.pdf) · [Bass PDF](hallelujah-bass-marked.pdf)

## Rebuild the data

Run `uv run scripts/import-score.py` from the repository. The importer downloads the public-domain choral MIDI, checks its SHA-256, and reads each named voice track and its time-aligned lyric track. To rebuild offline with a previously downloaded copy, use `uv run scripts/import-score.py --midi path/to/chorale-score.mid`. The app reads the checked-in JSON and PDF directly. [Original MIDI collection](https://www.mutopiaproject.org/ftp/HandelGF/hallelujah/hallelujah-mids.zip) · [Original engravings](https://www.mutopiaproject.org/ftp/HandelGF/hallelujah/hallelujah-lys.zip) · [Original PDFs](https://www.mutopiaproject.org/ftp/HandelGF/hallelujah/hallelujah-a4-pdfs.zip)

During import verification, all 387 pitch, onset, and duration triples were checked against a separate reading of the LilyPond tenor notation. The MIDI places 372 English syllables; 15 additional notes continue a vowel. The LilyPond lyrics input contains one surplus “Hallelujah!” after the final printed syllable. The delivered score follows the actual sung notes.

## Rebuild the practice staves

Run `uv run scripts/engrave-staves.py` to engrave the complete SATB set. The original tenor paths stay in `public/score/staves/` and `systems/`. Each new voice has corresponding directories under its part name. Verovio 6.4.1 is a pinned, development-only Python dependency. With it installed, engraving runs offline. The tenor source is the public-domain `tenor.ly` from the same Mutopia edition, kept verbatim at `scripts/engrave-source.ly`. The three companion originals are `scripts/soprano.ly`, `scripts/alto.ly` and `scripts/bass.ly`. The engraver preserves written rhythms, rests, ties, manual beams, slurs, lyric syllables, key signature, octave treble clef, and final fermata. The excerpts begin and end at the practice boundaries and retain their original measure numbers. [Verovio, LGPL v3](https://github.com/rism-digital/verovio) · [Leipzig glyphs, SIL Open Font License](staves/Leipzig-OFL.txt)

Each standalone SVG contains inlined glyph paths. Its numbered filename is the one-based phrase index. Within the SVG, each `g.note` carries the absolute attack in `data-beat` and its written segment onset and length in `data-written-beat` and `data-written-duration`. All three use quarter-note units. Tied heads keep the original attack so one held note can light across a barline. The descendant `.notehead` follows CSS `color` and supplies the glyph geometry. A measure has `data-bar`; `.syl` marks engraved lyrics and `.barLine` marks a barline.

The additional SVGs in `systems/` include the inter-phrase rests for joined practice and the full movement. Run `node scripts/print-marked-tenor.mjs <part>` (soprano, alto, tenor or bass) after installing the project's Playwright Chromium to rebuild the three-page marked part PDF. It uses continuous score layout, original printed dynamics and all 94 measures. The PDF credits both source editions.
