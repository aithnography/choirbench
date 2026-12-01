import { writtenReview } from "./dynamics.js";

export const concertHz = (midi) => 440 * 2 ** ((midi - 69) / 12);
export const noteName = (midi) =>
  ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "G♯", "A", "B♭", "B"][midi % 12] +
  (Math.floor(midi / 12) - 1);
export const median = (values) => quantile(values, 0.5);
function quantile(values, fraction) {
  if (!values.length) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const at = (sorted.length - 1) * fraction;
  return (
    sorted[Math.floor(at)] +
    (at % 1) * (sorted[Math.ceil(at)] - sorted[Math.floor(at)])
  );
}
export function getPassage(score, phrase, bpm) {
  const seconds = 60 / bpm;
  return score.notes
    .filter((n) => n.beat >= phrase.startBeat && n.beat < phrase.endBeat)
    .map((n) => ({
      ...n,
      start: (n.beat - phrase.startBeat) * seconds,
      length: n.duration * seconds,
    }));
}

export function soundingNoteIndex(notes, time) {
  let lo = 0,
    hi = notes.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (notes[mid].start <= time) lo = mid + 1;
    else hi = mid;
  }
  const n = notes[lo - 1];
  return n && time < n.start + n.length ? lo - 1 : -1;
}

// Work on a short musical figure, keeping a pickup or preceding rest audible.
// A continuation syllable belongs with the note that began its vowel.
export function repairFigure(notes, index, phrase) {
  let first = index,
    last = index;
  const gapBefore = (i) =>
    notes[i].beat - notes[i - 1].beat - notes[i - 1].duration;
  while (first > 0 && index - first < 2 && gapBefore(first) < 0.5) first--;
  while (
    last + 1 < notes.length &&
    last - index < 2 &&
    gapBefore(last + 1) < 0.5
  )
    last++;
  // Finish short words (e.g. all four syllables of Hallelujah). The edition's
  // underlay already supplies the corresponding unbroken English text.
  const words = (phrase.text || "").toLowerCase().match(/[a-z]+/g) || [];
  let word = 0,
    part = "";
  const ids = notes.map((n) => {
    if (n.lyric === "—") return null;
    const syllable = n.lyric.toLowerCase().replace(/[^a-z]/g, "");
    const id = word;
    part += syllable;
    if (part === words[word]) {
      word++;
      part = "";
    }
    return id;
  });
  if (word === words.length && words.length && !part) {
    for (let i = 1; i < ids.length; i++)
      if (ids[i] === null) ids[i] = ids[i - 1];
    while (first > 0 && ids[first] === ids[first - 1]) first--;
    while (last + 1 < notes.length && ids[last] === ids[last + 1]) last++;
  }
  while (first > 0 && notes[first].lyric === "—") first--;
  while (last + 1 < notes.length && notes[last + 1].lyric === "—") last++;
  const precedingEnd = first
    ? notes[first - 1].beat + notes[first - 1].duration
    : phrase.startBeat;
  const startBeat = Math.max(precedingEnd, notes[first].beat - 1);
  const lastNote = notes[last];
  const endBeat = Math.min(
    notes[last + 1]?.beat ?? phrase.endBeat,
    lastNote.beat + lastNote.duration + 1,
  );
  return {
    startBeat,
    endBeat,
    text: notes
      .slice(first, last + 1)
      .map((n) => n.lyric)
      .join(" · "),
  };
}

function voiced(frame, floor) {
  return frame.hz > 0 && frame.confidence >= 0.85 && frame.db >= floor;
}
// Observations are in audio-clock order. A note only needs its own samples,
// even when the capture is several minutes long.
function frameWindow(frames, from, to) {
  let low = 0,
    high = frames.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (frames[mid].time < from) low = mid + 1;
    else high = mid;
  }
  let end = low;
  while (end < frames.length && frames[end].time <= to) end++;
  return frames.slice(low, end);
}

