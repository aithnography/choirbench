import { concertHz } from "../public/practice.js";

// A source independent of the reference player. Gaps and legato, harmonic
// strengths, tuning, vibrato, room noise and amplitude are individually controlled.
export function sing(notes, duration, rate, options = {}) {
  const lead = options.lead ?? 0.45;
  const out = new Float32Array(Math.ceil((lead + duration + 0.55) * rate));
  let phase = 0,
    seed = 919239;
  const events = notes.flatMap((n, i) => {
    if (options.omit?.includes(i)) return [];
    const shift = (options.offset || 0) + (options.shifts?.[i] || 0);
    const begin = lead + n.start + shift;
    const gap =
      options.legato || notes[i + 1]?.lyric === "—"
        ? 0
        : Math.min(0.065, n.length * 0.21);
    return [
      {
        ...n,
        begin,
        end: begin + n.length - gap + (options.holds?.[i] || 0),
        i,
      },
    ];
  });
  let pos = 0;
  for (let k = 0; k < out.length; k++) {
    const t = k / rate;
    while (pos < events.length && t >= events[pos].end) pos++;
    const n = events[pos];
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const noise = (seed / 2147483648 - 1) * (options.noise || 0);
    if (!n || t < n.begin || options.silent) {
      out[k] = noise;
      continue;
    }
    const elapsed = t - n.begin,
      u = elapsed / (n.end - n.begin);
    const vibrato = (options.vibrato || 0) * Math.sin(2 * Math.PI * 5.4 * t);
    const cents =
      (options.transpose || 0) + (options.detune?.[n.i] || 0) + vibrato;
    phase += (2 * Math.PI * concertHz(n.midi) * 2 ** (cents / 1200)) / rate;
    const attack = Math.min(1, elapsed / 0.014, (n.end - t) / 0.022);
    const shape = options.shapeIndex === n.i ? options.rampDb || 0 : 0;
    const amp =
      (options.gain ?? 0.2) * attack * 10 ** ((shape * (u - 0.5)) / 20);
    out[k] =
      noise +
      amp *
        (0.55 * Math.sin(phase) +
          0.32 * Math.sin(2 * phase) +
          0.13 * Math.sin(3 * phase));
  }
  return out;
}
