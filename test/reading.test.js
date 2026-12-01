import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { repairFigure, getPassage, concertHz } from "../public/practice.js";
import { Session } from "../public/audio/session.js";
import { describeNote } from "../public/notation.js";
const score = JSON.parse(
  readFileSync(
    new URL("../public/score/hallelujah-tenor.json", import.meta.url),
  ),
);

test("isolate a full word with its rest and keep the scored beat numbers", () => {
  const opening = score.phrases[0],
    notes = getPassage(score, opening, 120);
  const fig = repairFigure(notes, 4, opening);
  assert.deepEqual([fig.startBeat, fig.endBeat], [15, 19]);
  const slice = getPassage(score, fig, 96);
  assert.deepEqual(
    slice.map((n) => n.lyric),
    ["Hal", "le", "lu", "jah!"],
  );
  assert.equal(slice[0].start, 60 / 96);
  for (const phrase of score.phrases) {
    const notes = getPassage(score, phrase, 120);
    for (let i = 0; i < notes.length; i++) {
      const fig = repairFigure(notes, i, phrase),
        sub = getPassage(score, fig, 96);
      assert.ok(sub.some((n) => n.beat === notes[i].beat));
      assert.notEqual(sub[0].lyric, "—");
      assert.ok(
        fig.startBeat >= phrase.startBeat && fig.endBeat <= phrase.endBeat,
      );
    }
  }
});

test("sing a slur in one gesture and rearticulate the next syllable", () => {
  const phrase = score.phrases[1],
    notes = getPassage(score, phrase, 120);
  const tones = [];
  Session.prototype.reference.call(
    { tone: (...args) => tones.push(args) },
    notes,
    2,
  );
  assert.equal(tones.length, notes.filter((n) => n.lyric !== "—").length);
  const slur = tones.find((t) => t[5].length);
  assert.equal(slur[0], concertHz(64)); // m.7, E4 to A3 on 'le'
  assert.equal(slur[5][0].hz, concertHz(57));
  const next = tones[tones.indexOf(slur) + 1];
  assert.equal(next[0], concertHz(57)); // 'lu' starts again on A3
  assert.ok(next[1] >= slur[1] + slur[2]);
});

test("reading a tied note shows its written value and combined sung length", () => {
  const n = score.notes.find((n) => n.beat === 296);
  const first = describeNote(n, 4, 296, 4),
    second = describeNote(n, 4, 300, 1.5);
  assert.match(first, /whole note \(4 beats\).*tied for 5½ beats/);
  assert.match(second, /Keep holding.*dotted quarter note.*bar 76, beat 1/);
});
