import { concertHz, noteName } from "./practice.js";

const scale = [0, 2, 4, 5, 7];
const exercises = {
  steady: {
    label: "Steady vowel",
    interval: 0,
    instruction:
      "Sing one easy “ee,” as in “see.” Let air flow steadily and release before your breath runs low.",
    turn: "Your turn · sing “ee”",
  },
  up: {
    label: "Upward glide",
    interval: 4,
    instruction:
      "Round your lips gently for “oh.” Begin on the lower note, slide smoothly up a major third, then settle on the upper note.",
    turn: "Your turn · glide up on “oh”",
  },
  down: {
    label: "Downward glide",
    interval: -4,
    instruction:
      "Round your lips gently for “oh.” Begin on the upper note, slide smoothly down a major third, then settle on the lower note.",
    turn: "Your turn · glide down on “oh”",
  },
  holds: {
    label: "Five separate holds",
    interval: 0,
    instruction:
      "Sing a gentle rounded “oh” on one note, release, then take a fresh breath for the next. Each note gets its own model and turn.",
    turn: "Your turn · hold “oh”",
  },
};
const byId = (id) => document.getElementById(id);
const choice = byId("exercise");
const pitch = byId("pitch");
const pace = byId("pace");
const run = byId("run");
const cue = byId("cue");
const phase = byId("phase-name");
const set = byId("full-set");
const pulse = document.querySelector(".pulse");
const dots = [...pulse.children];
const cursor = byId("cursor");
let audio;
let frame;

function status(text) {
  if (phase.textContent !== text) phase.textContent = text;
}

function stop(text = "Stopped") {
  cancelAnimationFrame(frame);
  if (audio && audio.state !== "closed") audio.close().catch(() => {});
  audio = undefined;
  pulse.hidden = true;
  cursor.setAttribute("hidden", "");
  run.textContent = "Start exercise";
  cue.disabled = false;
  set.disabled = false;
  byId("round").hidden = true;
  if (pitch.value) showSelection();
  status(text);
}

// Spell scale degrees by letter as well as pitch. B major uses D♯ and E.
function spelledName(first, interval, degreeOffset) {
  const letters = "CDEFGAB";
  const naturals = [0, 2, 4, 5, 7, 9, 11];
  const degree =
    7 * Math.floor(first / 12) +
    letters.indexOf(noteName(first)[0]) +
    degreeOffset;
  const letter = degree % 7;
  const octave = Math.floor(degree / 7);
  const accidental = first + interval - (octave * 12 + naturals[letter]);
  const sign = accidental < 0 ? "♭" : "♯";
  return letters[letter] + sign.repeat(Math.abs(accidental)) + (octave - 1);
}

function configure() {
  stop("Ready");
  const exercise = exercises[choice.value];
  const current = pitch.value ? Number(pitch.value) : 53;
  // Keep both ends of every gesture within C3–E4.
  const low = 48 - Math.min(0, exercise.interval);
  const high =
    64 -
    (choice.value === "holds" ? scale.at(-1) : Math.max(0, exercise.interval));
  pitch.replaceChildren();
  for (let midi = low; midi <= high; midi++)
    pitch.add(new Option(noteName(midi), String(midi)));
  const first = Math.max(low, Math.min(high, current));
  pitch.value = String(first);
  set.textContent = "Start full set · " + noteName(Math.min(first, 57));
  showSelection();
}

function showSelection() {
  const first = Number(pitch.value);
  showGesture(choice.value, first);
  if (choice.value === "holds") {
    byId("range").textContent = scale
      .map((step, i) => spelledName(first, step, i))
      .join(" · ");
  }
}

function showGesture(id, first, label = noteName(first), endLabel) {
  const exercise = exercises[id];
  byId("gesture").textContent = exercise.instruction;
  byId("range").textContent =
    exercise.interval === 0
      ? label + " · hold for up to four beats"
      : label +
        " → " +
        (endLabel ||
          spelledName(
            first,
            exercise.interval,
            2 * Math.sign(exercise.interval),
          )) +
        " · one continuous slide";
  const y1 = exercise.interval === 0 ? 47.5 : exercise.interval > 0 ? 75 : 20;
  const y2 = exercise.interval === 0 ? 47.5 : 95 - y1;
  byId("curve").setAttribute("d", "M0 " + y1 + " H100 L300 " + y2 + " H400");
}

