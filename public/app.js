import {
  concertHz,
  dynamicsNote,
  evaluate,
  getPassage,
  median,
  noteName,
  recordRecall,
  repairFigure,
  soundingNoteIndex,
} from "./practice.js";
import { Staff } from "./notation.js";
import { largerPassage, practicePassages, systemsFor } from "./passages.js";
import { dueDay, nextReview, practiceDay, reviewDate } from "./reviews.js";
import { Session } from "./audio/session.js";
import { EnsemblePanel } from "./ensemble.js";
import {
  applyMarkings,
  names as dynamicNames,
  modelGain,
  stages as levelStages,
  holdTime,
  referenceLevels,
  levelsAt,
} from "./dynamics.js";

const $ = (id) => document.getElementById(id);
const focusButtons = [...document.querySelectorAll("[data-focus]")];
const namespace = "choirbench.v1";
function load(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(namespace + key)) ?? fallback;
  } catch {
    return fallback;
  }
}
function save(key, value) {
  try {
    localStorage.setItem(namespace + key, JSON.stringify(value));
  } catch {}
}
let score,
  passages,
  phrase,
  notes,
  duration,
  session = null,
  run = 0,
  frameRequest = 0,
  coachAction;
const prefs = load(".settings", {});
let index = Number.isInteger(prefs.index) ? prefs.index : 0;
let focus = ["pitch", "rhythm", "dynamics"].includes(prefs.focus)
  ? prefs.focus
  : "pitch";
let history = load(".recalls", {});
if (!history || typeof history !== "object" || Array.isArray(history))
  history = {};
$("tempo").value = Number(prefs.bpm) || 88;
$("guide").value = prefs.guide === "off" ? "off" : "on";
$("shape").value =
  prefs.dynamicTargets &&
  ["score", "steady", "grow", "taper"].includes(prefs.shape)
    ? prefs.shape
    : "score";
let levelProfile = null;
let drill = null,
  lastTake = null,
  audition = null,
  auditionTimer,
  display = "staff",
  pickedNote = null;
const fullBpm = () => Number($("tempo").value);
const bpm = () =>
  drill?.step === "echo"
    ? Math.max(48, 4 * Math.round((fullBpm() * 0.8) / 4))
    : fullBpm();
const stage = () => drill?.stage || focus;
function explainSymbol(text) {
  stopAudition();
  $("practice-selection").hidden = true;
  $("note-detail").textContent = text;
  $("note-detail").hidden = false;
}
const staff = new Staff($("staff"), auditionNote, explainSymbol);
const ensemble = new EnsemblePanel(
  $("ensemble"),
  load(".mix", ["tenor"]),
  (ids) => save(".mix", ids),
  () => start("mix"),
);
function stopAudition() {
  clearTimeout(auditionTimer);
  audition?.close();
  audition = null;
}
async function auditionNote(n, description) {
  if (session) return;
  stopAudition();
  pickedNote = n;
  $("practice-selection").hidden = Boolean(drill);
  $("note-detail").textContent = description;
  $("note-detail").hidden = false;
  let a;
  try {
    a = audition = new Session();
    await a.context.resume();
    if (a !== audition) return;
    a.tone(
      concertHz(n.midi),
      a.context.currentTime + 0.012,
      n.length,
      modelGain[n.dynamic],
    );
    auditionTimer = setTimeout(stopAudition, 1000 * n.length + 100);
  } catch {
    if (a === audition) {
      stopAudition();
      $("note-detail").textContent += " · Audio unavailable";
    }
  }
}
function setDisplay(view) {
  display = view;
  const engraved = view === "staff";
  $("lyrics").hidden = engraved;
  $("staff").hidden = !engraved;
  $("pitch-chart").hidden = engraved;
  if (engraved) staff.prepareHitAreas();
  $("view-staff").setAttribute("aria-pressed", engraved);
  $("view-pitch").setAttribute("aria-pressed", !engraved);
  $("view-pitch").textContent = lastTake?.trace.length
    ? "Your pitch"
    : "Pitch guide";
  $("chart-hint").textContent = engraved
    ? "Select a note to hear it, or a symbol to read it."
    : lastTake?.trace.length
      ? "Green: score · Copper: your voice, aligned to your pulse"
      : "Sounding pitches";
  $("chart-hint").hidden = !!session;
}
$("view-staff").onclick = () => setDisplay("staff");
$("view-pitch").onclick = () => {
  setDisplay("pitch");
  drawPitch();
};

const phraseKey = (p = phrase) =>
  [
    score.pieceId,
    score.partId,
    p.first < p.last ? "joined-" + p.first + "-" + p.last : p.startBeat,
  ].join("/");
const bars = (p) =>
  "Bars " + (1 + Math.floor(p.startBeat / 4)) + "–" + Math.ceil(p.endBeat / 4);
