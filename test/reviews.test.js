import test from "node:test";
import assert from "node:assert/strict";
import { dueDay, nextReview, practiceDay } from "../public/reviews.js";

const pass = { kind: "pass", stage: "rhythm" };
const miss = { kind: "retry", stage: "pitch" };

test("learn a phrase, retrieve it on a later day, repair a lapse, and return a week after the next recall", () => {
  const day = practiceDay(new Date(2026, 11, 30, 23, 55));
  const first = nextReview(null, day, pass, false);
  assert.equal(first, practiceDay(new Date(2027, 0, 1, 0, 5)));
  assert.equal(nextReview(first, day + 1, pass, true), first);
  assert.equal(nextReview(first, first, pass, false), first);
  assert.equal(
    nextReview(first, first, { stage: "rhythm", kind: "uncertain" }, true),
    first,
  );
  assert.equal(
    nextReview(first, first, { stage: "signal", kind: "retry" }, true),
    first,
  );
  const weekly = nextReview(first, first, pass, true);
  assert.equal(weekly, first + 7);
  assert.equal(nextReview(weekly, first, miss, true), weekly);
  const repair = nextReview(weekly, weekly + 3, miss, true);
  assert.equal(repair, weekly + 5);
  assert.equal(nextReview(repair, repair, pass, true), repair + 7);
  assert.equal(
    nextReview(null, day, { kind: "pass", stage: "pitch" }, false),
    null,
  );
});

test("existing recall marks restore a due date without changing them, including the old unpadded format", () => {
  const previous = ["2026-3-7", "2026-3-8"];
  const day = practiceDay(new Date(2026, 2, 10));
  assert.equal(dueDay(null, previous), day);
  assert.equal(dueDay(day + 7, previous), day + 7);
  assert.equal(dueDay(null, ["2026-02-30", "2026-13-2", false]), null);
  assert.equal(dueDay("invalid", {}), null);
  assert.deepEqual(previous, ["2026-3-7", "2026-3-8"]);
});
