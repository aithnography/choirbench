// Written dynamics are relative to the singer and the microphone position.
// These reference levels live in memory for the current input only.
export const names = { p: "piano", f: "forte", ff: "fortissimo" };
export const modelGain = { p: 0.065, f: 0.13, ff: 0.205 };
export const stages = [
  { mark: "p", start: 1.1, text: "Sing softly on an easy pitch." },
  {
    mark: "f",
    start: 3.9,
    text: "Use the same pitch and vowel, with a comfortably full sound.",
  },
  {
    mark: "ff",
    start: 6.7,
    text: "Give the same vowel a comfortably stronger sound. Stay free of strain.",
  },
];
export const holdTime = 1.95;
function middle(values) {
  const data = [...values].sort((a, b) => a - b);
  const mid = Math.floor(data.length / 2);
  return data.length % 2 ? data[mid] : (data[mid - 1] + data[mid]) / 2;
}
export function applyMarkings(notes, marks) {
  let next = 0;
  for (const n of notes) {
    while (next < marks.length && marks[next].beat <= n.beat) next++;
    if (next) {
      n.dynamic = marks[next - 1].mark;
      n.dynamicStart = marks[next - 1].beat;
    }
  }
}
export function referenceLevels(frames) {
  const room = frames.filter((f) => f.time >= 0 && f.time < 0.8);
  if (room.length < 20)
    return {
      issue: "The room check was interrupted. Try setting your levels again.",
    };
  const floor = Math.max(-64, middle(room.map((f) => f.db)) + 9);
  const refs = {};
  const pitches = [];
  for (const { mark, start } of stages) {
    const part = frames.filter(
      (f) => f.time >= start + 0.3 && f.time <= start + holdTime - 0.1,
    );
    const voiced = part.filter(
      (f) => f.hz > 0 && f.confidence >= 0.85 && f.db >= floor,
    );
    if (voiced.length < 60 || voiced.some((f) => f.peak >= 0.985))
      return {
        issue:
          "The microphone needs a clear, unclipped vowel at each level. Keep it in one place and try again.",
      };
    const db = voiced.map((f) => f.db).sort((a, b) => a - b);
    const hz = voiced.map((f) => f.hz).sort((a, b) => a - b);
    const low = Math.floor((voiced.length - 1) * 0.15),
      high = Math.floor((voiced.length - 1) * 0.85);
    if (db[high] - db[low] > 5 || hz[high] / hz[low] > 2 ** (2 / 12))
      return {
        issue:
          "Hold each reference vowel at one steady pitch and level, then take a breath.",
      };
    refs[mark] = middle(voiced.map((f) => f.db));
    pitches.push(middle(voiced.map((f) => f.hz)));
  }
  if (Math.max(...pitches) / Math.min(...pitches) > 2 ** (2 / 12))
    return {
      issue:
        "Use the same comfortable pitch for all three vowels so their levels can be compared.",
    };
  if (refs.f - refs.p < 4 || refs.ff - refs.f < 2.5)
    return {
      issue:
        "Those levels sounded too similar at this microphone. Check its gain and distance, or practice by ear. Keep the strongest sound comfortable.",
    };
  return { levels: refs, midi: 69 + 12 * Math.log2(middle(pitches) / 440) };
}