function localDay() {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].join("-");
}
function progress() {
  const count = drill ? 0 : history[phraseKey()]?.length || 0;
  $("progress").textContent =
    count === 2
      ? "Recalled on two days"
      : count === 1
        ? "One recall day"
        : "No recall marks yet";
}
let queuedIndex = null;
const sessionSchedule = new Map();
function scheduledDay(p) {
  const key = phraseKey(p);
  return dueDay(load(".review." + key, sessionSchedule.get(key)), history[key]);
}
function saveDue(p, due) {
  const key = phraseKey(p);
  sessionSchedule.set(key, due);
  save(".review." + key, due);
}
function refreshReviews() {
  if (!passages) return;
  const today = practiceDay();
  const queue = passages
    .map((p, i) => ({ i, due: scheduledDay(p) }))
    .filter((item) => item.due !== null)
    .sort((a, b) => a.due - b.due || a.i - b.i);
  const due = queue.filter((item) => item.due <= today);
  const selected = due.find((item) => item.i === index);
  const first = selected || due[0] || queue[0];
  queuedIndex = due.length ? first.i : null;
  const cover = Boolean(selected && !drill && !session);
  document.querySelector(".paper").classList.toggle("review-covered", cover);
  if (!cover) staff.prepareHitAreas();
  $("score-cover").hidden = !cover;
  $("review-panel").hidden = !first || !!drill || !!session;
  if (!first) return;
  $("review-when").textContent = due.length
    ? "Due for recall"
    : "Next review · " + reviewDate(first.due);
  $("review-phrase").textContent = passages[first.i].title;
  $("review-start").hidden = !due.length;
}
function studyInstead() {
  const day = scheduledDay(passages[index]);
  const today = practiceDay();
  // The singer can study freely. Offer the next unprompted return on a fresh day.
  if (day !== null && day <= today) saveDue(passages[index], today + 1);
}
$("show-score").onclick = () => {
  studyInstead();
  reset();
};
$("review-start").onclick = () => {
  refreshReviews();
  if (queuedIndex === null || session) return;
  index = queuedIndex;
  drill = null;
  reset();
  start("review");
};
function setMessage(title, detail, action = null) {
  $("verdict").textContent = title;
  $("detail").textContent = detail;
  coachAction = action?.fn;
  $("action").hidden = !action;
  if (action) $("action").textContent = action.text;
}
function controls(busy) {
  ensemble.setBusy(busy);
  document.body.classList.toggle("performing", busy);
  document.body.classList.toggle("in-drill", Boolean(drill));
  staff.locked = busy;
  $("chart-hint").hidden = busy;
  $("leave-drill").hidden = !drill;
  $("view-staff").disabled = busy;
  $("view-pitch").disabled = busy;
  for (const el of [$("sing"), $("listen"), $("starting")]) el.hidden = busy;
  $("stop").hidden = !busy;
  for (const el of [
    $("phrase"),
    $("tempo"),
    $("guide"),
    $("shape"),
    ...focusButtons,
  ])
    el.disabled = busy;
  $("prev").disabled =
    busy || passages[index - 1]?.group !== passages[index].group;
  $("next").disabled =
    busy || passages[index + 1]?.group !== passages[index].group;
  refreshReviews();
}
let chartNotes = [],
  playhead,
  chartWidth,
  lastActive = -1;
