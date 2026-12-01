#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.10,<3.14"
# dependencies = ["mido==1.3.3", "numpy==2.2.6", "scipy==1.15.3"]
# ///
"""Build the four recorded-vowel backing parts. Reuse a folder of verified source ZIPs."""
import argparse
import hashlib
import io
import json
import runpy
import shutil
import wave
import zipfile
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import urlopen

import numpy as np
from mido import MidiFile
from scipy.signal import resample_poly

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT / "public/ensemble/voices"
RELEASE = "https://github.com/thepok/epic-choir/releases/download/v1.0"
RATE = 22050
PARTS = [
    ("soprano", "S", ":Sop", 5, 62, "06943e75d638ccaf630eedff51cf177fe5bbd87b4ce7fe799c4db46b8df48209"),
    ("alto", "A", ":Alto", 7, 58, "a0ab193e78f45a9e8925280bc19b6dfee215b87f968481d14fd3dcbb2d58b7cf"),
    ("tenor", "T", ":Tenor", 9, 50, "72a8cbe9e7ee8e99a49ad0e771c70b4bcd0b7ac6f23cfd75bf8376c03257a26f"),
    ("bass", "B", ":Bass", 11, 46, "3f78e9b59018dc2ef45bb30d1b57cb68f22768d15e1f1c1a4f93d0b5e4b3002f"),
]


def source_archive(cache, code, expected):
    path = cache / f"{code}.zip"
    if not path.exists():
        with NamedTemporaryFile(dir=cache, suffix=".part", delete=False) as target:
            partial = Path(target.name)
        try:
            with urlopen(f"{RELEASE}/epic-choir-v1.0-{code}.zip", timeout=180) as response:
                with partial.open("wb") as target:
                    shutil.copyfileobj(response, target)
            if file_hash(partial) != expected:
                raise ValueError(f"Downloaded {code} archive has an unexpected SHA-256")
            partial.replace(path)
        finally:
            partial.unlink(missing_ok=True)
    if file_hash(path) != expected:
        raise ValueError(f"{path} differs from the published epic-choir v1.0 archive")
    return zipfile.ZipFile(path)


def file_hash(path):
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def compact_sample(raw, midi, path):
    with wave.open(io.BytesIO(raw)) as wav:
        assert (wav.getsampwidth(), wav.getframerate(), wav.getnchannels()) == (2, 44100, 2)
        stereo = np.frombuffer(wav.readframes(wav.getnframes()), dtype="<i2").reshape(-1, 2)
    # The pack maps these samples from source frame 3528 in its SFZ.
    mono = stereo[3528:].mean(axis=1) / 32768.0
    audio = resample_poly(mono, 1, 2)
    # Align short sung notes to the score without the pack's orchestral attack delay.
    block = 64
    windows = audio[: RATE // block * block].reshape(-1, block)
    energy = np.sqrt(np.mean(windows ** 2, axis=1))
    first = max(0, int(np.argmax(energy >= max(energy) * 0.12)) * block - block)
    audio = audio[first:]
    # Match the loop boundary over one full vocal period and its harmonics, then
    # crossfade the preceding 95 ms into the audio immediately before the restart.
    loop_start = round(0.29 * RATE)
    compare = round(0.032 * RATE)
    reference = audio[loop_start - compare:loop_start]
    candidates = np.arange(round(0.77 * RATE), round(0.96 * RATE))
    distances = [np.mean((audio[end - compare:end] - reference) ** 2) for end in candidates]
    loop_end = int(candidates[np.argmin(distances)])
    fade_frames = round(0.095 * RATE)
    mix = np.linspace(0, 1, fade_frames)
    cross = slice(loop_end - fade_frames, loop_end)
    audio[cross] = audio[cross] * (1 - mix) + audio[loop_start - fade_frames:loop_start] * mix
    audio = audio[:loop_end + 1]
    audio[loop_end] = audio[loop_start]
    audio[:90] *= np.linspace(0, 1, 90)
    rms = np.sqrt(np.mean(audio[loop_start:loop_end] ** 2))
    audio *= min(0.15 / rms, 0.85 / max(np.abs(audio)))
    with wave.open(str(path), "wb") as wav:
        wav.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
        wav.writeframes(np.round(audio * 32767).astype("<i2").tobytes())
    return {"midi": midi, "url": f"ensemble/voices/{path.name}",
            "loopStart": loop_start / RATE, "loopEnd": loop_end / RATE}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", required=True, type=Path, help="Source ZIP folder (about 700 MB on first run)")
    parser.add_argument("--midi", type=Path, help="Optional offline copy of Mutopia chorale-score.mid")
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    DEST.mkdir(parents=True, exist_ok=True)
    score_reader = runpy.run_path(str(ROOT / "scripts/import-score.py"))
    midi = MidiFile(file=io.BytesIO(score_reader["source_bytes"](args.midi)))
    tracks = []
    for part, code, track_name, lyric_track, lowest_root, digest in PARTS:
        notes = score_reader["read_voice"](midi, track_name, lyric_track)
        samples = []
        with source_archive(args.cache, code, digest) as bank:
            for root in range(lowest_root, lowest_root + 17, 4):
                name = ("C", "Cs", "D", "Ds", "E", "F", "Fs", "G", "Gs", "A", "As", "B")[root % 12]
                source = f"samples/{code}/{code}_ah_mf_{name}{root // 12 - 1}.wav"
                raw = bank.read(source)
                samples.append(compact_sample(raw, root, DEST / f"{part}-{root}.wav"))
        tracks.append({"id": part, "label": part.title(), "gain": 0.8, "samples": samples,
                       "notes": [{k: n[k] for k in ("beat", "duration", "midi")} for n in notes]})
    # Keep each event on one line so the score can be inspected and diffed.
    doc = json.dumps({"tracks": tracks}, separators=(",", ":"), ensure_ascii=False)
    (DEST / "tracks.json").write_text(doc.replace("},{", "},\n{") + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
