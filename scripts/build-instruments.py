#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11,<3.15"
# dependencies = ["mido==1.3.3", "numpy==2.3.5", "scipy==1.16.3"]
# ///
"""Build the full-score orchestral data and CC0 acoustic sample bank."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from fractions import Fraction
import hashlib
import io
import json
import math
from pathlib import Path
import subprocess
from urllib.parse import quote
import warnings
import zipfile

import mido
import numpy as np
from scipy.io import wavfile
from scipy.signal import resample_poly

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "public/ensemble/instruments"
MUTOPIA = "https://www.mutopiaproject.org/ftp/HandelGF/hallelujah/hallelujah-mids.zip"
SOURCE_SHA = "d7a59451ba87bf138d0a6d5be589db9f07c0a9268361d91c9033a136d181c1a5"
VSCO = "https://raw.githubusercontent.com/sgossner/VSCO-2-CE/440300901dfe9275fd84e0b7763af1f8443ae62e/"
RATE = 24000

# Canonical score tracks and their edition-specific expected note counts.
# Both violin desks use the same recorded section but read different music.
PARTS = [
    ("violin1", "Violin I", "Strings", "ViolinI:", "violin", 503, .75),
    ("violin2", "Violin II", "Strings", "ViolinII:", "violin", 554, .65),
    ("viola", "Viola", "Strings", "Viola:", "viola", 507, .62),
    ("cello", "Cello", "Strings", "Cello:", "cello", 467, .76),
    ("oboes", "Oboes", "Winds", "Oboes:", "oboe", 312, .50),
    ("bassoon", "Bassoons", "Winds", "Bassoon:", "bassoon", 445, .50),
    ("trumpets", "Trumpets", "Brass", "Trumpets:one", "trumpet", 439, .54),
    ("timpani", "Timpani", "Percussion", "Timpani:", "timpani", 223, .60),
]

# MIDI key centers follow the publisher's SFZ mappings (their C3 is MIDI 60).
BANK = {
    "violin": ("Strings/Violin Section/susVib/VlnEns_susVib_{}_v2.wav",
               [(55, "G2"), (62, "D3"), (69, "A3"), (76, "E4"), (83, "B4"), (86, "D5")]),
    "viola": ("Strings/Viola Section/susvib/ViolaEns_susvib_{}_v2_1.wav",
              [(50, "D2"), (55, "G2"), (62, "D3"), (69, "A3"), (72, "C4")]),
    "cello": ("Strings/Cello Section/susvib/susvib_{}_v3_1.wav",
              [(40, "E1"), (47, "B1"), (50, "D2"), (57, "A2"), (64, "E3"), (71, "B3")]),
    "oboe": ("Woodwinds/Oboe/Sus/Oboe_Sus_{}_v1_Main.wav",
             [(62, "D3"), (65, "F3"), (70, "A#3"), (74, "D4"), (77, "F4"), (82, "A#4")]),
    "bassoon": ("Woodwinds/Bassoon/sus/PSBassoon_{}_v2_1.wav",
                [(37, "C#1"), (41, "F1"), (45, "A1"), (48, "C2"), (55, "G2"), (60, "C3"), (63, "D#3")]),
    "trumpet": ("Brass/Trumpet/sus/Sum_SHTrumpet_sus_{}_v3_rr1.wav",
                [(60, "C3"), (67, "G3"), (74, "D4"), (81, "A4"), (84, "C5")]),
    "timpani": ("Percussion/Timpani/Timpani{}_Hit_v3_rr1_Sum.wav", [(46, "2"), (49, "3")]),
}


def fetch(cache, filename, url):
    path = cache / filename
    if not path.exists():
        subprocess.run(["curl", "-fsSL", "--retry", "2", "--max-time", "100", "-o", str(path) + ".part", url], check=True)
        Path(str(path) + ".part").replace(path)
    return path


def extract_notes(track, ppq):
    tick = 0
    playing = {}
    notes = []
    for event in track:
        tick += event.time
        if event.type not in {"note_on", "note_off"}:
            continue
        key = (event.channel, event.note)
        if event.type == "note_on" and event.velocity:
            if key in playing:
                raise ValueError(f"Duplicate note on {track.name} at {tick}")
            playing[key] = (tick, event.velocity)
        else:
            start, velocity = playing.pop(key)
            notes.append({"beat": start / ppq, "duration": (tick - start) / ppq, "midi": event.note, "velocity": velocity})
    if playing or tick != 376 * ppq or not all(0 < n["duration"] <= 376 - n["beat"] for n in notes):
        raise ValueError(f"Invalid release or score length in {track.name}")
    return sorted(notes, key=lambda n: (n["beat"], n["midi"]))


def read_score(cache):
    archive = fetch(cache, "mids.zip", MUTOPIA)
    with zipfile.ZipFile(archive) as zipped:
        raw = zipped.read("combined-score.mid")
        strings = mido.MidiFile(file=io.BytesIO(zipped.read("strings-score.mid")))
    if hashlib.sha256(raw).hexdigest() != SOURCE_SHA:
        raise ValueError("Unexpected Mutopia full score")
    midi = mido.MidiFile(file=io.BytesIO(raw))
    by_name = {t.name: extract_notes(t, midi.ticks_per_beat) for t in midi.tracks if t.name.endswith(":") or t.name in {":Tenor", "Trumpets:one"}}
    tenor = json.loads((ROOT / "public/score/hallelujah-tenor.json").read_text())["notes"]
    project = lambda notes: [(n["beat"], n["duration"], n["midi"]) for n in notes]
    if project(by_name[":Tenor"]) != project(tenor):
        raise ValueError("Full-score tenor differs from the singer's reference")
    for track in strings.tracks[1:]:
        if project(extract_notes(track, strings.ticks_per_beat)) != project(by_name[track.name]):
            raise ValueError(f"Independent string score disagrees on {track.name}")
    return by_name


def to_mono(path):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", wavfile.WavFileWarning)
        rate, data = wavfile.read(path)
    if np.issubdtype(data.dtype, np.integer):
        data = data.astype(np.float64) / (np.iinfo(data.dtype).max + 1.)
    if data.ndim == 2:
        data = data.mean(axis=1)
    divisor = math.gcd(rate, RATE)
    data = resample_poly(data, RATE // divisor, rate // divisor)
    # Preserve the natural attack while removing recording preroll. Threshold
    # uses RMS over 5 ms so a single low-level transient cannot move the entry.
    length = RATE // 200
    count = len(data) // length
    rms = np.sqrt(np.mean(data[:count * length].reshape(-1, length) ** 2, axis=1))
    active = np.flatnonzero(rms >= rms.max() * 0.045)
    if not active.size:
        raise ValueError(f"No sound in {path}")
    return data[max(0, (int(active[0]) - 1) * length):]


def drum_tuning(data, midi):
    # A kettledrum has near-harmonic head modes (1, 1.5, 2 times its
    # nominal pitch). A standard monophonic F0 detector can pick a wrong octave.
    body = data[round(.12 * RATE):round(1.2 * RATE)]
    fft_size = 131072
    spectrum = np.abs(np.fft.rfft(body * np.hanning(len(body)), fft_size))
    hz = 440 * 2 ** ((midi - 69) / 12)
    centers = []
    weights = []
    for multiple in (1, 1.5, 2):
        expected = hz * multiple * fft_size / RATE
        low, high = int(expected * .92), round(expected * 1.08)
        peak = low + np.argmax(spectrum[low:high])
        centers.append(peak / expected)
        weights.append(spectrum[peak])
    ratio = Fraction(float(np.average(centers, weights=weights))).limit_denominator(1200)
    return resample_poly(data, ratio.numerator, ratio.denominator)


def make_sample(cache, task):
    timbre, midi, tag = task
    source = BANK[timbre][0].format(tag)
    name = f"{timbre}-{midi}.wav"
    path = fetch(cache, name, VSCO + quote(source))
    data = to_mono(path)
    sample = {"midi": midi, "url": f"ensemble/instruments/samples/{name}"}
    if timbre == "timpani":
        data = drum_tuning(data, midi)[:round(2.6 * RATE)].copy()
        tail = min(len(data), RATE // 8)
        data[-tail:] *= np.linspace(1., 0., tail)
    else:
        # End the loop near a whole number of cycles. Its tail crossfades into
        # audio immediately *before* the loop start, so the wrap continues forward.
        hz = 440 * 2 ** ((midi - 69) / 12)
        start = round(0.38 * RATE)
        duration = min(1.05, (len(data) / RATE) * 0.63 - 0.38)
        if duration < 0.25:
            raise ValueError(f"Too little sustained tone in {source}")
        end = start + round((round(duration * hz) / hz) * RATE)
        cross = min(round(0.085 * RATE), (end - start) // 4)
        data = data[:end].copy()
        mix = 0.5 - 0.5 * np.cos(np.linspace(0., np.pi, cross))
        data[-cross:] = (1 - mix) * data[-cross:] + mix * data[start - cross:start]
        sample.update(loopStart=start / RATE, loopEnd=end / RATE)
    # Keep each instrument audible at moderate rehearsal levels. The track
    # gains retain an orchestral balance across complementary note ranges.
    reference = data[:min(len(data), RATE)]
    gain = min(0.16 / np.sqrt(np.mean(reference ** 2)), 0.89 / np.max(np.abs(data)))
    pcm = np.round(data * gain * 32767).astype("<i2")
    wavfile.write(OUTPUT / "samples" / name, RATE, pcm)
    return timbre, sample


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, required=True, help="Directory for the upstream recordings and ZIP")
    cache = parser.parse_args().cache
    cache.mkdir(parents=True, exist_ok=True)
    (OUTPUT / "samples").mkdir(parents=True, exist_ok=True)
    by_name = read_score(cache)
    samples = {timbre: [] for timbre in BANK}
    jobs = [(timbre, midi, tag) for timbre, (_, roots) in BANK.items() for midi, tag in roots]
    with ThreadPoolExecutor(max_workers=6) as pool:
        for timbre, sample in pool.map(lambda job: make_sample(cache, job), jobs):
            samples[timbre].append(sample)
    tracks = []
    for id_, label, group, name, bank, count, gain in PARTS:
        notes = by_name[name]
        if len(notes) != count:
            raise ValueError(f"Expected {count} notes on {label}")
        tracks.append({"id": id_, "label": label, "group": group, "gain": gain,
                       "notes": notes, "samples": samples[bank]})
    (OUTPUT / "tracks.json").write_text(json.dumps({"tracks": tracks}, separators=(",", ":")) + "\n")
    print(f"{len(tracks)} parts, {sum(len(t['notes']) for t in tracks)} score notes, {len(jobs)} recordings")


if __name__ == "__main__":
    main()