const ns = "http://www.w3.org/2000/svg";
function svg(tag, attrs, parent, content) {
  const el = document.createElementNS(ns, tag);
  for (const [key, val] of Object.entries(attrs)) el.setAttribute(key, val);
  if (content !== undefined) el.textContent = content;
  parent.append(el);
  return el;
}
function drawPitch() {
  const chart = $("pitch-chart");
  chart.replaceChildren();
  chart.scrollLeft = 0;
  const observed =
    lastTake?.trace.map((f) => f.midi).sort((a, b) => a - b) || [];
  const min = Math.min(
    ...notes.map((n) => n.midi),
    Math.floor(observed[Math.floor(observed.length * 0.01)] ?? Infinity),
  );
  const max = Math.max(
    ...notes.map((n) => n.midi),
    Math.ceil(observed[Math.floor(observed.length * 0.99)] ?? -Infinity),
  );
  const width = Math.max(
    chart.clientWidth || 300,
    notes.length * 43,
    (phrase.endBeat - phrase.startBeat) * 35,
  );
  chartWidth = width;
  lastActive = -1;
  const layer = svg(
    "svg",
    {
      viewBox: "0 0 " + width + " 126",
      role: "img",
      "aria-label": notes
        .map((n) => n.lyric + " " + noteName(n.midi))
        .join(", "),
    },
    chart,
  );
  layer.style.minWidth = width + "px";
  const x = (b) =>
    8 +
    ((b - phrase.startBeat) / (phrase.endBeat - phrase.startBeat)) *
      (width - 16);
  const y = (m) => 18 + ((max - m) / Math.max(4, max - min)) * 55;
  for (let m = min; m <= max; m++)
    if ([0, 2, 4, 5, 7, 9, 11].includes(m % 12))
      svg(
        "line",
        { x1: 0, x2: width, y1: y(m) + 4, y2: y(m) + 4, class: "lane" },
        layer,
      );
  for (let b = Math.ceil(phrase.startBeat); b < phrase.endBeat; b++)
    svg(
      "line",
      { x1: x(b), x2: x(b), y1: 4, y2: 120, class: b % 4 ? "beat" : "barline" },
      layer,
    );
  chartNotes = notes.map((n) => {
    const left = x(n.beat),
      top = y(n.midi);
    const w = x(n.beat + n.duration) - left;
    const rect = svg(
      "rect",
      {
        x: left,
        y: top,
        width: Math.max(3, w - 2),
        height: 8,
        rx: 3,
        class: "note",
      },
      layer,
    );
    if (w >= 25)
      svg(
        "text",
        { x: left + 1, y: top - 3, class: "pitch-text" },
        layer,
        noteName(n.midi),
      );
    if (w >= 16)
      svg("text", { x: left + 1, y: 108, class: "syllable" }, layer, n.lyric);
    return rect;
  });
  if (lastTake?.trace.length) {
    let d = "",
      prev = -Infinity;
    for (const f of lastTake.trace) {
      if (
        f.midi < min - 0.5 ||
        f.midi > max + 0.5 ||
        f.t < 0 ||
        f.t > duration
      ) {
        prev = -Infinity;
        continue;
      }
      const pos = 8 + (f.t / duration) * (width - 16);
      d +=
        (f.t - prev > 0.035 ? " M" : " L") +
        pos.toFixed(1) +
        " " +
        (y(f.midi) + 4).toFixed(1);
      prev = f.t;
    }
    svg(
      "path",
      { d, class: "sung-trace", "aria-label": "Measured singing pitch" },
      layer,
    );
  }
  if (lastTake?.review.kind !== "pass")
    chartNotes[lastTake?.review.noteIndex]?.classList.add("problem");
  playhead = svg(
    "line",
    { x1: 0, x2: 0, y1: 2, y2: 120, class: "playhead", visibility: "hidden" },
    layer,
  );
}
function draw() {
  if (display === "pitch") drawPitch();
  const expectedIndex = index;
  staff
    .show(systemsFor(score, passages[index], drill?.figure), notes)
    .then(() => {
      if (expectedIndex === index && lastTake?.review.kind !== "pass") {
        const n = notes[lastTake?.review.noteIndex];
        if (n) staff.problem(n.beat);
      }
    })
    .catch(() => {
      if (expectedIndex === index) {
        setDisplay("pitch");
        drawPitch();
        $("chart-hint").textContent =
          "Engraving unavailable. Open the printable score above.";
      }
    });
}
function reset() {
  document
    .querySelector(".settings")
    .after(document.querySelector(".feedback"));
  stopAudition();
  lastTake = null;
  pickedNote = null;
  $("practice-selection").hidden = true;
  $("note-detail").hidden = true;
  const scope = passages[index];
  phrase = drill?.figure || scope;
  $("join").hidden = true;
  const unit =
    drill || scope.unit === "phrase"
      ? "phrase"
      : scope.unit === "chorus"
        ? "whole chorus"
        : "section";
  $("sing").lastChild.textContent = " Sing " + unit;
  $("listen").lastChild.textContent = " Hear " + unit;
  $("leave-drill").textContent =
    scope.unit === "phrase" ? "Back to whole phrase" : "Back to " + scope.unit;
  ensemble.phrase = phrase;
  notes = getPassage(score, phrase, bpm());
  duration = ((phrase.endBeat - phrase.startBeat) * 60) / bpm();
  $("phrase").value = index;
  $("bars").textContent = bars(phrase);
  $("position").textContent =
    scope.first === scope.last
      ? "Phrase " + (scope.first + 1) + " of " + score.phrases.length
      : "Phrases " +
        (scope.first + 1) +
        "–" +
        (scope.last + 1) +
        " of " +
        score.phrases.length;
  if (drill)
    $("position").textContent =
      (drill.step === "echo" ? "Echo" : "Recall") + " · " + bpm() + " BPM";
  $("tempo-out").value = fullBpm() + " BPM";
  for (const b of focusButtons)
    b.setAttribute("aria-pressed", b.dataset.focus === focus);
  $("shape-wrap").hidden = focus !== "dynamics";
  $("set-levels").hidden = focus !== "dynamics" || $("shape").value !== "score";
  $("set-levels").textContent = levelProfile
    ? "Set my levels again"
    : "Set my p, f, ff";
  $("lyrics").textContent =
    phrase.text || notes.map((n) => n.lyric).join(" · ");
  setDisplay(display);
  draw();
  progress();
  controls(false);
  $("live").hidden = true;
  const target = dynamicsNote(notes);
  const help = {
    pitch:
      "Listen to the phrase once. When you sing, take the starting pitch and wait for four clicks.",
    rhythm:
      "Listen for entrances, repeated syllables, and releases. Sing to the pulse after the four clicks.",
    dynamics:
      $("shape").value === "score"
        ? "Follow " +
          [...new Set(notes.map((n) => n.dynamic).filter(Boolean))]
            .map((m) => m + " (" + dynamicNames[m] + ")")
            .join(", ") +
          " in the tenor score. " +
          (levelProfile
            ? "Keep the same mic position as your reference."
            : "Choose Set my p, f, ff to measure your own reference levels.")
        : "On “" +
          target.lyric +
          "” (" +
          noteName(target.midi) +
          ", bar " +
          (1 + Math.floor(target.beat / 4)) +
          "), " +
          {
            steady: "hold a steady level",
            grow: "grow through the vowel",
            taper: "taper through the vowel",
          }[$("shape").value] +
          ". Keep the mic in one place.",
  };
  setMessage(
    !$("score-cover").hidden
      ? "Recall the phrase."
      : focus === "dynamics"
        ? $("shape").value === "score"
          ? "Sing the written dynamics."
          : "Shape a held note."
        : "Hear it, then sing it back.",
    !$("score-cover").hidden
      ? "Take the starting pitch and sing from memory, or open the score to study."
      : help[focus],
  );
  save(".settings", {
    index,
    focus,
    bpm: fullBpm(),
    shape: $("shape").value,
    dynamicTargets: true,
    guide: $("guide").value,
  });
}
function finish() {
  run++;
  cancelAnimationFrame(frameRequest);
  session?.close();
  session = null;
  $("live").hidden = true;
  $("chart").style.visibility = "";
  $("lyrics").style.visibility = "";
  playhead?.setAttribute("visibility", "hidden");
  staff.mark(null, NaN);
  chartNotes[lastActive]?.classList.remove("active");
  lastActive = -1;
  controls(false);
}

