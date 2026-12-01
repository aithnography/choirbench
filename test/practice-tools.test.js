import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { entranceWindow, assessEntrance } from "../public/entrances.js";
import { shortPlan, updateTrouble } from "../public/short-practice.js";
import {
  CaptureWindow,
  replayBar,
  barAudio,
} from "../public/audio/take-replay.js";
import { concertHz } from "../public/practice.js";
import { practicePassages } from "../public/passages.js";
const score = JSON.parse(
  readFileSync(
    new URL("../public/score/hallelujah-tenor.json", import.meta.url),
  ),
);
const passages = practicePassages(score);

test("enter on the pickup at bar 33 after two actual bars and distinguish pitch, pulse, noise and route delay", () => {
  const n = score.notes.find((n) => n.beat === 131);
  assert.deepEqual(entranceWindow(n), { startBeat: 123, endBeat: 131 });
  const voice = (at, midi = n.midi) =>
    Array.from({ length: 40 }, (_, i) => ({
      time: at + i / 100,
      hz: concertHz(midi),
      confidence: 1,
      db: -24,
      peak: 0.15,
    }));
  const judge = (frames, delay = 0) =>
    assessEntrance(frames, n, 120, -70, delay);
  assert.equal(judge(voice(0.05)).kind, "pass");
  assert.match(judge(voice(-0.27)).title, /early/);
  assert.match(judge(voice(0.36)).title, /late/);
  assert.match(judge(voice(0.02, 61)).title, /low/);
  assert.equal(judge(voice(0), 0.2).kind, "uncertain");
  assert.equal(judge([...voice(-1), ...voice(0)]).kind, "uncertain");
  assert.equal(judge([]).kind, "uncertain");
  const gradual = Array.from({ length: 12 }, (_, i) => ({
    time: -0.24 + i / 100,
    hz: 0,
    confidence: 0,
    db: -38,
    peak: 0.05,
  }));
  assert.equal(judge([...gradual, ...voice(-0.12)]).kind, "uncertain");
  const patchy = voice(0).map((f, i) =>
    i < 9 ? f : { ...f, confidence: 0.5 },
  );
  assert.equal(judge(patchy).kind, "uncertain");
});

test("short sessions choose a due recall that fits, a recurring score position and the preceding phrase", () => {
  const beat = 131,
    n = score.notes.find((n) => n.beat === beat);
  const miss = { kind: "retry", stage: "rhythm", noteIndex: 0 };
  let trouble = updateTrouble({}, [n], miss, 101);
  trouble = updateTrouble(trouble, [n], miss, 102);
  assert.equal(
    updateTrouble(trouble, [n], { kind: "uncertain", stage: "rhythm" }, 102)[
      beat
    ].count,
    2,
  );
  assert.equal(
    updateTrouble(trouble, [n], { kind: "pass", stage: "pitch" }, 102)[beat]
      .count,
    2,
  );
  assert.equal(
    updateTrouble(trouble, [n], { kind: "pass", stage: "rhythm" }, 102)[beat]
      .count,
    1,
  );
  const calendar = [
    { passage: passages[1], index: 1, due: 94 },
    { passage: passages.at(-1), index: passages.length - 1, due: 90 },
  ];
  const p = shortPlan(score, passages[0], calendar, trouble, 102, 120);
  assert.deepEqual(
    [
      p.due,
      p.opening,
      p.beat,
      p.spot,
      p.context.first,
      p.context.last,
      p.repeats,
    ],
    [true, 1, 131, 10, 9, 10, 2],
  );
  const fresh = shortPlan(score, passages[0], [], trouble, 150, 88);
  assert.deepEqual(
    [
      fresh.due,
      fresh.spot,
      fresh.context.first,
      fresh.context.last,
      fresh.repeats,
    ],
    [false, 0, 0, 1, 0],
  );
});

test("local replay captures only the take and slices an exact bar including a tie and written rest", () => {
  const chunks = [],
    start = 773,
    length = 23013,
    rate = 8000;
  const capture = new CaptureWindow(
    start,
    start + length,
    (offset, pcm, used) => chunks.push({ offset, pcm, used }),
  );
  let finished = false;
  for (let i = 0; !finished; i += 128) {
    const input = Float32Array.from({ length: 128 }, (_, j) =>
      i + j < start || i + j >= start + length
        ? 0.9
        : ((i + j - start) % 13) / 32,
    );
    finished = capture.push(input, i);
  }
  assert.deepEqual(
    chunks.map((c) => c.used),
    [8192, 8192, 6629],
  );
  const excerpt = replayBar({ startBeat: 14, endBeat: 19 }, 5, 120, [
    { beat: 15, duration: 2, midi: 60 },
    { beat: 18, duration: 1, midi: 62 },
  ]);
  assert.deepEqual(
    [
      excerpt.offset,
      excerpt.length,
      ...excerpt.model.map((n) => [n.start, n.length]),
    ],
    [1, 1.5, [0, 0.5], [1, 0.5]],
  );
  const context = {
    createBuffer(ch, len) {
      const samples = new Float32Array(len);
      return { getChannelData: () => samples };
    },
  };
  const samples = barAudio(
    context,
    { rate, length, chunks },
    excerpt,
  ).getChannelData(0);
  assert.equal(samples.length, 12000);
  for (const i of [0, 191, 192, 11999])
    assert.ok(Math.abs(samples[i] - ((i + 8000) % 13) / 32) < 0.00004);
});