function sangDuringRest(good, from, to, allowedSeconds) {
  const inRest = frameWindow(good, from, to);
  if (inRest.length * 0.01 > allowedSeconds) return true;
  // A clearly sustained entry within several empty bars is significant even
  // when it occupies only a small fraction of the entire orchestral rest.
  if (to - from < 1) return false;
  let first;
  for (let i = 0; i < inRest.length; i++) {
    if (i === 0 || inRest[i].time - inRest[i - 1].time > 0.035)
      first = inRest[i].time;
    if (inRest[i].time - first >= 0.42) return true;
  }
  return false;
}
// Find acoustic evidence before inspecting score timings. Voiced consonants can
// separate repeated syllables by an energy dip without interrupting periodicity.
export function findAttacks(frames, floor) {
  const attacks = [];
  let previousVoiced = -Infinity;
  let stablePitch = 0;
  let valley = null;
  let recentMax = -120;
  function add(time) {
    if (!attacks.length || time - attacks.at(-1) > 0.074) attacks.push(time);
  }
  for (let i = 0; i < frames.length - 2; i++) {
    const f = frames[i];
    if (!voiced(f, floor)) continue;
    const next = frames.slice(i, i + 3);
    if (next.some((n) => !voiced(n, floor))) continue;
    const pitch = 1200 * Math.log2(median(next.map((n) => n.hz)) / 440);
    if (f.time - previousVoiced > 0.045) {
      add(f.time);
      stablePitch = pitch;
      recentMax = f.db;
      valley = null;
    } else {
      if (Math.abs(pitch - stablePitch) >= 82) {
        // A local, persistent step distinguishes an interval from a vibrato sweep.
        const past = frames
          .slice(Math.max(0, i - 4), i)
          .filter((n) => voiced(n, floor));
        if (
          past.length &&
          Math.abs(
            1200 *
              Math.log2(
                median(past.map((n) => n.hz)) / median(next.map((n) => n.hz)),
              ),
          ) > 62
        ) {
          add(f.time);
        }
        stablePitch = pitch;
      } else stablePitch += 0.14 * (pitch - stablePitch);
      if (recentMax - f.db > 5 && (!valley || f.db < valley.db)) valley = f;
      if (valley && f.time - valley.time > 0.1) valley = null;
      if (valley && f.db - valley.db >= 4.5) {
        add(valley.time + 0.01);
        valley = null;
        recentMax = f.db;
      }
      recentMax = Math.max(f.db, recentMax - 0.35);
    }
    previousVoiced = f.time;
  }
  return attacks;
}

