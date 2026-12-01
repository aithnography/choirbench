import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Analyzer } from "../public/audio/analyzer.js";
import {
  concertHz,
  evaluate,
  getPassage,
  recordRecall,
} from "../public/practice.js";
import { sing } from "./singer.js";
const score = JSON.parse(
  readFileSync(
    new URL("../public/score/hallelujah-tenor.json", import.meta.url),
  ),
);
const module = new WebAssembly.Module(
  readFileSync(new URL("../public/audio/detector.wasm", import.meta.url)),
);
function take({
  index = 0,
  bpm = 100,
  focus = "rhythm",
  shape = "steady",
  dynamicsOK = true,
  rate = 48000,
  opts = {},
  custom,
} = {}) {
  const phrase = score.phrases[index];
  const notes = custom || getPassage(score, phrase, bpm);
  const duration = custom
    ? notes.at(-1).start + notes.at(-1).length
    : ((phrase.endBeat - phrase.startBeat) * 60) / bpm;
  const samples = sing(notes, duration, rate, opts);
  const analyzer = new Analyzer(new WebAssembly.Instance(module), rate);
  const frames = [];
  analyzer.push(samples, (f) => frames.push({ ...f, time: f.time - 0.45 }));
  return evaluate({
    notes,
    frames,
    bpm,
    focus,
    shape,
    dynamicsOK,
    noiseDb: -65,
    duration,
  });
}
function expectResult(value, stage, kind) {
  assert.deepEqual(
    [value.stage, value.kind],
    [stage, kind],
    JSON.stringify(value),
  );
}
test("hear, match, correct the actual syllable, slow down, and restore tempo", () => {
  const sharp = take({ opts: { detune: { 4: 100 } }, focus: "dynamics" });
  expectResult(sharp, "pitch", "retry");
  assert.equal(sharp.noteIndex, 4);
  assert.match(sharp.title, /high/);
  for (const bpm of [72, 88, 120])
    expectResult(
      take({ bpm, focus: "pitch", opts: { vibrato: 35, noise: 0.001 } }),
      "pitch",
      "pass",
    );
  expectResult(take({ opts: { transpose: -1200 } }), "pitch", "retry");
  assert.match(take({ opts: { transpose: -1200 } }).title, /octave below/);
  assert.match(take({ opts: { transpose: 1200 } }).title, /octave above/);
});
test("separately articulated tenor opening survives device delay at different input rates", () => {
  for (const rate of [16000, 44100, 48000, 96000])
    expectResult(
      take({ rate, opts: { offset: 0.18, vibrato: 30 } }),
      "rhythm",
      "pass",
    );
});
test("a displaced syllable, omitted note, held-through rest, and short release give actionable feedback", () => {
  const late = take({ opts: { shifts: { 4: 0.15 } } });
  expectResult(late, "rhythm", "retry");
  assert.match(late.title, /late/);
  const missing = take({ opts: { omit: [4] } });
  assert.equal(missing.kind, "retry");
  const rest = take({ opts: { holds: { 3: 0.52 } } });
  expectResult(rest, "rhythm", "retry");
  assert.match(rest.title, /rest/);
  const cut = take({ opts: { holds: { 0: -0.3 } } });
  expectResult(cut, "rhythm", "retry");
  assert.match(cut.title, /release/);
});
test("a single sustained vowel never earns every repeated attack", () => {
  const custom = [0, 0.5, 1, 1.5].map((start, i) => ({
    start,
    length: 0.5,
    midi: 62,
    lyric: ["Hal", "le", "lu", "jah"][i],
    beat: start * 2,
  }));
  // True unbroken waveform: no attack, gap or envelope valley between the four syllables.
  const single = [{ ...custom[0], length: 2 }];
  const analyzer = new Analyzer(new WebAssembly.Instance(module), 48000);
  const frames = [];
  analyzer.push(sing(single, 2, 48000), (f) =>
    frames.push({ ...f, time: f.time - 0.45 }),
  );
  const review = evaluate({
    notes: custom,
    frames,
    bpm: 120,
    focus: "rhythm",
    duration: 2,
  });
  expectResult(review, "rhythm", "uncertain");
});
test("the singer carries a tied Kings and rearticulates the same pitch for and", () => {
  const index = score.phrases.findIndex((p) =>
    score.notes.some(
      (n) =>
        n.lyric.toLowerCase().startsWith("kings") &&
        n.duration === 5.5 &&
        n.beat >= p.startBeat &&
        n.beat < p.endBeat,
    ),
  );
  assert.ok(index >= 0);
  expectResult(take({ index }), "rhythm", "pass");
});
test("all 29 phrases can be rehearsed at source tempo, including pickup, melisma and final fermata", () => {
  for (let index = 0; index < score.phrases.length; index++) {
    const got = take({ index, bpm: 120 });
    assert.equal(
      got.kind,
      "pass",
      score.phrases[index].title + ": " + JSON.stringify(got),
    );
  }
});
test("a held-vowel dynamic is relative to microphone gain and comes after pitch and rhythm", () => {
  for (const gain of [0.12, 0.32]) {
    const opts = { gain, shapeIndex: 0, rampDb: 10 };
    expectResult(
      take({ focus: "dynamics", shape: "grow", opts }),
      "dynamics",
      "pass",
    );
    expectResult(
      take({ focus: "dynamics", shape: "taper", opts }),
      "dynamics",
      "retry",
    );
    expectResult(
      take({
        focus: "dynamics",
        shape: "taper",
        opts: { ...opts, rampDb: -10 },
      }),
      "dynamics",
      "pass",
    );
    expectResult(
      take({ focus: "dynamics", opts: { gain } }),
      "dynamics",
      "pass",
    );
    expectResult(
      take({ focus: "dynamics", dynamicsOK: false, opts }),
      "dynamics",
      "uncertain",
    );
    expectResult(
      take({ focus: "dynamics", opts: { ...opts, detune: { 0: -75 } } }),
      "pitch",
      "retry",
    );
  }
});
test("silence, room noise, clipping and a fragment never earn a pass", () => {
  for (const opts of [
    { silent: true },
    { silent: true, noise: 0.05 },
    { gain: 1.9 },
    { omit: [1, 2, 3, 4, 5, 6, 7] },
  ]) {
    expectResult(take({ opts }), "signal", "uncertain");
  }
});
test("recall survives serialization, requires at-tempo unaided rhythm and two distinct days", () => {
  let history = {};
  const attempt = {
    review: { kind: "pass", stage: "rhythm" },
    hidden: true,
    bpm: 120,
    target: 120,
    day: "2026-12-1",
  };
  for (const change of [
    { hidden: false },
    { bpm: 88 },
    { review: { kind: "retry", stage: "rhythm" } },
    { review: { kind: "pass", stage: "pitch" } },
  ])
    assert.deepEqual(
      recordRecall(history, "tenor/12", { ...attempt, ...change }),
      {},
    );
  history = recordRecall(history, "tenor/12", attempt);
  history = recordRecall(
    JSON.parse(JSON.stringify(history)),
    "tenor/12",
    attempt,
  );
  assert.equal(history["tenor/12"].length, 1);
  history = recordRecall(history, "tenor/12", { ...attempt, day: "2026-12-2" });
  assert.equal(history["tenor/12"].length, 2);
  assert.equal(concertHz(69), 440);
});

for (const part of ["soprano", "alto", "bass"]) {
  test(`repair the second Hallelujah in the ${part} register and withhold judgment in silence`, () => {
    const music = JSON.parse(readFileSync(new URL(
      `../public/score/hallelujah-${part}.json`, import.meta.url,
    )));
    const custom = getPassage(music, music.phrases[0], 100);
    const attempt = (opts) => take({ custom, opts });
    expectResult(attempt({}), "rhythm", "pass");
    const octave = attempt({ transpose: part === "bass" ? 1200 : -1200 });
    expectResult(octave, "pitch", "retry");
    assert.match(octave.title, /octave/);
    const delayed = attempt({ shifts: { 4: 0.18 } });
    expectResult(delayed, "rhythm", "retry");
    assert.equal(delayed.noteIndex, 4);
    assert.equal(attempt({ silent: true }).kind, "uncertain");
  });
}
