# Handel’s Hallelujah, tenor

George Frideric Handel composed *Messiah*, HWV 56. Joshua Koo typeset this edition and placed it in the public domain. The supplied PDF is the original A4 tenor score, including its engraving credits. [Mutopia-2015/01/17-459](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=459)

The JSON contains the complete sounding tenor line in D major, bars 1–94. Positions and lengths count quarter notes from the start of the movement. The tenor enters at beat 12 in bar 4. Rest time is the gap between notes. A tied note has one attack. A dash marks a change of pitch on the preceding syllable. “Hal / le / lu / jah!” uses the English underlay of the edition. The written final A3 lasts four beats and carries a fermata. The MIDI rendering uses 120 quarter notes per minute. The rehearsal phrases and their labels are editorial. The edition supplies no dynamics in the tenor part.

## Rebuild the data

Run `uv run scripts/import-score.py` from the repository. The importer downloads the public-domain choral MIDI, checks its SHA-256, and reads the named tenor track and time-aligned English lyric track. To rebuild offline with a previously downloaded copy, use `uv run scripts/import-score.py --midi path/to/chorale-score.mid`. The app reads the checked-in JSON and PDF directly. [Original MIDI collection](https://www.mutopiaproject.org/ftp/HandelGF/hallelujah/hallelujah-mids.zip) · [Original engravings](https://www.mutopiaproject.org/ftp/HandelGF/hallelujah/hallelujah-lys.zip) · [Original PDFs](https://www.mutopiaproject.org/ftp/HandelGF/hallelujah/hallelujah-a4-pdfs.zip)

During import verification, all 387 pitch, onset, and duration triples were checked against a separate reading of the LilyPond tenor notation. The MIDI places 372 English syllables; 15 additional notes continue a vowel. The LilyPond lyrics input contains one surplus “Hallelujah!” after the final printed syllable. The delivered score follows the actual sung notes.