// Pairing a plausible attack replaces the cost of one omission (1) and one
// extra attack (0.55). Find the highest-saving time-ordered sequence. The
// prefix tree stores only candidate pairs near the predicted beat, so a full
// movement does not allocate the dense notes × attacks matrix for each offset.
function match(notes, attacks, offset, tolerance) {
  const tree = new Array(attacks.length + 1);
  const empty = { saving: 0 };
  const bestBefore = (end) => {
    let best = empty;
    for (let k = end; k > 0; k -= k & -k)
      if (tree[k] && tree[k].saving > best.saving) best = tree[k];
    return best;
  };
  let first = 0;
  for (let i = 0; i < notes.length; i++) {
    const target = notes[i].start + offset;
    while (first < attacks.length && attacks[first] <= target - 1.5 * tolerance)
      first++;
    // Reverse order keeps two attacks on this same note from pairing together.
    let end = first;
    while (end < attacks.length && attacks[end] < target + 1.5 * tolerance)
      end++;
    for (let j = end - 1; j >= first; j--) {
      const prev = bestBefore(j);
      const saving =
        prev.saving + 1.55 - Math.abs(attacks[j] - target) / tolerance;
      const pair = { saving, prev, note: i, time: attacks[j] };
      for (let k = j + 1; k < tree.length; k += k & -k)
        if (!tree[k] || saving >= tree[k].saving) tree[k] = pair;
    }
  }
  const best = bestBefore(attacks.length);
  const times = Array(notes.length).fill(null);
  for (let pair = best; pair.prev; pair = pair.prev)
    times[pair.note] = pair.time;
  return { cost: notes.length + 0.55 * attacks.length - best.saving, times };
}
function aligned(notes, attacks, beat) {
  const tolerance = Math.min(0.19, 0.29 * beat);
  let best = null;
  for (let step = -12; step <= 12; step++) {
    const offset = step * 0.025;
    const trial = match(notes, attacks, offset, tolerance);
    const cost = trial.cost + 0.2 * Math.abs(offset);
    if (!best || cost < best.cost) best = { ...trial, cost, offset };
  }
  const differences = best.times.flatMap((t, i) =>
    t === null ? [] : [t - notes[i].start],
  );
  const offset = differences.length ? median(differences) : 0;
  return { offset, times: match(notes, attacks, offset, tolerance).times };
}
const result = (stage, kind, title, detail, extra = {}) => ({
  stage,
  kind,
  title,
  detail,
  ...extra,
});
const unclear = (title, detail) => result("signal", "uncertain", title, detail);
export function dynamicsNote(notes) {
  return notes.reduce(
    (best, n) => (n.length > (best?.length ?? 0) ? n : best),
    null,
  );
}
export function evaluate({
  notes,
  frames,
  bpm,
  focus = "pitch",
  shape = "steady",
  levels,
  dynamicsOK = true,
  noiseDb = -65,
  duration,
}) {
  if (!notes.length)
    return unclear("No sung notes in this passage.", "Choose another phrase.");
  const floor = Math.max(-64, noiseDb + 9);
  const good = frames.filter((f) => voiced(f, floor));
  if (good.length < 8 || noiseDb > -31)
    return unclear(
      "I couldn’t hear a clear singing voice.",
      "Keep the microphone close, listen to the phrase, then try again.",
    );
  const clipped = frames.filter((f) => f.peak >= 0.985 && f.db > floor);
  if (clipped.length > good.length * 0.06)
    return unclear(
      "The microphone is clipping.",
      "Move a little farther from the microphone and repeat the phrase.",
    );
  const beat = 60 / bpm;
  const attacks = findAttacks(frames, floor);
  const { offset, times } = aligned(notes, attacks, beat);
  const review = assessNotes({
    notes,
    good,
    beat,
    focus,
    shape,
    levels,
    dynamicsOK,
    duration,
    offset,
    times,
  });
  return { ...review, pulseOffset: offset };
}

// A change of pitch alone cannot establish a second syllable on the same
// written note. Look for a new voiced entrance or a consonant-shaped level dip.
function hasNewSyllable(good, time) {
  const local = frameWindow(good, time - 0.13, time + 0.13);
  for (let i = 0; i < local.length; i++) {
    const current = local[i];
    if (Math.abs(current.time - time) > 0.045) continue;
    // Three 10 ms hops between voiced observations leave at least two absent.
    if (i === 0 || current.time - local[i - 1].time > 0.029) return true;
    const before = local
      .slice(0, i)
      .filter((f) => current.time - f.time <= 0.08);
    const after = local
      .slice(i + 1)
      .filter((f) => f.time - current.time <= 0.08);
    if (
      before.filter((f) => f.db >= current.db + 6).length >= 2 &&
      after.filter((f) => f.db >= current.db + 6).length >= 2
    )
      return true;
  }
  return false;
}

