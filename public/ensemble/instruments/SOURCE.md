# Hallelujah orchestral parts

These eight independent parts follow Joshua Koo’s public-domain Mutopia edition of Handel’s *Messiah*, HWV 56. The full score groups both trumpets on one staff. The quartet of string staves contains two distinct violin lines. Oboes and bassoons each have one staff, and the timpani have two pitches, A and D. The instrument recordings are samples used to play those written lines. [Mutopia edition](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=459) · [Full-score MIDI collection](https://www.mutopiaproject.org/ftp/HandelGF/hallelujah/hallelujah-mids.zip) · [LilyPond sources](https://www.mutopiaproject.org/ftp/HandelGF/hallelujah/hallelujah-lys.zip)

| Part | Notes | First beat |
| --- | ---: | ---: |
| Violin I | 503 | 0 |
| Violin II | 554 | 0 |
| Viola | 507 | 0 |
| Cello | 467 | 0 |
| Oboes | 312 | 12 |
| Bassoons | 445 | 0 |
| Trumpets | 439 | 55.5 |
| Timpani | 223 | 55.5 |

Beat zero is the first downbeat. The 94 bars cover 376 quarter-note beats. Each note has an absolute start beat, duration, sounding MIDI pitch, and source attack velocity. Original silent passages are gaps between events. The final chord starts at beat 372. The importer validates every sounding tenor note in the combined score against the reference used to grade singers. It also compares the pitches, attacks and releases of all four string lines with the edition’s separately published string-score MIDI.

## Recordings and playback

The samples come from VS Chamber Orchestra Community Edition. Sam Gossner and Simon Dalzell recorded the instruments. Elan Hickler (Soundemote) cut the original samples. Their release uses the CC0 1.0 Universal public-domain dedication. The upstream sample filenames and commit are pinned in the build script. MIDI key centers follow the library’s SFZ mappings. [Recordings and credits](https://github.com/sgossner/VSCO-2-CE/tree/440300901dfe9275fd84e0b7763af1f8443ae62e) · [SFZ mappings](https://github.com/sgossner/VSCO-2-CE/tree/6dd651d55dde97fd4028699be9d4481f26917891) · [CC0 dedication](CC0.txt)

The bank contains 37 edited mono PCM recordings at 24 kHz. Violin I and II share the recorded violin section. Each pitched instrument has several roots across its written range; the largest shift for a score note is three semitones. The builder removes preroll, retains the recorded attack, and crossfades the end of each sustained sample into its loop. The two pitched timpani strikes use their natural decays and are retuned using the first three drumhead modes. Each instrument keeps its own timbre and independent score. The mixer uses relative rehearsal levels.

The runtime takes a sample’s nearest MIDI root, shifts it by the written interval, and loops sustained instruments between the published times in seconds. Audio URLs are relative to the public web root. Long rests before a part enters are intentional, including the first 13 bars for trumpets and timpani.

## Rebuild

```sh
uv run scripts/build-instruments.py --cache "${XDG_CACHE_HOME:-$HOME/.cache}/choirbench-instruments"
```

The cache holds upstream WAVs and the small MIDI ZIP. The importer pins the full-score SHA-256 and checks the expected note count on each track, paired attacks and releases, the 376-beat duration, the alignment of all 387 tenor reference notes, and the separately exported string staves. The generated manifest and small browser-ready WAVs are checked in. A browser needs no build tools.
