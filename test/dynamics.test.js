import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  applyMarkings,
  holdTime,
  referenceLevels,
  stages,
  writtenReview,
} from "../public/dynamics.js";
const source = JSON.parse(
  readFileSync(new URL("../public/score/tenor-dynamics.json", import.meta.url)),
);
const score = JSON.parse(
  readFileSync(
    new URL("../public/score/hallelujah-tenor.json", import.meta.url),
  ),
);
applyMarkings(score.notes, source.marks);
const refs = { p: -36, f: -24, ff: -18 };
function sampleRefs(levels, shift = 0) {
  return Array.from({ length: 900 }, (_, i) => {
    const time = i / 100,
      step = stages.find((s) => time >= s.start && time < s.start + holdTime);
    return {
      time,
      confidence: step ? 0.98 : 0,
      hz: step ? 220 : 0,
      peak: 0.3,
      db: step ? levels[step.mark] + shift : -74,
    };
  });
}
test("establish three personal dynamics without grading an unclear or compressed pair", () => {
  assert.deepEqual(referenceLevels(sampleRefs(refs)).levels, refs);
  assert.deepEqual(referenceLevels(sampleRefs(refs, 5)).levels, {
    p: -31,
    f: -19,
    ff: -13,
  });
  assert.ok(referenceLevels(sampleRefs({ ...refs, ff: -23 })).issue);
  assert.ok(
    referenceLevels(sampleRefs(refs).map((f) => ({ ...f, peak: 1 }))).issue,
  );
  assert.ok(
    referenceLevels(
      sampleRefs(refs).map((f) => ({
        ...f,
        db: f.db + 7 * Math.sin(5 * f.time),
      })),
    ).issue,
  );
});
test("grade piano, forte and fortissimo relative to one singer across written changes", () => {
  const targets = [12, 131, 147, 171, 266, 276.5, 294].map((beat) =>
    score.notes.find((n) => n.beat === beat),
  );
  assert.deepEqual(
    targets.map((n) => n.dynamic),
    ["f", "p", "f", "f", "ff", "f", "ff"],
  );
  const bands = (levels) => [50, 62, 69].map((midi) => ({ midi, levels }));
  const checks = (shift = 0) =>
    targets.map((n, i) => ({
      i,
      n,
      coverage: 1,
      segment: Array.from({ length: 25 }, () => ({
        db: refs[n.dynamic] + shift,
      })),
    }));
  assert.equal(writtenReview(checks(), bands(refs)).kind, "pass");
  assert.equal(
    writtenReview(checks(4), bands({ p: -32, f: -20, ff: -14 })).kind,
    "pass",
  );
  const soft = checks();
  soft[1].segment.forEach((f) => (f.db = refs.f));
  assert.equal(writtenReview(soft, bands(refs)).noteIndex, 1);
  assert.equal(
    writtenReview(checks(), [{ midi: 50, levels: refs }]).kind,
    "uncertain",
  );
  const quiet = checks();
  quiet[4].segment.forEach((f) => (f.db = refs.f));
  assert.equal(writtenReview(quiet, bands(refs)).noteIndex, 4);
  assert.equal(writtenReview(checks(), null).kind, "uncertain");
  const equivocal = checks();
  equivocal[0].segment.forEach((f) => (f.db = (refs.f + refs.ff) / 2));
  assert.equal(writtenReview(equivocal, bands(refs)).kind, "uncertain");
});