function assessNotes({
  notes,
  good,
  beat,
  focus,
  shape,
  levels,
  dynamicsOK,
  duration,
  offset,
  times,
}) {
  const checks = notes.map((n, i) => {
    const start = times[i] ?? n.start + offset;
    const next = times[i + 1] ?? Infinity;
    const from = start + Math.min(0.055, n.length * 0.2);
    const to = Math.min(start + n.length * 0.88, next - 0.015);
    const segment = frameWindow(good, from, to);
    const coverage = Math.min(
      1,
      (segment.length * 0.01) / Math.max(0.01, to - from),
    );
    const cents = segment.map(
      (f) => 1200 * Math.log2(f.hz / concertHz(n.midi)),
    );
    return {
      n,
      i,
      start,
      segment,
      coverage,
      cents: median(cents),
      spread: quantile(cents, 0.85) - quantile(cents, 0.15),
    };
  });
  const heard = checks.filter(
    (c) => c.coverage >= 0.42 && c.segment.length >= 3,
  );
  if (heard.length < Math.max(1, Math.ceil(notes.length * 0.6)))
    return unclear(
      "Only part of the phrase came through.",
      "Check the mic and try the whole phrase again.",
    );
  const octave = median(heard.map((c) => c.cents));
  if (
    Math.abs(Math.abs(octave) - 1200) < 75 &&
    heard.filter((c) => Math.abs(c.cents - octave) < 80).length >=
      heard.length * 0.7
  )
    return result(
      "pitch",
      "retry",
      octave < 0
        ? "You sang an octave below the written line."
        : "You sang an octave above the written line.",
      "Play the starting note, match its register, then sing the phrase.",
    );
  const missing = checks.find((c) => !heard.includes(c));
  if (missing)
    return result(
      "pitch",
      "retry",
      "One note didn’t come through.",
      cue(missing.n) + " Listen to the entry and try it again.",
      { noteIndex: missing.i },
    );
  const fault = checks.find((c) => Math.abs(c.cents) > 35 || c.spread > 150);
  if (fault) {
    const drifting = Math.abs(fault.cents) <= 35;
    const direction = fault.cents < 0 ? "low" : "high";
    return result(
      "pitch",
      "retry",
      drifting
        ? "Find the center of this note."
        : "This note landed " + direction + ".",
      cue(fault.n) +
        (drifting
          ? " Listen, then sustain its center."
          : " Your center was " +
            Math.round(Math.abs(fault.cents)) +
            " cents " +
            direction +
            "."),
      { noteIndex: fault.i },
    );
  }
  if (focus === "pitch")
    return result(
      "pitch",
      "pass",
      "The pitches are centered.",
      "Try the same phrase with rhythm in focus.",
    );
  const tolerance = Math.max(0.065, Math.min(0.115, beat * 0.16));
  for (let i = 0; i < notes.length; i++) {
    const repeat =
      i > 0 && Math.round(notes[i - 1].midi) === Math.round(notes[i].midi);
    if (repeat && notes[i].lyric === "—") continue;
    if (times[i] === null || (repeat && !hasNewSyllable(good, times[i]))) {
      return result(
        "rhythm",
        repeat ? "uncertain" : "retry",
        repeat
          ? "I couldn’t separate these syllables."
          : "One entrance was unclear.",
        cue(notes[i]) +
          " Keep the pulse and give the syllable a clear beginning.",
        { noteIndex: i },
      );
    }
    const slip = times[i] - notes[i].start - offset;
    if (Math.abs(slip) > tolerance)
      return result(
        "rhythm",
        "retry",
        "This entrance was " + (slip > 0 ? "late." : "early."),
        cue(notes[i]) +
          " About " +
          Math.round(Math.abs(slip) * 1000) +
          " ms from your pulse. Try it a little slower.",
        { noteIndex: i },
      );
  }
  // A consonant or register change can add acoustic candidates inside one written
  // note. Judge a disruption only where there is affirmative rest or gap evidence.
  if (notes[0].start > 0.23) {
    const until = notes[0].start + offset - 0.075;
    if (
      sangDuringRest(
        good,
        Math.max(0, offset + 0.05),
        until,
        notes[0].start * 0.45,
      )
    )
      return result(
        "rhythm",
        "retry",
        "Wait through the opening rest.",
        "Count the pickup before the first syllable.",
        { noteIndex: 0 },
      );
  }
  for (const { n, i, start } of checks) {
    const end = start + n.length;
    if (n.length > 0.65) {
      const inside = frameWindow(good, start + 0.1, end - 0.08);
      if (
        inside.some(
          (f, j) =>
            j > 0 &&
            f.time - inside[j - 1].time >
              Math.max(0.14, Math.min(0.25, n.length * 0.25)),
        )
      )
        return result(
          "rhythm",
          "retry",
          "Keep the held vowel connected.",
          cue(n) + " A gap interrupted the note.",
          { noteIndex: i },
        );
    }
    const next = notes[i + 1]?.start ?? duration;
    const releaseLimit = Math.min(
      end - 0.025,
      (times[i + 1] ?? Infinity) - 0.055,
    );
    if (
      !n.fermata &&
      n.length > 0.48 &&
      !frameWindow(good, end - Math.max(0.13, n.length * 0.2), releaseLimit)
        .length
    )
      return result(
        "rhythm",
        "retry",
        "Carry the note to its release.",
        cue(n) + " Count through the end of the note.",
        { noteIndex: i },
      );
    if (next !== undefined && next - n.start - n.length > 0.23 && !n.fermata) {
      const from = end + 0.095,
        to = next + offset - 0.07;
      if (to > from && sangDuringRest(good, from, to, (to - from) * 0.42))
        return result(
          "rhythm",
          "retry",
          "Leave space for the rest.",
          cue(n) + " Release before the next entrance.",
          { noteIndex: i },
        );
    }
  }
  if (focus === "rhythm")
    return result(
      "rhythm",
      "pass",
      "Your entrances and holds fit the pulse.",
      "Try an unguided take or add a dynamics exercise.",
    );
  if (!dynamicsOK)
    return result(
      "dynamics",
      "uncertain",
      "This mic can’t verify dynamics.",
      "Use an input with automatic gain and noise suppression disabled.",
    );
  if (shape === "score") return writtenReview(checks, levels);
  const target = dynamicsNote(notes);
  const { n, segment, i } = checks.find((c) => c.n === target);
  if (n.length < 0.48 || segment.length < 20)
    return result(
      "dynamics",
      "uncertain",
      "Choose a longer held note.",
      "Slow the tempo or choose a phrase with a sustained vowel.",
    );
  const size = Math.max(3, Math.floor(segment.length * 0.28));
  const change =
    median(segment.slice(-size).map((f) => f.db)) -
    median(segment.slice(0, size).map((f) => f.db));
  const span =
    quantile(
      segment.map((f) => f.db),
      0.9,
    ) -
    quantile(
      segment.map((f) => f.db),
      0.1,
    );
  const pass =
    shape === "steady"
      ? span <= 4
      : shape === "grow"
        ? change >= 3
        : change <= -3;
  const name = { steady: "steady", grow: "growing", taper: "tapering" }[shape];
  return result(
    "dynamics",
    pass ? "pass" : "retry",
    pass
      ? "The held note matched your exercise."
      : "Shape the held vowel again.",
    cue(n) +
      " Aim for a " +
      name +
      " sound. " +
      (shape === "steady"
        ? "Level range " + span.toFixed(1)
        : "Level change " + (change > 0 ? "+" : "") + change.toFixed(1)) +
      " dB.",
    { noteIndex: i },
  );
}
function cue(n) {
  return (
    "“" +
    (n.lyric || "hold") +
    "” on " +
    noteName(n.midi) +
    ", bar " +
    (Math.floor(n.beat / 4) + 1) +
    "."
  );
}

export function recordRecall(
  history,
  key,
  { review, hidden, bpm, target, day },
) {
  if (
    review.kind !== "pass" ||
    review.stage === "pitch" ||
    !hidden ||
    bpm < target
  )
    return history;
  const days = Array.isArray(history[key]) ? history[key] : [];
  if (days.includes(day)) return history;
  return { ...history, [key]: [...days, day].slice(-2) };
}
