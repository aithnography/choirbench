// Store only written note positions and correction types, within this part.
export function updateTrouble(saved, notes, review, day) {
  const next = { ...saved };
  const n = notes[review.noteIndex];
  if (
    review.kind === "retry" &&
    n &&
    ["pitch", "rhythm", "dynamics"].includes(review.stage)
  ) {
    const old = next[n.beat];
    next[n.beat] = {
      count: Math.min(8, (Number(old?.count) || 0) + 1),
      stage: review.stage,
      day,
    };
  } else if (review.kind === "pass") {
    const stages = ["pitch", "rhythm", "dynamics"];
    for (const n of notes) {
      const old = next[n.beat];
      if (!old || stages.indexOf(old.stage) > stages.indexOf(review.stage))
        continue;
      if (old.count > 1) next[n.beat] = { ...old, count: old.count - 1 };
      else delete next[n.beat];
    }
  }
  return next;
}

export function shortPlan(score, selected, calendar, trouble, today, tempo) {
  const singles = score.phrases;
  const due = calendar
    .filter(
      ({ due, passage }) =>
        due !== null &&
        due <= today &&
        ((passage.endBeat - passage.startBeat) * 60) / tempo <= 65,
    )
    .sort((a, b) => a.due - b.due || a.index - b.index)[0];
  const opening = due?.index ?? selected.first;
  const candidate = score.notes
    .map((note) => ({ note, entry: trouble[note.beat] }))
    .filter(({ entry }) => entry?.count > 0 && entry.day >= today - 30)
    .sort(
      (a, b) => b.entry.count - a.entry.count || b.entry.day - a.entry.day,
    )[0];
  const target =
    candidate?.note ?? score.notes.find((n) => n.beat >= selected.startBeat);
  const spot = singles.findIndex(
    (p) => p.startBeat <= target.beat && target.beat < p.endBeat,
  );
  const first = Math.max(0, spot - 1);
  const last = spot === 0 ? Math.min(1, singles.length - 1) : spot;
  const context = {
    first,
    last,
    startBeat: singles[first].startBeat,
    endBeat: singles[last].endBeat,
    text: singles
      .slice(first, last + 1)
      .map((p) => p.text)
      .join(" "),
    unit: "pair",
    title: "Phrases " + (first + 1) + "–" + (last + 1),
  };
  return {
    opening,
    due: Boolean(due),
    beat: target.beat,
    stage: candidate?.entry.stage ?? "pitch",
    repeats: candidate?.entry.count ?? 0,
    spot,
    context,
  };
}
