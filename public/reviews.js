// Use calendar dates in the singer's time zone. A rehearsal day can be 23 or
// 25 hours long when the clocks change.
const dayMs = 86400000;
export function practiceDay(date = new Date()) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / dayMs;
}

export function reviewDate(day) {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(day * dayMs);
}

export function dueDay(saved, recallDays) {
  if (Number.isSafeInteger(saved) && saved >= 0 && saved < 1000000)
    return saved;
  // Earlier versions kept up to two unpadded local YYYY-M-D recall dates.
  if (!Array.isArray(recallDays)) return null;
  let last = -Infinity;
  for (const stamp of recallDays) {
    if (!/^\d{4}-\d{1,2}-\d{1,2}$/.test(stamp)) continue;
    const [year, month, day] = stamp.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCMonth() === month - 1 && date.getUTCDate() === day)
      last = Math.max(last, date.getTime() / dayMs);
  }
  return Number.isFinite(last) ? last + 2 : null;
}

export function nextReview(due, today, review, scheduled) {
  const complete =
    review.kind === "pass" && ["rhythm", "dynamics"].includes(review.stage);
  if (due === null) return complete ? today + 2 : null;
  if (!scheduled || today < due) return due;
  if (complete) return today + 7;
  if (review.kind === "retry" && ["pitch", "rhythm"].includes(review.stage))
    return today + 2;
  return due;
}
