// Editorial rehearsal divisions, using the one-based phrase numbers in the
// Handel tenor edition. Each larger unit keeps the music between its phrases.
const tenorSections = [
  [1, 3, "Opening Hallelujahs"],
  [4, 10, "For the Lord God omnipotent reigneth"],
  [11, 12, "The kingdom of this world"],
  [13, 20, "He shall reign for ever and ever"],
  [21, 25, "King of Kings"],
  [26, 29, "Final entries and cadence"],
];
const tenorRuns = [
  [1, 12, "Opening through “of His Christ”"],
  [13, 29, "“And He shall reign” through the final cadence"],
];

export function practicePassages(score) {
  const thisEdition =
    score.pieceId === "handel-hallelujah" && score.partId === "tenor";
  const sections = score.sections ?? (thisEdition ? tenorSections : []);
  const runs = score.longRuns ?? (thisEdition ? tenorRuns : []);
  const singles = score.phrases.map((p, i) => ({
    ...p,
    first: i,
    last: i,
    group: "Individual phrases",
    unit: "phrase",
  }));
  const passages = [...singles];
  function join(
    firstNumber,
    lastNumber,
    title,
    group,
    unit,
    withPrelude = false,
  ) {
    const first = firstNumber - 1,
      last = lastNumber - 1;
    passages.push({
      title,
      group,
      unit,
      first,
      last,
      startBeat: withPrelude ? 0 : singles[first].startBeat,
      endBeat: unit === "chorus" ? score.totalBeats : singles[last].endBeat,
      text: singles
        .slice(first, last + 1)
        .map((p) => p.text)
        .join(" "),
    });
  }
  for (const [first, last] of sections) {
    if (last === first + 1) continue;
    for (let i = first; i < last; i += 2)
      join(
        i,
        i + 1,
        "Phrases " + i + "–" + (i + 1) + " · " + singles[i - 1].title,
        "Linked pairs",
        "pair",
      );
  }
  for (const [first, last, title] of sections)
    join(first, last, title, "Musical sections", "section");
  for (const [first, last, title] of runs)
    join(first, last, title, "Long runs", "section", first === 1);
  join(1, singles.length, "Whole chorus", "Full movement", "chorus", true);
  return passages;
}

export function largerPassage(passages, current) {
  return passages.find(
    (p) =>
      p.first <= current.first &&
      p.last >= current.last &&
      p.last - p.first > current.last - current.first,
  );
}

export function systemsFor(score, passage, figure) {
  const systems = [];
  for (let i = passage.first; i <= passage.last; i++) {
    const p = score.phrases[i];
    if (
      figure &&
      (p.endBeat <= figure.startBeat || p.startBeat >= figure.endBeat)
    )
      continue;
    const start = i === passage.first ? passage.startBeat : p.startBeat;
    const end =
      i === passage.last ? passage.endBeat : score.phrases[i + 1].startBeat;
    const ordinary =
      passage.first === passage.last ||
      (i === 0 && start > 0) ||
      (i === passage.last &&
        score.phrases[i + 1] &&
        end !== score.phrases[i + 1].startBeat);
    systems.push(
      (score.partId === "tenor" ? "" : score.partId + "/") +
        (ordinary ? "staves/" : "systems/") + String(i + 1).padStart(2, "0"),
    );
  }
  return systems;
}