function tone(context, start, duration, firstHz, lastHz, volume, type) {
  const source = context.createOscillator();
  const gain = context.createGain();
  source.type = type;
  source.frequency.setValueAtTime(firstHz, start);
  if (firstHz !== lastHz) {
    source.frequency.setValueAtTime(firstHz, start + duration / 4);
    source.frequency.exponentialRampToValueAtTime(
      lastHz,
      start + (duration * 3) / 4,
    );
  }
  const end = start + duration;
  const edge = Math.min(0.025, duration / 4);
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(volume, start + edge);
  gain.gain.setValueAtTime(volume, end - edge);
  gain.gain.linearRampToValueAtTime(0, end);
  source.connect(gain).connect(context.destination);
  source.start(start);
  source.stop(end);
}

function makeTurns(mode) {
  const selected = Number(pitch.value);
  const full = mode === "full";
  // Full sets have an ascending fifth and a returning downward glide.
  const first = full ? Math.min(selected, 57) : selected;
  const holds = scale.map((offset, degree) => ({
    id: "holds",
    first: first + offset,
    label: spelledName(first, offset, degree),
    number: degree + 1,
  }));
  if (full)
    return [
      { id: "steady", first },
      { id: "up", first },
      {
        id: "down",
        first: first + 4,
        label: spelledName(first, 4, 2),
        endLabel: noteName(first),
      },
      ...holds,
    ];
  return choice.value === "holds" ? holds : [{ id: choice.value, first }];
}

async function play(mode) {
  const preview = mode === "preview";
  stop("Opening audio…");
  let context;
  try {
    context = new AudioContext({ latencyHint: "interactive" });
    audio = context;
    run.textContent = "Stop";
    cue.disabled = true;
    set.disabled = true;
    await context.resume();
    if (audio !== context) return;

    const turns = preview ? [{ first: Number(pitch.value) }] : makeTurns(mode);
    const beat = 60 / Number(pace.value);
    const origin = context.currentTime + 0.04;
    const duration = preview ? 0.9 : 4 * beat;
    for (const [i, turn] of turns.entries()) {
      const start = origin + i * 12 * beat;
      const firstHz = concertHz(turn.first);
      const lastHz = preview
        ? firstHz
        : concertHz(turn.first + exercises[turn.id].interval);
      tone(context, start, duration, firstHz, lastHz, 0.11, "triangle");
      if (!preview) {
        for (const n of [4, 5])
          tone(context, start + n * beat, 0.055, 620, 620, 0.065, "sine");
      }
    }
    let shown = -1;
    function update() {
      if (audio !== context) return;
      const elapsed = Math.max(0, context.currentTime - origin);
      if (preview) {
        if (elapsed >= duration) return stop("Ready");
        status("Starting pitch · " + noteName(turns[0].first));
      } else {
        const total = elapsed / beat;
        const index = Math.floor(total / 12);
        if (index >= turns.length) return stop("Finished · repeat when ready");
        const turn = turns[index];
        const exercise = exercises[turn.id];
        if (shown !== index) {
          shown = index;
          showGesture(turn.id, turn.first, turn.label, turn.endLabel);
          if (turns.length > 1) {
            const step =
              mode === "full" ? "Full set · " + (index + 1) + " of 8 · " : "";
            const item =
              turn.id === "holds"
                ? "Hold " + turn.number + " of 5 · " + turn.label
                : exercise.label;
            byId("round").textContent = step + item;
            byId("round").hidden = false;
          }
        }
        const time = total - index * 12;
        const [begin, count, name] =
          time < 4
            ? [0, 4, "Listen to the guide"]
            : time < 6
              ? [4, 2, "Get ready"]
              : time < 10
                ? [6, 4, exercise.turn]
                : [10, 2, "Rest"];
        const position = time - begin;
        status(name);
        pulse.hidden = false;
        dots.forEach((dot, i) => {
          dot.hidden = i >= count;
          dot.classList.toggle("active", i === Math.floor(position));
        });
        if (count === 4) {
          const x = String((400 * position) / count);
          cursor.setAttribute("x1", x);
          cursor.setAttribute("x2", x);
          cursor.removeAttribute("hidden");
        } else cursor.setAttribute("hidden", "");
      }
      frame = requestAnimationFrame(update);
    }
    update();
  } catch {
    if (audio === context)
      stop("Audio could not start. Check your audio output and try again.");
  }
}

for (const control of [choice, pitch, pace])
  control.addEventListener("change", configure);
run.addEventListener("click", () => (audio ? stop() : play("single")));
cue.addEventListener("click", () => play("preview"));
set.addEventListener("click", () => play("full"));
window.addEventListener("pagehide", () => stop("Ready"));
document.addEventListener("visibilitychange", () => {
  if (document.hidden && audio) stop();
});
configure();
run.disabled = false;
