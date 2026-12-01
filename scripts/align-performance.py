#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11,<3.15"
# dependencies = ["numpy==2.3.5"]
# ///
"""Recreate coarse listening cues for the unchanged MIT recording (requires FFmpeg)."""
import hashlib
import json
from pathlib import Path
import subprocess
import numpy as np

PUBLIC = Path(__file__).resolve().parents[1] / "public"
PERFORMANCE = PUBLIC / "ensemble/performance"
RATE = 11025
HOP = 441  # one frame per 40 ms
DIVISIONS = 12  # score observations per quarter note
BEATS = 376
MIDI = np.arange(30, 97)
FREQUENCIES = 440 * 2 ** ((MIDI - 69) / 12)
ORIGINAL_SHA1 = "e9cd5767a2b480c9554bda1c6449ff679789ec24"
# Downbeat and end of the ringing final chord, determined from this recording.
MUSIC_START, MUSIC_END = .45, 219.85


def spectrum(samples, window):
    padded = np.pad(samples, (window // 2, window // 2))
    frames = np.lib.stride_tricks.sliding_window_view(padded, window)[::HOP]
    fft_size = 8192
    bins = FREQUENCIES * fft_size / RATE
    result = []
    for chunk in np.array_split(frames, 40):
        magnitude = np.abs(np.fft.rfft(chunk * np.hanning(window), n=fft_size, axis=1))
        result.append(np.stack([
            magnitude[:, max(1, int(f * .98)):round(f * 1.02) + 1].max(axis=1)
            for f in bins
        ], axis=1))
    return np.vstack(result)


def normalized(features):
    features = features - .60 * features.mean(axis=1, keepdims=True)
    return features / np.maximum(np.linalg.norm(features, axis=1, keepdims=True), 1e-6)


def profiles(samples, tracks, bass_only):
    # First comparison: pitch classes from the whole score and recording.
    # Independent comparison: bass instruments + voice against low-register
    # spectral bins, retaining octave, at a different time/frequency resolution.
    score = np.zeros((BEATS * DIVISIONS, len(MIDI)))
    for track in tracks:
        if bass_only and track["id"] not in {"cello", "bassoon", "bass"}:
            continue
        for note in track["notes"]:
            start = round(note["beat"] * DIVISIONS)
            end = round((note["beat"] + note["duration"]) * DIVISIONS)
            for harmonic, weight in [(0, 1.), (12, .44), (19, .23), (24, .12), (28, .08)]:
                pitch = note["midi"] + harmonic - MIDI[0]
                if 0 <= pitch < len(MIDI):
                    score[start:end, pitch] += weight
    observed = spectrum(samples, 4096 if bass_only else 2048)
    pitches = MIDI < 61 if bass_only else MIDI >= 36
    score = np.sqrt(score[:, pitches])
    observed = observed[:, pitches]
    observed = (observed / np.maximum(1e-4, observed.mean(axis=0))) ** .7
    if not bass_only:
        classes = MIDI[pitches] % 12
        score = np.stack([score[:, classes == pc].sum(axis=1) for pc in range(12)], axis=1)
        observed = np.stack([observed[:, classes == pc].sum(axis=1) for pc in range(12)], axis=1)
    return normalized(score), normalized(observed)


def align(score, audio):
    first = round(MUSIC_START * RATE / HOP)
    last = round(MUSIC_END * RATE / HOP)
    audio = audio[first:last + 1]
    n, m = len(score), len(audio)
    # Dynamic time warping permits local changes of pace, including the final
    # ritardando. A generous +/- 16.8 s corridor prevents whole sections jumping.
    costs = np.full((n, m), np.inf, dtype=np.float32)
    step = np.zeros((n, m), dtype=np.uint8)
    for i, reference in enumerate(score):
        center = round(i * (m - 1) / (n - 1))
        low, high = max(0, center - 420), min(m, center + 421)
        distance = np.maximum(.03, 1 - audio[low:high] @ reference)
        if i == 0:
            costs[0, 0] = distance[0]
            continue
        j = np.arange(low, high)
        def previous(row, advance):
            if row < 0:
                return np.full(high - low, np.inf)
            return np.where(j >= advance, costs[row, np.maximum(0, j - advance)], np.inf)
        choices = np.stack((
            previous(i - 1, 1) + distance,
            previous(i - 1, 2) + 1.5 * distance + .025,
            previous(i - 2, 1) + 1.5 * distance + .025,
        ))
        step[i, low:high] = choices.argmin(axis=0)
        costs[i, low:high] = choices.min(axis=0)

    i, j = n - 1, m - 1
    pairs = []
    while i > 0 and j > 0:
        pairs.append((i, j + first))
        move = step[i, j]
        i -= 2 if move == 2 else 1
        j -= 2 if move == 1 else 1
    positions, times = np.array(pairs[::-1]).T
    return np.interp(np.arange(n + 1), positions, times) * HOP / RATE


def main():
    original = PERFORMANCE / "hallelujah.ogg"
    if hashlib.sha1(original.read_bytes()).hexdigest() != ORIGINAL_SHA1:
        raise ValueError("These cues require the exact Commons recording with the trimmed applause.")
    decoded = subprocess.check_output(["ffmpeg", "-v", "error", "-i", str(original),
        "-f", "f32le", "-ac", "1", "-ar", str(RATE), "-"])
    samples = np.frombuffer(decoded, dtype="<f4")
    tracks = []
    for group in ("instruments", "voices"):
        tracks.extend(json.loads((PUBLIC / "ensemble" / group / "tracks.json").read_text())["tracks"])
    full = align(*profiles(samples, tracks, False))
    bass = align(*profiles(samples, tracks, True))
    # The English caption landmarks were reserved for this check, never used
    # as alignment constraints. Their independent cue times are whole seconds.
    for beat, timestamp in [(12, 8), (44, 26), (130, 77), (265, 154), (349, 201), (367, 211)]:
        if abs(full[beat * DIVISIONS] - timestamp) > 1.4:
            raise ValueError(f"Caption check failed at beat {beat}")
    for part in ("tenor", "soprano", "alto", "bass"):
        write_windows(part, full, bass)


def write_windows(part, full, bass):
    phrases = json.loads((PUBLIC / f"score/hallelujah-{part}.json").read_text())["phrases"]
    windows = []
    for phrase in phrases:
        i, j = [round(phrase[key] * DIVISIONS) for key in ("startBeat", "endBeat")]
        if max(abs(full[i] - bass[i]), abs(full[j] - bass[j])) > .65:
            raise ValueError(f"Uncertain alignment for {phrase['title']}")
        windows.append({
            "start": round(min(full[i], bass[i]) - .30, 2),
            "end": round(max(full[j], bass[j]) + .30, 2),
        })
    # Include the final resonance up to the quiet interval before applause.
    windows[-1]["end"] = 221.25
    (PERFORMANCE / ("phrases.json" if part == "tenor" else part + ".json")).write_text(json.dumps(windows, indent=2) + "\n")
    print(f"Validated {len(windows)} listening windows against two score alignments and six external cues.")


if __name__ == "__main__":
    main()