async function setDynamicLevels(register) {
  if (session) return;
  stopAudition();
  const token = ++run;
  const adding = Number.isFinite(register);
  const pitches = notes.map((n) => n.midi);
  const target = adding
    ? register
    : Math.round((Math.min(...pitches) + Math.max(...pitches)) / 2);
  if (!adding) levelProfile = null;
  try {
    const s = (session = new Session());
    const frames = [];
    let origin = Infinity;
    s.onLoss = () => {
      if (run !== token) return;
      finish();
      setMessage(
        "Microphone disconnected.",
        "Reconnect it and set your levels again.",
      );
    };
    controls(true);
    setMessage(
      "Set your dynamic levels.",
      "Keep the mic fixed. Sing the same easy pitch on “ah” three times, following the prompts.",
    );
    await Promise.all([
      s.context.resume(),
      s.microphone((frame) => {
        if (frame.time >= origin)
          frames.push({ ...frame, time: frame.time - origin });
      }),
    ]);
    if (run !== token) return;
    if (!s.dynamicsOK) {
      finish();
      setMessage(
        "This mic can’t verify dynamics.",
        "Use an input with automatic gain, echo cancellation and noise suppression off. You can still hear the markings.",
      );
      return;
    }
    s.tone(concertHz(target), s.context.currentTime + 0.04, 0.4);
    origin = s.context.currentTime + 0.72;
    let previous;
    function tick() {
      if (run !== token) return;
      const time = s.context.currentTime - origin;
      if (time >= levelStages.at(-1).start + holdTime + 0.14) {
        const result = referenceLevels(frames);
        if (result.levels) {
          const otherBands =
            levelProfile?.input === s.inputId
              ? levelProfile.bands.filter(
                  (b) => Math.abs(b.midi - result.midi) > 1.5,
                )
              : [];
          levelProfile = {
            input: s.inputId,
            bands: [
              ...otherBands,
              { midi: result.midi, levels: result.levels },
            ],
          };
        }
        finish();
        $("set-levels").textContent = levelProfile
          ? "Set my levels again"
          : "Set my p, f, ff";
        setMessage(
          result.levels
            ? "Your dynamic levels are ready."
            : "Set your levels again.",
          result.issue ||
            "Sing the printed dynamics with the microphone in this position.",
          result.levels
            ? { text: "Sing phrase", fn: () => start("sing") }
            : { text: "Try setup again", fn: () => setDynamicLevels(register) },
        );
        return;
      }
      const step = levelStages.find(
        (s) => time >= s.start && time < s.start + holdTime,
      );
      const title = step
        ? "Sing " + step.mark + " · " + dynamicNames[step.mark]
        : time < 0
          ? "Hear " + noteName(target) + "."
          : time < levelStages[0].start
            ? "Listen to the room."
            : "Breathe.";
      if (title !== previous) {
        previous = title;
        setMessage(
          title,
          step?.text ||
            (time < 0
              ? "Use this pitch if comfortable. You can choose another nearby pitch."
              : time < 1.1
                ? "Stay quiet briefly. Piano comes first."
                : "Relax and keep the same pitch in mind."),
        );
      }
      frameRequest = requestAnimationFrame(tick);
    }
    tick();
  } catch (error) {
    if (token !== run) return;
    finish();
    setMessage(
      "Dynamic setup could not start.",
      error.name === "NotAllowedError"
        ? "Allow microphone access to set your levels."
        : error.message,
    );
  }
}
$("set-levels").onclick = () => setDynamicLevels();
navigator.mediaDevices?.addEventListener("devicechange", () => {
  levelProfile = null;
  $("set-levels").textContent = "Set my p, f, ff";
});

