import test from "node:test";
import assert from "node:assert/strict";
import { phraseEvents } from "../public/audio/mixer.js";
import { readFileSync } from "node:fs";
const tracks = ["voices", "instruments"].flatMap(
  (section) =>
    JSON.parse(
      readFileSync(
        new URL(
          "../public/ensemble/" + section + "/tracks.json",
          import.meta.url,
        ),
      ),
    ).tracks,
);

test("a phrase cut inherits ringing notes and the orchestra stays in its written rests at any rehearsal tempo", () => {
  const tenor = tracks.find((t) => t.id === "tenor");
  const drums = tracks.find((t) => t.id === "timpani");
  assert.equal(
    phraseEvents(drums, { startBeat: 12, endBeat: 19 }, 88).length,
    0,
  );
  for (const bpm of [48, 88, 120, 144]) {
    const sustained = phraseEvents(
      tenor,
      { startBeat: 300, endBeat: 301 },
      bpm,
    );
    assert.equal(sustained.length, 1); // One attack on "Kings" across the barline.
    assert.equal(sustained[0].start, (-4 * 60) / bpm);
    assert.equal(sustained[0].end, 60 / bpm);
    assert.equal(
      sustained[0].sample.midi + 12 * Math.log2(sustained[0].rate),
      62,
    );
    const firstHit = phraseEvents(
      drums,
      { startBeat: 55, endBeat: 56 },
      bpm,
    )[0];
    assert.equal(firstHit.start, (0.5 * 60) / bpm);
    assert.equal(firstHit.sample.loopEnd, undefined);
  }
});
