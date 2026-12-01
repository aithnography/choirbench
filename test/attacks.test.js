import test from "node:test";
import assert from "node:assert/strict";
import { evaluate, findAttacks } from "../public/practice.js";

function voice(seconds, shape) {
  return Array.from({ length: Math.round(seconds * 100) }, (_, i) => {
    const time = i / 100;
    const { cents = 0, db = -22, voiced = true } = shape(time, i);
    return {
      time,
      hz: voiced ? 220 * 2 ** (cents / 1200) : 0,
      confidence: voiced ? 0.99 : 0,
      db,
      peak: 0.4,
    };
  });
}

test("a sustained vibrato vowel cannot earn the four repeated Hallelujah syllables", () => {
  const notes = ["Hal", "le", "lu", "jah"].map((lyric, i) => ({
    lyric,
    midi: 57,
    start: i / 2,
    length: 0.5,
    beat: i,
  }));
  for (const rate of [4.5, 5.4, 6.5]) {
    const frames = voice(2, (time) => ({
      cents: 82 * Math.sin(2 * Math.PI * rate * time),
      db: -20 + 2.8 * Math.sin(2 * Math.PI * rate * time + 0.5),
    }));
    const review = evaluate({
      notes,
      frames,
      bpm: 120,
      duration: 2,
      focus: "rhythm",
    });
    assert.equal(review.kind, "uncertain");
    assert.match(review.title, /separate these syllables/);
  }
});

test("a legato semitone and a voiced consonant create separate acoustic entrances", () => {
  const frames = voice(2, (time) => ({
    cents: (time >= 0.6 ? 100 : 0) + 15 * Math.sin(2 * Math.PI * 5.5 * time),
    db: -21 - 15 * Math.exp(-(((time - 1.3) / 0.024) ** 2)),
  }));
  const attacks = findAttacks(frames, -58);
  assert.equal(attacks.length, 3);
  for (const [i, expected] of [0, 0.6, 1.3].entries()) {
    assert.ok(
      Math.abs(attacks[i] - expected) <= 0.035,
      JSON.stringify(attacks),
    );
  }
});

test("a tenor can articulate four syllables on A3 without interrupting voicing", () => {
  const notes = ["Hal", "le", "lu", "jah"].map((lyric, i) => ({
    lyric,
    midi: 57,
    start: i / 2,
    length: 0.5,
    beat: i,
  }));
  const frames = voice(2, (time) => ({
    db:
      -20 -
      [0.5, 1, 1.5].reduce(
        (dip, t) => dip + 14 * Math.exp(-(((time - t) / 0.025) ** 2)),
        0,
      ),
  }));
  const assess = (notes, frames) =>
    evaluate({ notes, frames, bpm: 120, duration: 2, focus: "rhythm" });
  assert.equal(assess(notes, frames).kind, "pass");

  const connected = voice(2, () => ({}));
  const tiedVowel = notes.map((n, i) => (i ? { ...n, lyric: "—" } : n));
  assert.equal(assess(tiedVowel, connected).kind, "pass");
});
