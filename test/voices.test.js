import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";

const web = new URL("../public/", import.meta.url);
const { tracks } = JSON.parse(readFileSync(new URL("ensemble/voices/tracks.json", web)));

// Digests from Mutopia's separate full SATB + orchestra export (combined-score.mid).
const scoreFingerprints = {
  soprano: "f7d981ef085c2ffb37c714ae0d236c2635e8ca10e64180be14f3cf67a05f3316",
  alto: "b2d6b5588fdd412e23ad94674f929a4aebebfe170cc9fa88f3aa1ecea2684865",
  tenor: "e6783de4d57fb274332b8049ba7ca9ee2082a7516e27d9dc3da456976ae5c526",
  bass: "5f76bbd3f7d295a9f09438c4e79bd07dea74c875137ade8cb93ec4d2f4ad6877",
};

test("all four recorded vowel parts follow the full-score MIDI from entrance to final release", () => {
  assert.deepEqual(tracks.map(t => t.id), Object.keys(scoreFingerprints));
  for (const { id, notes, samples } of tracks) {
    const events = notes.map(n => [n.beat * 4, n.duration * 4, n.midi].join(",")).join("/");
    assert.equal(createHash("sha256").update(events).digest("hex"), scoreFingerprints[id], id);
    assert.equal(notes[0].beat, 12);
    assert.equal(notes.at(-1).beat + notes.at(-1).duration, 376);
    for (const note of notes) {
      assert.ok(Math.min(...samples.map(s => Math.abs(note.midi - s.midi))) <= 3);
    }
  }
});

function pitchAt(pcm, rate, start) {
  // Normalized difference, independent of the claimed sample root.
  const frame = Math.floor(start * rate);
  const period = [];
  const width = 2048;
  // Choir sections can beat against one another in high partials, even when
  // their fundamentals agree. Average four samples to soften those partials.
  const smooth = Float64Array.from({length: width + Math.ceil(rate / 75)}, (_, i) =>
    (pcm[frame+i] + pcm[frame+i+1] + pcm[frame+i+2] + pcm[frame+i+3]) / 4);
  for (let lag = 1; lag <= Math.ceil(rate / 75); lag++) {
    let residual = 0, energy = 0;
    for (let i = 0; i < width; i++) {
      const a = smooth[i], b = smooth[i + lag];
      residual += (a - b) ** 2;
      energy += a ** 2 + b ** 2;
    }
    period[lag] = residual / energy;
  }
  const minLag = Math.floor(rate / 1100);
  const minimum = Math.min(...period.slice(minLag));
  const threshold = Math.min(.5, minimum + .07);
  for (let lag = minLag; lag < period.length - 1; lag++) {
    if (period[lag] <= threshold && period[lag] < period[lag-1] && period[lag] <= period[lag+1]) {
      const [left, middle, right] = period.slice(lag - 1, lag + 2);
      const refined = lag + 0.5 * (left - right) / (left - 2 * middle + right);
      return 69 + 12 * Math.log2(rate / refined / 440);
    }
  }
  return NaN;
}

test("every supplied section sample decodes to a tuned, audible, click-free sustain", () => {
  let bytes = 0;
  for (const track of tracks) {
    for (const s of track.samples) {
      const wav = readFileSync(new URL(s.url, web));
      bytes += wav.length;
      assert.equal(wav.toString("ascii", 0, 4), "RIFF");
      assert.equal(wav.toString("ascii", 8, 12), "WAVE");
      assert.equal(wav.readUInt16LE(20), 1); // PCM
      assert.equal(wav.readUInt16LE(22), 1);
      const rate = wav.readUInt32LE(24);
      assert.equal(rate, 22050);
      assert.equal(wav.readUInt16LE(34), 16);
      assert.equal(wav.toString("ascii", 36, 40), "data");
      const frames = wav.readUInt32LE(40) / 2;
      assert.equal(wav.length, 44 + 2 * frames);
      const pcm = new Float64Array(frames);
      for (let i = 0; i < frames; i++) pcm[i] = wav.readInt16LE(44 + i * 2) / 32768;
      const a = Math.round(rate * s.loopStart), b = Math.round(rate * s.loopEnd);
      assert.ok(a > 0 && b < frames && b > a + rate * .4);
      assert.ok(Math.abs(pcm[a] - pcm[b - 1]) <= Math.abs(pcm[a] - pcm[a - 1]) + .0001, s.url);
      const pitches = [.3, .45, .6].map(t => pitchAt(pcm, rate, t)).filter(Number.isFinite).sort((a,b) => a-b);
      assert.ok(pitches.length >= 2, `detect a pitch for ${s.url}`);
      const estimated = pitches[Math.floor(pitches.length / 2)];
      assert.ok(Math.abs(estimated - s.midi) < 0.36, `${s.url}: measured MIDI ${estimated.toFixed(2)}`);
      const initial = pcm.slice(0, Math.round(.025 * rate));
      const rms = Math.sqrt(initial.reduce((sum, x) => sum + x * x, 0) / initial.length);
      assert.ok(rms > .006, `prompt onset for ${s.url}`);
    }
  }
  assert.ok(bytes < 1_000_000, `voice sample bank: ${bytes} bytes`);
});
