import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const scoreDir = new URL("../public/score/", import.meta.url);
const score = JSON.parse(
  readFileSync(new URL("hallelujah-tenor.json", scoreDir)),
);
const staves = score.phrases.map((_, i) =>
  readFileSync(
    new URL(`staves/${String(i + 1).padStart(2, "0")}.svg`, scoreDir),
    "utf8",
  ),
);

function noteSegments(svg) {
  return [...svg.matchAll(/<g\b[^>]*\bclass="note"[^>]*>/g)].map(([tag]) => {
    const value = (name) =>
      Number(tag.match(new RegExp(` data-${name}="([^"]+)"`))[1]);
    return {
      start: value("written-beat"),
      duration: value("written-duration"),
      attack: value("beat"),
      midi: value("midi"),
    };
  });
}

test("all 387 sounding notes map to visible written noteheads at the correct beats", () => {
  let written = 0;
  for (const [index, svg] of staves.entries()) {
    const phrase = score.phrases[index];
    const notes = score.notes.filter(
      (n) => phrase.startBeat <= n.beat && n.beat < phrase.endBeat,
    );
    const segments = noteSegments(svg);
    assert.equal(
      segments.length,
      (svg.match(/class="notehead"/g) || []).length,
    );
    assert.equal(
      (svg.match(/class="syl"/g) || []).length,
      notes.filter((n) => n.lyric !== "—").length,
    );
    for (const note of notes) {
      const spans = segments.filter((s) => s.attack === note.beat);
      assert.ok(spans.length > 0, `Missing note on ${note.beat}`);
      let cursor = note.beat;
      for (const span of spans) {
        assert.equal(span.midi, note.midi);
        assert.equal(span.start, cursor);
        cursor += span.duration;
      }
      assert.equal(cursor, note.beat + note.duration);
    }
    assert.equal(new Set(segments.map((s) => s.attack)).size, notes.length);
    assert.match(svg, /class="clef">\s*<use xlink:href="#E052-/); // SMuFL gClef8vb
    assert.equal((svg.match(/class="keyAccid"/g) || []).length, 2);
    assert.match(svg, /class="meterSig"/);
    assert.match(svg, /role="img" aria-labelledby=/);
    assert.match(svg, /class="measure" data-bar="[0-9]+"/);
    assert.doesNotMatch(svg, /<script|href="https?:/);
    written += segments.length;
  }
  assert.equal(written, 391); // 387 vocal attacks, four additional tied heads
});

test("the notation places F♯4 on the octave-treble top line and retains musical phrasing", () => {
  const opening = staves[0];
  const staffTop = opening.match(
    /class="staff">\s*<path d="M[\d.]+ ([\d.]+) L/,
  )[1];
  const firstHead = opening.match(
    /class="notehead"[^>]*>\s*<use [^>]*translate\([\d.]+, ([\d.]+)\)/,
  )[1];
  assert.equal(firstHead, staffTop);
  assert.match(staves[1], /class="slur"/);
  assert.match(
    staves[1],
    /class="rest" data-written-beat="19" data-written-duration="0.5"/,
  );
  const kings = noteSegments(staves[22]).filter((s) => s.attack === 296);
  assert.deepEqual(
    kings.map((s) => [s.start, s.duration]),
    [
      [296, 4],
      [300, 1.5],
    ],
  );
  assert.equal((staves[22].match(/class="tie"/g) || []).length, 2);
  assert.match(staves.at(-1), /class="fermata"/);
});