$("hear-concert").onclick = () => {
  if (session || drill) return;
  studyInstead();
  reset();
  const scope = passages[index];
  const cues = ensemble.concertCues;
  const cue =
    cues && scope.unit !== "chorus"
      ? {
          start: scope.startBeat === 0 ? 0 : cues[scope.first].start,
          end: cues[scope.last].end,
        }
      : null;
  const audio = new Audio(
    new URL("./ensemble/performance/hallelujah.ogg", import.meta.url),
  );
  const take = {
    close() {
      audio.onended = audio.ontimeupdate = audio.onerror = null;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    },
  };
  session = take;
  controls(true);
  setMessage(
    "Listen to the concert choir.",
    "Hear the English words at the conductor’s tempo.",
  );
  const done = () => {
    if (session !== take) return;
    finish();
    setMessage(
      "Ready when you are.",
      "Sing the tenor phrase after the four-count.",
    );
  };
  const failed = () => {
    if (session !== take) return;
    finish();
    setMessage(
      "Concert recording unavailable.",
      "Open the MIT Concert Choir recording link under Backing tracks.",
    );
  };
  audio.onended = done;
  audio.onerror = failed;
  if (cue) {
    audio.currentTime = cue.start;
    audio.ontimeupdate = () => {
      if (audio.currentTime >= cue.end) done();
    };
  }
  audio.play().catch(failed);
};
function mark(time, show) {
  if (!show || time < 0 || time > duration) return;
  const i = soundingNoteIndex(notes, time);
  staff.mark(notes[i], phrase.startBeat + (time * bpm()) / 60);
  if (display === "staff") return;
  if (i !== lastActive) {
    chartNotes[lastActive]?.classList.remove("active");
    chartNotes[i]?.classList.add("active");
    lastActive = i;
  }
  const x = 8 + Math.min(1, time / duration) * (chartWidth - 16);
  playhead.setAttribute("visibility", "visible");
  playhead.setAttribute("x1", x);
  playhead.setAttribute("x2", x);
  const chart = $("pitch-chart");
  if (x < chart.scrollLeft || x > chart.scrollLeft + chart.clientWidth - 16)
    chart.scrollLeft = Math.max(0, x - chart.clientWidth * 0.24);
}
function startFigure(noteIndex, targetStage) {
  studyInstead();
  drill = {
    figure: repairFigure(notes, noteIndex, phrase),
    step: "echo",
    stage: targetStage,
  };
  setDisplay("staff");
  reset();
  start("echo");
}
$("practice-selection").onclick = () => {
  if (pickedNote && !session && !drill)
    startFigure(notes.indexOf(pickedNote), focus);
};
function showReview(review, frames, noiseDb, scheduled, day) {
  const trace =
    review.stage === "signal"
      ? []
      : frames
          .filter(
            (f) =>
              f.hz &&
              f.confidence >= 0.85 &&
              f.db >= Math.max(-64, noiseDb + 9),
          )
          .map((f) => ({
            t: f.time - (review.pulseOffset || 0),
            midi: 69 + 12 * Math.log2(f.hz / 440),
          }));
  lastTake = { review, trace };
  document.querySelector(".desk").after(document.querySelector(".feedback"));
  if (display === "pitch") drawPitch();
  setDisplay(display);
  if (Number.isInteger(review.noteIndex) && review.kind !== "pass") {
    const node = chartNotes[review.noteIndex];
    if (display === "pitch" && node)
      $("pitch-chart").scrollLeft = Math.max(
        0,
        Number(node.getAttribute("x")) - $("pitch-chart").clientWidth * 0.3,
      );
    staff.problem(notes[review.noteIndex].beat);
  }
  let nextDate = null;
  if (!drill) {
    const previous = scheduledDay(phrase);
    const next = nextReview(previous, day, review, scheduled);
    if (next !== previous) {
      saveDue(phrase, next);
      nextDate = reviewDate(next);
    }
    const stored = load(".recalls", history);
    if (stored && typeof stored === "object" && !Array.isArray(stored))
      history = stored;
    const marked = recordRecall(history, phraseKey(), {
      review,
      hidden: scheduled || $("guide").value === "off",
      bpm: bpm(),
      target: score.sourceTempo,
      day: localDay(),
    });
    if (marked !== history) {
      history = marked;
      save(".recalls", history);
    }
  }
  progress();
  refreshReviews();
  if (review.needsCalibration) {
    setMessage(review.title, review.detail, {
      text: Number.isFinite(review.calibrationMidi)
        ? "Set levels near " + noteName(review.calibrationMidi)
        : "Set my p, f, ff",
      fn: () => setDynamicLevels(review.calibrationMidi),
    });
    return;
  }
  if (drill) {
    if (review.kind === "pass") {
      const echo = drill.step === "echo";
      const destination =
        passages[index].unit === "phrase"
          ? "whole phrase"
          : passages[index].unit === "chorus"
            ? "whole chorus"
            : "whole section";
      setMessage(
        echo ? "You matched the figure." : "Ready for the " + destination + ".",
        echo
          ? "Now sing the same notes at " +
              fullBpm() +
              " BPM after the count, with the score hidden."
          : "Put the figure back into the " +
              destination +
              " at " +
              fullBpm() +
              " BPM.",
        {
          text: echo ? "Try from memory" : "Sing " + destination,
          fn: () => {
            if (echo) drill.step = "transfer";
            else drill = null;
            reset();
            start("sing");
          },
        },
      );
    } else
      setMessage(review.title, review.detail, {
        text: "Hear and echo again",
        fn: () => {
          drill.step = "echo";
          reset();
          start("echo");
        },
      });
    return;
  }
  if (matchMedia("(max-width:620px)").matches)
    document.querySelector(".paper").scrollIntoView({ block: "start" });
  const retry = { text: "Hear phrase again", fn: () => start("listen") };
  let action = retry;
  if (Number.isInteger(review.noteIndex) && review.kind !== "pass") {
    action = {
      text: "Practice this figure",
      fn: () => startFigure(review.noteIndex, review.stage),
    };
  }
  if (review.kind === "pass") {
    action =
      focus === "pitch" && !scheduled
        ? {
            text: "Practice rhythm",
            fn: () => {
              focus = "rhythm";
              reset();
            },
          }
        : { text: "Sing again", fn: () => start("sing") };
  }
  let detail = review.detail;
  if (scheduled && review.kind === "pass") {
    detail = "You recalled the whole phrase at " + bpm() + " BPM.";
    if (queuedIndex !== null)
      action = {
        text: "Review next phrase",
        fn: () => $("review-start").click(),
      };
  }
  if (scheduled && review.kind === "uncertain") {
    detail += " This phrase is still due.";
    action = { text: "Try review again", fn: () => start("review") };
  }
  if (nextDate) detail += " Next review · " + nextDate + ".";
  let title = review.title;
  if (review.kind === "pass") {
    const scope = passages[index];
    const longer = largerPassage(passages, scope);
    if (longer) {
      const label =
        longer.unit === "chorus"
          ? "Try the whole chorus"
          : "Join phrases " + (longer.first + 1) + "–" + (longer.last + 1);
      const join = () => choosePassage(passages.indexOf(longer));
      if (focus === "pitch" || scheduled) {
        $("join").hidden = false;
        $("join").textContent = label;
        $("join").onclick = join;
      } else action = { text: label, fn: join };
    } else if (review.stage !== "pitch") {
      title = "You sang the whole chorus at " + bpm() + " BPM.";
      detail =
        "All 29 phrases, from the opening rests to the final Hallelujah." +
        (nextDate ? " Next review · " + nextDate + "." : "");
    }
  }
  setMessage(title, detail, action);
}
async function start(mode) {
  if (session || !score) return;
  if (mode === "sing" && drill?.step === "echo") mode = "echo";
  const scheduled = mode === "review";
  $("join").hidden = true;
  const day = practiceDay();
  if (!scheduled && !drill) studyInstead();
  const takeStage = scheduled ? "rhythm" : stage();
  const singing = mode === "sing" || mode === "echo" || scheduled;
  const hidden =
    singing &&
    (scheduled ||
      (drill ? drill.step === "transfer" : $("guide").value === "off"));
  stopAudition();
  lastTake = null;
  pickedNote = null;
  $("practice-selection").hidden = true;
  $("note-detail").hidden = true;
  setDisplay(display);
  const token = ++run;
  let s;
  try {
    s = session = new Session();
    const resumed = s.context.resume();
    controls(true);
    draw();
    if (hidden) {
      $("chart").style.visibility = "hidden";
      $("lyrics").style.visibility = "hidden";
    }
    $("action").hidden = true;
    const frames = [];
    const room = [];
    let startAt = Infinity,
      roomEnd = -Infinity,
      floor = -64,
      roomMeasured = false;
    const recent = [];
    let shownTime = -1;
    let lastDisplayedNote = null;
    const held = dynamicsNote(notes),
      levels = [];
    s.onLoss = () => {
      if (token === run) {
        finish();
        setMessage(
          "Microphone disconnected.",
          "Reconnect the microphone and start a new take.",
        );
      }
    };
    if (singing) {
      setMessage(
        "Opening the microphone…",
        "Allow microphone access to begin. You can still hear every phrase without it.",
      );
      await Promise.all([
        resumed,
        s.microphone((f) => {
          if (f.time <= roomEnd) room.push(f.db);
          const t = f.time - startAt;
          if (t < -0.35 || t > duration + 0.34) return;
          frames.push({ ...f, time: t });
          if (hidden || t < 0 || t > duration) return;
          if (
            takeStage === "dynamics" &&
            $("shape").value === "score" &&
            t - shownTime >= 0.1
          ) {
            shownTime = t;
            const current = notes.find(
              (n) => n.start <= t && t < n.start + n.length,
            );
            if (current?.dynamic) {
              const mark = current.dynamic;
              const level =
                s.dynamicsOK && levelProfile?.input === s.inputId
                  ? levelsAt(levelProfile?.bands, current.midi)?.[mark]
                  : null;
              const delta =
                Number.isFinite(level) &&
                f.confidence >= 0.85 &&
                f.hz &&
                f.db >= floor
                  ? f.db - level
                  : null;
              $("live").hidden = false;
              document.querySelector(".tuner").hidden = true;
              $("readout").textContent =
                mark +
                " · " +
                dynamicNames[mark] +
                (delta === null
                  ? ""
                  : " · " +
                    Math.abs(delta).toFixed(1) +
                    " dB " +
                    (delta < 0 ? "below" : "above") +
                    " your reference");
            } else $("live").hidden = true;
          }
          if (
            takeStage === "dynamics" &&
            $("shape").value !== "score" &&
            s.dynamicsOK &&
            t >= held.start + 0.04 &&
            t < held.start + held.length &&
            f.hz &&
            f.db >= floor
          ) {
            levels.push(f.db);
            if (levels.length >= 6 && t - shownTime >= 0.055) {
              shownTime = t;
              $("live").hidden = false;
              document.querySelector(".tuner").hidden = true;
              const delta =
                median(levels.slice(-5)) - median(levels.slice(0, 5));
              $("readout").textContent =
                noteName(held.midi) +
                " · " +
                (delta >= 0 ? "+" : "") +
                delta.toFixed(1) +
                " dB from your vowel onset";
            }
          }
          if (takeStage !== "pitch") return;
          const n = notes[soundingNoteIndex(notes, t)];
          if (f.hz && f.db >= floor && n) {
            const cents = 1200 * Math.log2(f.hz / concertHz(n.midi));
            recent.push({ t, cents, id: n.beat });
          }
          const firstVoicedFrame =
            n && f.hz && f.db >= floor && n.beat !== lastDisplayedNote;
          if (t - shownTime < 0.05 && !firstVoicedFrame) return;
          shownTime = t;
          while (recent.length && recent[0].t < t - 0.09) recent.shift();
          const center = median(
            recent.filter((r) => r.id === n?.beat).map((r) => r.cents),
          );
          $("live").hidden = false;
          lastDisplayedNote = Number.isFinite(center) ? n.beat : null;
          $("readout").textContent = Number.isFinite(center)
            ? noteName(n.midi) +
              " · " +
              (Math.abs(center) <= 35
                ? "centered"
                : Math.round(Math.abs(center)) +
                  " cents " +
                  (center < 0 ? "low" : "high"))
            : n
              ? "Listening for " + noteName(n.midi)
              : "Rest";
          document.querySelector(".tuner").hidden = false;
          const needle = document.querySelector(".needle");
          needle.hidden = !Number.isFinite(center);
          needle.style.left = Math.max(0, Math.min(100, 50 + center / 2)) + "%";
        }),
      ]);
    } else await resumed;
    let mix;
    if (mode === "mix" && token === run) {
      setMessage("Loading the mix…", "The selected parts will start together.");
      mix = await ensemble.prepare(s.context, phrase, bpm());
    }
    if (token !== run) return;
    const now = s.context.currentTime,
      beat = 60 / bpm(),
      listening = mode === "listen";
    let modelAt = null;
    if (singing) {
      roomEnd = now + 0.56;
      let countAt;
      if (mode === "echo") {
        modelAt = roomEnd + 0.12;
        s.reference(
          notes,
          modelAt,
          stage() === "dynamics" && $("shape").value !== "score"
            ? { beat: held.beat, shape: $("shape").value }
            : null,
        );
        countAt = modelAt + duration + 0.24;
      } else if (drill?.step === "transfer") countAt = roomEnd + 0.2;
      else {
        s.tone(concertHz(notes[0].midi), roomEnd + 0.15, 0.46);
        countAt = roomEnd + 0.84;
      }
      s.count(countAt, beat);
      startAt = countAt + 4 * beat;
    } else {
      startAt = now + 0.08;
      if (mix) {
        mix.start(startAt);
        ensemble.refresh();
      } else if (listening)
        s.reference(
          notes,
          startAt,
          stage() === "dynamics" && $("shape").value !== "score"
            ? { beat: held.beat, shape: $("shape").value }
            : null,
        );
      else s.tone(concertHz(notes[0].midi), startAt, 0.85);
    }

    const end = mode === "starting" ? 0.95 : duration + (singing ? 0.4 : 0.05);
    let lastMessage = "";
    function tick() {
      if (token !== run) return;
      const t = s.context.currentTime - startAt;
      let title, detail;
      if (singing && s.context.currentTime < roomEnd) {
        title = "Checking the room…";
        detail = "Stay quiet for a moment.";
      } else if (mode === "echo" && t < -4 * beat) {
        title = "Listen to the figure.";
        detail =
          "You’ll echo these notes after four clicks at " + bpm() + " BPM.";
        mark(s.context.currentTime - modelAt, true);
      } else if (drill?.step === "transfer" && singing && t < -4 * beat) {
        title = "Hear the figure internally.";
        detail = "The four-count follows.";
      } else if (singing && t < -4 * beat) {
        title = "Take your starting pitch.";
        detail = noteName(notes[0].midi) + " · the count-in follows.";
      } else if (singing && t < 0) {
        title = "Count in · " + Math.min(4, 5 + Math.floor(t / beat));
        detail = "Breathe and hear the opening internally.";
      } else if (singing) {
        title = hidden ? "Sing from memory." : "Your turn.";
        detail = hidden
          ? "The guide returns after the phrase."
          : "Keep the pulse you heard in the count-in.";
      } else if (mix) {
        title = "Sing with the ensemble.";
        detail =
          "Follow the tenor staff. You can add or remove a part as you sing.";
      } else {
        title = listening
          ? "Listen to the tenor line."
          : "Starting pitch · " + noteName(notes[0].midi);
        detail = listening
          ? "Follow the syllables and listen for the spaces between them."
          : "Hear it first, then match it comfortably.";
      }
      if (title !== lastMessage) {
        setMessage(title, detail);
        lastMessage = title;
      }
      if (mode === "echo" && t >= -4 * beat && t < 0) staff.mark(null, NaN);
      if (t >= -0.35 && room.length && !roomMeasured) {
        floor = Math.max(-64, median(room) + 9);
        roomMeasured = true;
      }
      if (hidden && t >= -0.01) {
        $("chart").style.visibility = "hidden";
        $("lyrics").style.visibility = "hidden";
      }
      if (mode !== "starting") mark(t, !hidden);
      if (t >= end) {
        finish();
        if (singing) {
          const noiseDb = room.length ? median(room) : -65;
          showReview(
            evaluate({
              notes,
              frames,
              bpm: bpm(),
              focus: takeStage,
              shape: $("shape").value,
              dynamicsOK: s.dynamicsOK,
              levels:
                levelProfile?.input === s.inputId ? levelProfile?.bands : null,
              noiseDb,
              duration,
            }),
            frames,
            noiseDb,
            scheduled,
            day,
          );
        } else
          setMessage(
            "Ready when you are.",
            "Sing the phrase after the four-count.",
            { text: "Sing phrase", fn: () => start("sing") },
          );
        return;
      }
      frameRequest = requestAnimationFrame(tick);
    }
    tick();
  } catch (error) {
    if (token !== run) return;
    finish();
    const denied = ["NotAllowedError", "SecurityError"].includes(error.name);
    setMessage(
      denied ? "Microphone access is off." : "Audio could not start.",
      denied
        ? "Allow the microphone in your browser to sing, or listen to the tenor line."
        : error.message || "Check your input device and try again.",
      { text: "Hear phrase", fn: () => start("listen") },
    );
  }
}
$("leave-drill").onclick = () => {
  if (session) finish();
  drill = null;
  reset();
};
$("action").onclick = () => coachAction?.();
for (const id of ["sing", "listen", "starting"])
  $(id).onclick = () => start(id);
