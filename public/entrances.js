import { concertHz, findAttacks, median, noteName } from "./practice.js";

// The cue ends exactly at the written attack, including an off-beat pickup.
export function entranceWindow(note, beatsPerBar = 4) {
  return {
    startBeat: Math.max(0, note.beat - 2 * beatsPerBar),
    endBeat: note.beat,
  };
}

export function assessEntrance(frames, note, bpm, noiseDb, outputDelay = 0) {
  const floor = Math.max(-60, noiseDb + 10);
  const voiced = frames.filter(
    (f) => f.hz && f.confidence >= 0.85 && f.db >= floor,
  );
  const unclear = (detail) => ({
    kind: "uncertain",
    title: "Try that entrance again.",
    detail,
  });
  if (
    noiseDb > -32 ||
    voiced.some((f) => f.peak >= 0.985) ||
    voiced.filter((f) => f.time < -0.4).length >= 10
  )
    return unclear(
      "The cue or room sound reached the microphone. Use headphones and sing only at the entry.",
    );
  const [onset] = findAttacks(frames, floor);
  if (!Number.isFinite(onset) || onset < -0.65)
    return unclear(
      "I couldn’t separate your first sung note. Listen to the lead-in and try again.",
    );
  const window = Math.min(0.29, ((note.duration * 60) / bpm) * 0.82);
  const settle = Math.min(0.055, window * 0.2);
  const pitches = voiced
    .filter((f) => f.time >= onset + settle && f.time < onset + window)
    .map((f) => f.hz);
  if (pitches.length < Math.max(3, Math.ceil((window - settle) * 45)))
    return unclear("The first vowel was too brief to judge.");
  const ordered = [...pitches].sort((a, b) => a - b);
  if (
    1200 *
      Math.log2(
        ordered[Math.floor(ordered.length * 0.8)] /
          ordered[Math.floor(ordered.length * 0.2)],
      ) >
    140
  )
    return unclear(
      "I couldn’t find a settled first pitch. Try the entry again.",
    );
  const cents = 1200 * Math.log2(median(pitches) / concertHz(note.midi));
  if (Math.abs(cents) > 45)
    return {
      kind: "retry",
      stage: "pitch",
      title: "Your first note was " + (cents < 0 ? "low." : "high."),
      detail:
        "The entry is “" +
        note.lyric +
        "” on " +
        noteName(note.midi) +
        ". Your settled pitch was about " +
        Math.round(Math.abs(cents)) +
        " cents " +
        (cents < 0 ? "low." : "high."),
    };
  if (outputDelay > 0.12)
    return unclear(
      "The starting pitch matched. This audio route has too much delay to judge the beat. Try wired headphones.",
    );
  // Check a broad timing window against the ensemble clock. A small unknown
  // input delay is normal; this is a cue-finding exercise, not latency calibration.
  const difference = onset - Math.max(0, outputDelay);
  const tolerance = Math.max(0.16, (0.3 * 60) / bpm);
  // An audible consonant or soft vowel can precede a stable pitch estimate.
  // Use continuous energy adjoining the attack to bound the possible entrance.
  let earliest = onset;
  for (let i = frames.length - 1; i >= 0; i--) {
    const f = frames[i];
    if (f.time >= onset) continue;
    if (onset - f.time > 0.15 || earliest - f.time > 0.021 || f.db < floor)
      break;
    earliest = f.time;
  }
  const earliestDifference = earliest - Math.max(0, outputDelay);
  if (
    (difference >= -tolerance && earliestDifference < -tolerance) ||
    (difference > tolerance && earliestDifference <= tolerance)
  )
    return unclear(
      "The starting pitch matched. The sound built up gradually, so I couldn’t place the entrance reliably.",
    );
  if (Math.abs(difference) > tolerance)
    return {
      kind: "retry",
      stage: "rhythm",
      title: "You came in " + (difference < 0 ? "early." : "late."),
      detail:
        "The pitch matched. Listen through the two-bar cue and keep its pulse into your first word.",
    };
  return {
    kind: "pass",
    title: "You found the entrance.",
    detail: "Your first pitch and entrance matched the ensemble cue.",
  };
}
