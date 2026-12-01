import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getPassage, evaluate } from "../public/practice.js";
import {
  largerPassage,
  practicePassages,
  systemsFor,
} from "../public/passages.js";
import { Analyzer } from "../public/audio/analyzer.js";
import { sing } from "./singer.js";
const score = JSON.parse(
  readFileSync(
    new URL("../public/score/hallelujah-tenor.json", import.meta.url),
  ),
);
const passages = practicePassages(score);
const whole = passages.at(-1);

test("each rehearsal phrase grows through contiguous musical units into the exact full performance", () => {
  for (const single of passages.slice(0, 29)) {
    let scope = single,
      steps = 0;
    while (scope !== whole) {
      const longer = largerPassage(passages, scope);
      assert.ok(
        longer.startBeat <= scope.startBeat && longer.endBeat >= scope.endBeat,
      );
      assert.ok(longer.first <= scope.first && longer.last >= scope.last);
      const expected = score.notes.filter(
        (n) => n.beat >= longer.startBeat && n.beat < longer.endBeat,
      );
      assert.equal(getPassage(score, longer, 120).length, expected.length);
      scope = longer;
      steps++;
    }
    assert.ok(steps >= 3);
  }
  assert.equal(whole.startBeat, 0);
  assert.equal(whole.endBeat, 376);
  const notes = getPassage(score, whole, 120);
  assert.equal(notes.length, 387);
  assert.equal(notes[0].start, 6);
  assert.equal(notes.at(-1).start + notes.at(-1).length, 188);
  assert.equal(systemsFor(score, whole).length, 29);
  for (const scope of passages) {
    let cursor = scope.startBeat;
    for (const file of systemsFor(score, scope)) {
      const engraving = readFileSync(
        new URL("../public/score/" + file + ".svg", import.meta.url),
        "utf8",
      );
      const events = [
        ...engraving.matchAll(
          /data-written-beat="([\d.]+)" data-written-duration="([\d.]+)"/g,
        ),
      ];
      for (const [, beat, duration] of events) {
        assert.equal(Number(beat), cursor, file + " in " + scope.title);
        cursor += Number(duration);
      }
    }
    assert.equal(cursor, scope.endBeat, scope.title);
  }
});

for (const part of ["soprano", "alto", "tenor", "bass"]) {
  test(`sing the full 188-second ${part} line, catch a late error and reject a partial take`, () => {
    const music = JSON.parse(readFileSync(new URL(
      `../public/score/hallelujah-${part}.json`, import.meta.url,
    )));
    const bpm = 120,
      rate = 24000;
    const notes = getPassage(music, practicePassages(music).at(-1), bpm);
    const duration = 188;
    const samples = sing(notes, duration, rate);
    const module = new WebAssembly.Module(
      readFileSync(new URL("../public/audio/detector.wasm", import.meta.url)),
    );
    const analyzer = new Analyzer(new WebAssembly.Instance(module), rate);
    const frames = [];
    analyzer.push(samples, (f) => frames.push({ ...f, time: f.time - 0.45 }));
    const assess = (captured) =>
      evaluate({ notes, frames: captured, bpm, focus: "rhythm", duration });
    assert.equal(assess(frames).kind, "pass");
    const premature = frames.map((f) =>
      f.time >= 1 && f.time < 1.6 ? { ...f, hz: 370, db: -18, confidence: 1 } : f,
    );
    assert.match(assess(premature).title, /opening rest/);
    const final = notes.at(-1);
    const sharp = frames.map((f) =>
      f.time >= final.start ? { ...f, hz: f.hz * 2 ** (1 / 12) } : f,
    );
    const problem = assess(sharp);
    assert.equal(problem.noteIndex, music.notes.length - 1);
    assert.equal(problem.stage, "pitch");
    assert.match(problem.detail, /bar 94/);
    assert.notEqual(assess(frames.filter((f) => f.time < 40)).kind, "pass");
  });
}
