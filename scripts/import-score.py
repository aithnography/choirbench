#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.10"
# dependencies = ["mido==1.3.3"]
# ///
"""Regenerate the tenor practice data from Mutopia's published choral MIDI.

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
OUTPUT = Path(__file__).resolve().parents[1] / "public/score/hallelujah-tenor.json"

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


def practice_phrases(notes):
    starts = [(bar - 1) * 4 + offset for bar, offset, _ in ENTRIES]
    phrases = []
    for index, (_, _, title) in enumerate(ENTRIES):
        start = starts[index]
        stop = starts[index + 1] if index + 1 < len(starts) else float("inf")
        material = [n for n in notes if start <= n["beat"] < stop]
        last = material[-1]
        end = last["beat"] + last["duration"]
        if end > stop:
            raise ValueError(f"Phrase boundary cuts a sounding note in {title}")
        phrases.append({"title": title, "startBeat": start, "endBeat": end,
                        "text": phrase_text(material)})
    return phrases


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--midi", type=Path, help="Path to the original chorale-score.mid")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    args = parser.parse_args()
    midi = MidiFile(file=io.BytesIO(source_bytes(args.midi)))
    notes = read_voice(midi, ":Tenor", 9)
    # The printed tenor.ly includes this fermata; MIDI supplies only the written duration.
    notes[-1]["fermata"] = True
    score = {
        "pieceId": "handel-hallelujah",
        "partId": "tenor",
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
            "sheetMusic": "hallelujah-tenor.pdf",
        },
        "phrases": practice_phrases(notes),
        "notes": notes,
    }
    args.output.write_text(json.dumps(score, indent=2, ensure_ascii=False) + "\n",
                           encoding="utf-8")


if __name__ == "__main__":
    main()
