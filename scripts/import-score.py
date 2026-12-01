#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.10"
# dependencies = ["mido==1.3.3"]
# ///
"""Regenerate the SATB practice data from Mutopia's published choral MIDI.

Run: uv run scripts/import-score.py
Optional offline input: uv run scripts/import-score.py --midi chorale-score.mid
The edition-specific track mapping comes from chorale-score.ly: four voices,
then two lyrics tracks (English and German) per voice in the same order.
"""
import argparse
import hashlib
import io
import json
import zipfile
from pathlib import Path
from urllib.request import urlopen

from mido import MidiFile

EDITION = "https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=459"
MIDI_ZIP = "https://www.mutopiaproject.org/ftp/HandelGF/hallelujah/hallelujah-mids.zip"
MIDI_SHA256 = "7cc9f2623f3a306f217c56f373b4e4330d040462484308136d20690b000fdaf5"
OUTPUT = Path(__file__).resolve().parents[1] / "public/score"
PARTS = {"soprano": (":Sop", 5), "alto": (":Alto", 7),
         "tenor": (":Tenor", 9), "bass": (":Bass", 11)}

# Each group begins at that voice's textual or motivic entry. An offset counts
# quarter beats from the barline; rests before an offbeat may be counted in.
DIVISIONS = {
    "soprano": [
        [(4, 0), (5, 3), (8, 0)],
        [(12, 0), (14, 3), (19, 3), (22, 0), (24, 3), (27, 2.5), (30, .5)],
        [(33, 2), (37, 3)],
        [(48, 2), (51, 2), (54, 0), (57, 2), (60, 1), (63, 2), (66, 1.5)],
        [(69, 2), (71, 2), (75, 1), (77, 1), (78, 1.5), (81, 2)],
        [(85, 2), (88, 2), (90, 1), (92, 3)],
    ],
    "alto": [
        [(4, 0), (5, 3), (8, 0)],
        [(12, 0), (14, 3), (17, 0), (19, 3), (23, 3), (25, 0), (29, 0), (31, 2.5)],
        [(33, 2), (37, 3)],
        [(46, 0), (48, 2.5), (51, 2), (54, 0), (58, 1), (61, 1), (64, 1)],
        [(67, 2), (70, 2), (74, 2), (77, 1), (78, 3), (81, 2)],
        [(85, 2), (88, 1), (90, 1), (92, 3)],
    ],
    "bass": [
        [(4, 0), (5, 3), (8, 0)],
        [(12, 0), (14, 3), (17, 0), (19, 3), (24, 1), (25, 0), (27, 3), (29, 1)],
        [(33, 2), (37, 3)],
        [(41, 1.5), (45, 2.5), (47, 3), (52, 1), (55, 1), (58, 1), (61, 1), (64, 1)],
        [(67, 2), (69, 1.5), (72, 2), (74, 2), (77, 1), (78, 1.5), (81, 2)],
        [(85, 1.5), (88, 1), (90, 1), (92, 3)],
    ],
}
SECTION_NAMES = ["Opening Hallelujahs", "For the Lord God omnipotent reigneth",
                 "The kingdom of this world", "He shall reign and King of Kings",
                 "Overlapping proclamations", "Final entries and cadence"]

# The English verse in alto.ly itself switches languages four times.
# Novello pp. 153–156 prints these seven English syllables at the same attacks.
def english_alto(notes):
    syllables = [note for note in notes if note["lyric"] != "—"]
    for bar in (51, 67, 81, 83):
        start = next(i for i, n in enumerate(syllables) if n["beat"] == (bar-1)*4+2)
        call = syllables[start:start+7]
        assert [n["lyric"] for n in call] == "Herr der Herrn, der Wel ten Gott,".split()
        for note, word in zip(call, "King of Kings, and Lord of Lords.".split(), strict=True):
            note["lyric"] = word

# The bar number is printed in the source. Offsets count quarter notes from
# its downbeat. A pickup gets its actual place within the bar. Ends come
# from the last sounding note so singers need not wait through orchestral rests.
ENTRIES = [
    (4, 0, "Opening Hallelujahs"),
    (5, 3, "The quick Hallelujahs"),
    (8, 0, "Hallelujahs on C♯"),
    (12, 0, "For the Lord God omnipotent reigneth"),
    (14, 3, "Answer to the first proclamation"),
    (17, 0, "For the Lord, a fourth higher"),
    (19, 3, "Answer on G and F♯"),
    (22, 1, "Hallelujahs across the barline"),
    (25, 0, "For the Lord and the answering calls"),
    (29, 0, "For the Lord and the cadence"),
    (33, 2, "The kingdom of this world"),
    (37, 3, "The kingdom of our Lord"),
    (43, 2, "And He shall reign"),
    (46, 2, "And He shall reign, second entry"),
    (49, 2, "And He shall reign, third entry"),
    (52, 1, "For ever over E"),
    (55, 1, "For ever over E again"),
    (58, 1, "For ever over D"),
    (61, 1, "For ever over B"),
    (64, 1, "For ever over C♯"),
    (67, 1, "King of Kings"),
    (70, 0, "And He shall reign, overlapping entries"),
    (74, 2, "King of Kings, sustained notes"),
    (78, 1, "And He shall reign, for ever"),
    (81, 1, "King of Kings, short calls"),
    (85, 2, "And He shall reign, final entry"),
    (88, 1, "For ever and ever"),
    (90, 1, "The closing Hallelujahs"),
    (92, 2, "The final Hallelujah"),
]