// Within three semitones use the nearest sampled register. Between measured
// pitches interpolate in dB; a large unmeasured interval calls for another reference.
export function levelsAt(bands, pitch) {
  if (!bands?.length) return null;
  const sorted = [...bands].sort((a, b) => a.midi - b.midi);
  const below = sorted.filter((b) => b.midi <= pitch).at(-1),
    above = sorted.find((b) => b.midi >= pitch);
  if (
    below &&
    above &&
    above.midi > below.midi &&
    above.midi - below.midi <= 12.1
  ) {
    const fraction = (pitch - below.midi) / (above.midi - below.midi);
    return Object.fromEntries(
      Object.keys(names).map((mark) => [
        mark,
        below.levels[mark] +
          fraction * (above.levels[mark] - below.levels[mark]),
      ]),
    );
  }
  const nearest = sorted.reduce((a, b) =>
    Math.abs(a.midi - pitch) <= Math.abs(b.midi - pitch) ? a : b,
  );
  return Math.abs(nearest.midi - pitch) <= 3.15 ? nearest.levels : null;
}
export function writtenReview(checks, bands) {
  const uncertain = (title, detail) => ({
    stage: "dynamics",
    kind: "uncertain",
    title,
    detail,
  });
  if (!checks.some((c) => c.n.dynamic))
    return uncertain(
      "No written dynamic here.",
      "Follow the score and the conductor’s direction for this passage.",
    );
  if (!bands?.length)
    return {
      ...uncertain(
        "Set your own dynamic levels.",
        "Sing the reference pitch at p, f and ff so the microphone can compare this passage with your own voice.",
      ),
      needsCalibration: true,
    };
  const groups = new Map();
  for (const c of checks) {
    if (!c.n.dynamic || c.coverage < 0.42 || c.segment.length < 3) continue;
    const key = c.n.dynamicStart + "/" + Math.floor(c.n.beat / 8);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c);
  }
  let measured = 0,
    total = 0;
  for (const group of groups.values()) {
    if (group.reduce((t, c) => t + c.segment.length, 0) < 12) continue;
    const matched = group
      .map((c) => ({
        c,
        refs: levelsAt(bands, c.n.midi),
        actual: middle(c.segment.map((f) => f.db)),
      }))
      .filter((x) => x.refs);
    if (matched.length < Math.ceil(group.length / 2)) {
      const missing = group.filter((c) => !levelsAt(bands, c.n.midi));
      return {
        ...uncertain(
          "Add a reference in this register.",
          "Pitch affects recorded level. Use the new reference pitch, or keep studying the markings by ear.",
        ),
        calibrationMidi: Math.round(middle(missing.map((c) => c.n.midi))),
        needsCalibration: true,
      };
    }
    total += group.length;
    const { n, i } = matched[0].c;
    if (
      middle(matched.map((x) => x.actual - x.refs.p)) < -6 ||
      middle(matched.map((x) => x.actual - x.refs.ff)) > 6
    )
      return uncertain(
        "The level is outside your reference range.",
        "Check the mic position and set your levels again if it moved.",
      );
    const distances = Object.keys(names)
      .map((mark) => ({
        mark,
        d: middle(matched.map((x) => Math.abs(x.actual - x.refs[mark]))),
      }))
      .sort((a, b) => a.d - b.d);
    const bar = 1 + Math.floor(n.beat / 4),
      target = n.dynamic;
    if (distances[1].d - distances[0].d < 1)
      return {
        ...uncertain(
          "The dynamic was between two levels.",
          "Bar " +
            bar +
            " calls for " +
            target +
            " (" +
            names[target] +
            "). Try that entry again at the same mic distance.",
        ),
        noteIndex: i,
      };
    if (distances[0].mark !== target)
      return {
        stage: "dynamics",
        kind: "retry",
        noteIndex: i,
        title: "Bring out the written " + target + ".",
        detail:
          "In bar " +
          bar +
          " your level was closer to your " +
          names[distances[0].mark] +
          ". Recall your " +
          names[target] +
          " sound on “" +
          n.lyric +
          "”.",
      };
    measured += matched.length;
  }
  if (!measured)
    return uncertain(
      "Too little voice to compare levels.",
      "Try the passage at a comfortable tempo with the microphone in the same position.",
    );
  return {
    stage: "dynamics",
    kind: "pass",
    title: "You matched the written dynamics.",
    detail:
      "Compared " +
      measured +
      " of " +
      total +
      " measurable notes with your p, f and ff in a similar register.",
  };
}
