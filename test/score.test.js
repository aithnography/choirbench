import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const score = JSON.parse(
  readFileSync(
    new URL("../public/score/hallelujah-tenor.json", import.meta.url),
  ),
);
const at = (beat) => score.notes.find((note) => note.beat === beat);

test("the published tenor enters after three silent bars, at sounding pitch", () => {
  assert.equal(score.partId, "tenor");
  assert.equal(score.totalBeats / score.beatsPerBar, 94);
  assert.equal(score.notes.length, 387);
  assert.deepEqual(score.notes.slice(0, 4), [
    { beat: 12, duration: 1.5, midi: 66, lyric: "Hal" },
    { beat: 13.5, duration: 0.5, midi: 62, lyric: "le" },
    { beat: 14, duration: 0.5, midi: 62, lyric: "lu" },
    { beat: 14.5, duration: 0.5, midi: 62, lyric: "jah!" },
  ]);
  assert.deepEqual(
    [
      Math.min(...score.notes.map((n) => n.midi)),
      Math.max(...score.notes.map((n) => n.midi)),
    ],
    [50, 69],
  );
});

test("melismas, ties, rearticulated unisons, and the final fermata survive import", () => {
  // Keep singing "le" over this descending slur in m.7.
  assert.equal(at(24).lyric, "le");
  assert.deepEqual(at(24.5), { beat: 24.5, duration: 1, midi: 57, lyric: "—" });
  assert.equal(at(25.5).lyric, "lu");
  // One uninterrupted D4 crosses mm.75–76. The following D4 starts a new word.
  assert.deepEqual(at(296), {
    beat: 296,
    duration: 5.5,
    midi: 62,
    lyric: "Kings,",
  });
  assert.equal(at(300), undefined);
  assert.deepEqual(at(301.5), {
    beat: 301.5,
    duration: 0.5,
    midi: 62,
    lyric: "and",
  });
  assert.deepEqual(score.notes.at(-1), {
    beat: 372,
    duration: 4,
    midi: 57,
    lyric: "jah!",
    fermata: true,
  });
  assert.equal(score.notes.filter((n) => n.lyric === "—").length, 15);
});

test("every sung note belongs to exactly one complete practice phrase", () => {
  assert.equal(score.phrases.length, 29);
  let previousEnd = 0;
  const visited = [];
  for (const { startBeat, endBeat, title } of score.phrases) {
    assert.ok(startBeat >= previousEnd, title);
    const section = score.notes.filter(
      (n) => startBeat <= n.beat && n.beat < endBeat,
    );
    assert.ok(section.length > 0, title);
    assert.notEqual(section[0].lyric, "—", title);
    for (const note of section) {
      assert.ok(note.beat >= previousEnd, title);
      assert.ok(
        note.duration > 0 && note.beat + note.duration <= endBeat,
        title,
      );
      previousEnd = note.beat + note.duration;
      visited.push(note);
    }
    assert.equal(previousEnd, endBeat, title);
  }
  assert.deepEqual(visited, score.notes);
});

test("the reading line joins syllables and carries a word across a melisma", () => {
  const lineAt = (beat) =>
    score.phrases.find((phrase) => phrase.startBeat === beat).text;
  assert.equal(lineAt(12), "Hallelujah! Hallelujah!");
  assert.equal(lineAt(19), "Hallelujah! Hallelujah! Hallelujah!");
  assert.equal(lineAt(44), "For the Lord God Omnipotent reigneth!");
  assert.equal(lineAt(130), "The kingdom of this world is become");
  assert.equal(lineAt(205), "Forever and ever. Hallelujah! Hallelujah!");
  assert.equal(lineAt(294), "King of Kings, and Lord of Lords.");
  for (const { startBeat, endBeat, text } of score.phrases) {
    const sungLetters = score.notes
      .filter((n) => startBeat <= n.beat && n.beat < endBeat && n.lyric !== "—")
      .map((n) => n.lyric)
      .join("");
    assert.equal(text.replaceAll(" ", ""), sungLetters);
  }
});