def source_bytes(file):
    if file:
        raw = file.read_bytes()
    else:
        with urlopen(MIDI_ZIP, timeout=30) as response:
            with zipfile.ZipFile(io.BytesIO(response.read())) as archive:
                raw = archive.read("chorale-score.mid")
    if hashlib.sha256(raw).hexdigest() != MIDI_SHA256:
        raise ValueError("MIDI differs from Mutopia-2015/01/17-459. Verify the edition first.")
    return raw


def timed_events(track):
    tick = 0
    for event in track:
        tick += event.time
        yield tick, event


def read_voice(midi, voice, lyric_track):
    lyrics = {tick: event.text for tick, event in timed_events(midi.tracks[lyric_track])
              if event.type == "lyrics"}
    track = next(track for track in midi.tracks if track.name == voice)
    notes = []
    sounding = None
    for tick, event in timed_events(track):
        if event.type not in {"note_on", "note_off"}:
            continue
        if event.type == "note_on" and event.velocity > 0:
            if sounding is not None:
                raise ValueError(f"Overlapping notes on {voice} at tick {tick}")
            sounding = (tick, event.note)
        else:
            if sounding is None or sounding[1] != event.note:
                raise ValueError(f"Unmatched release on {voice} at tick {tick}")
            start, pitch = sounding
            notes.append({
                "beat": start / midi.ticks_per_beat,
                "duration": (tick - start) / midi.ticks_per_beat,
                "midi": pitch,
                "lyric": lyrics.pop(start, "—"),
            })
            sounding = None
    if sounding is not None or lyrics:
        raise ValueError("Unclosed note or lyric with no attack")
    return notes


def phrase_text(notes):
    # LilyPond's MIDI lyrics omit the engraving's syllable-join markers.
    # These are the word-internal syllables in this edition's English underlay.
    suffixes = {"le", "lu", "jah", "ni", "po", "tent", "eth", "dom", "come", "er"}
    words = []
    for note in notes:
        lyric = note["lyric"]
        if lyric == "—":
            continue
        syllable = lyric.rstrip(".,!").lower()
        joins_for = syllable == "ev" and words and words[-1].lower() == "for"
        if syllable in suffixes or joins_for:
            words[-1] += lyric
        else:
            words.append(lyric)
    return " ".join(words)


def practice_phrases(notes, entries):
    starts = [(bar - 1) * 4 + offset for bar, offset, _ in entries]
    phrases = []
    for index, (bar, _, title) in enumerate(entries):
        start = starts[index]
        stop = starts[index + 1] if index + 1 < len(starts) else float("inf")
        material = [n for n in notes if start <= n["beat"] < stop]
        last = material[-1]
        end = last["beat"] + last["duration"]
        if end > stop:
            raise ValueError(f"Phrase boundary cuts a sounding note in {title}")
        text = phrase_text(material)
        if not title:
            incipit = next((label for label in (
                "Hallelujah", "For the Lord God", "The kingdom of this world",
                "The kingdom of our Lord", "And He shall reign", "King of Kings",
                "And Lord of Lords", "Forever and ever", "Forever")
                if text.lower().startswith(label.lower())), text.rstrip(".,!"))
            title = f"Bar {bar} · {incipit}"
        phrases.append({"title": title, "startBeat": start, "endBeat": end, "text": text})
    return phrases


def build(midi, part):
    notes = read_voice(midi, *PARTS[part])
    if part == "alto":
        english_alto(notes)
    entries = ENTRIES if part == "tenor" else [
        (bar, offset, None) for group in DIVISIONS[part] for bar, offset in group]
    # The printed tenor.ly includes this fermata; MIDI supplies only the written duration.
    notes[-1]["fermata"] = True
    score = {
        "pieceId": "handel-hallelujah",
        "partId": part,
        "title": "Hallelujah Chorus",
        "composer": "George Frideric Handel",
        "work": "Messiah, HWV 56",
        "beatsPerBar": 4,
        "beatUnit": 4,
        "sourceTempo": 120,
        "totalBeats": 376,
        "source": {
            "edition": "Mutopia-2015/01/17-459",
            "typesetter": "Joshua Koo",
            "url": EDITION,
            "license": "Public domain",
            "sheetMusic": ("hallelujah-tenor.pdf" if part == "tenor"
                           else f"hallelujah-{part}-marked.pdf"),
        },
        "phrases": practice_phrases(notes, entries),
        "notes": notes,
    }
    if part != "tenor":
        sections = []
        for group, title in zip(DIVISIONS[part], SECTION_NAMES, strict=True):
            first = sections[-1][1] + 1 if sections else 1
            sections.append([first, first + len(group) - 1, title])
        split = sections[2][1]
        score.update(sections=sections, longRuns=[
            [1, split, "Opening through “of His Christ”"],
            [split + 1, len(entries), "Imitative entries through the final cadence"]])
    return score


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--midi", type=Path, help="Path to the original chorale-score.mid")
    parser.add_argument("--part", choices=PARTS)
    parser.add_argument("--output", type=Path, help="Single-part output (defaults to tenor)")
    args = parser.parse_args()
    midi = MidiFile(file=io.BytesIO(source_bytes(args.midi)))
    parts = [args.part or "tenor"] if args.part or args.output else PARTS
    for part in parts:
        path = args.output or OUTPUT / f"hallelujah-{part}.json"
        path.write_text(json.dumps(build(midi, part), indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