$("stop").onclick = () => {
  finish();
  setMessage("Take stopped.", "Start again whenever you’re ready.");
};
function choosePassage(next) {
  drill = null;
  if (next !== index && passages[next].unit === "chorus")
    $("tempo").value = score.sourceTempo;
  index = next;
  reset();
}
$("phrase").onchange = () => choosePassage(Number($("phrase").value));
$("prev").onclick = () => choosePassage(index - 1);
$("next").onclick = () => choosePassage(index + 1);
for (const b of focusButtons)
  b.onclick = () => {
    focus = b.dataset.focus;
    reset();
  };
for (const id of ["tempo", "guide", "shape"]) $(id).oninput = reset;
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    refreshReviews();
    return;
  }
  stopAudition();
  if (session) {
    finish();
    setMessage("Rehearsal paused.", "Return to the phrase when you’re ready.");
  }
});
window.addEventListener("focus", refreshReviews);
window.addEventListener("storage", (event) => {
  const prefix = namespace + ".review.";
  if (event.key === null) sessionSchedule.clear();
  if (event.key?.startsWith(prefix))
    sessionSchedule.delete(event.key.slice(prefix.length));
  if (event.key === null || event.key === namespace + ".recalls") {
    const stored = load(".recalls", {});
    history =
      stored && typeof stored === "object" && !Array.isArray(stored)
        ? stored
        : {};
    if (score) progress();
  }
  if (
    event.key === null ||
    event.key.startsWith(prefix) ||
    event.key === namespace + ".recalls"
  )
    refreshReviews();
});
function refreshAtMidnight() {
  const now = new Date();
  const tomorrow = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
  );
  setTimeout(
    () => {
      refreshReviews();
      refreshAtMidnight();
    },
    tomorrow - now + 50,
  );
}
refreshAtMidnight();
window.addEventListener("pagehide", () => {
  stopAudition();
  session?.close();
});
let resizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    // The engraving scales with the viewport. Keep the selected written note
    // and its keyboard focus when the singer rotates a phone.
    if (score && !session && display === "pitch") drawPitch();
  }, 100);
});
try {
  const [part, dynamics] = await Promise.all(
    ["hallelujah-tenor.json", "tenor-dynamics.json"].map(async (file) => {
      const r = await fetch("./score/" + file);
      if (!r.ok) throw new Error("Score unavailable");
      return r.json();
    }),
  );
  score = part;
  applyMarkings(score.notes, dynamics.marks);
  ensemble.tenorMarkings = dynamics.marks;
  passages = practicePassages(score);
  $("phrase").replaceChildren();
  for (const [i, p] of passages.entries()) {
    let group = $("phrase").lastElementChild;
    if (group?.label !== p.group) {
      group = document.createElement("optgroup");
      group.label = p.group;
      $("phrase").append(group);
    }
    const title =
      p.group === "Musical sections"
        ? "Phrases " + (p.first + 1) + "–" + (p.last + 1) + " · " + p.title
        : p.title;
    group.append(new Option(title, i));
  }
  index = Math.max(0, Math.min(index, passages.length - 1));
  reset();
  for (const id of ["sing", "listen", "starting"]) $(id).disabled = false;
} catch {
  setMessage(
    "The tenor score could not load.",
    "Check your connection and reload the page.",
  );
}
